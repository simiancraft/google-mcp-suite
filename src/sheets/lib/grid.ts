import type { sheets_v4 } from '@googleapis/sheets';
import { narrow } from '../../lib/utils/narrow.js';
import { BooleanCondition } from '../entities/BooleanCondition.js';
import type { CellDataReadout, CellFormatReadout } from '../entities/CellDataReadout.js';
import { CellFormat } from '../entities/CellFormat.js';
import { ConditionValue } from '../entities/ConditionValue.js';
import { DataValidationRuleReadout } from '../entities/DataValidationRuleReadout.js';
import type { DropdownStyle } from '../entities/DropdownStyle.js';
import { ExtendedValueReadout } from '../entities/ExtendedValueReadout.js';
import type { GridData } from '../entities/GridData.js';
import { NumberFormat } from '../entities/NumberFormat.js';
import { projectColorStyle, projectTextFormat } from './formats.js';

/**
 * The grid readout: the opt-in cell view of a spreadsheet read, as blocks of
 * rows of cells. This module owns both halves of its allowlist, which must
 * agree: the projections below read exactly the paths `GRID_DATA_FIELDS`
 * selects, so a field added to one without the other is either never
 * returned by Google or fetched and thrown away. The legacy color fields
 * (`backgroundColor`, `foregroundColor`) are selected only to feed the
 * fallback for sheets that lack the modern color styles; they are never
 * projected under their own names.
 */

const COLOR_FIELDS = 'red,green,blue';
const COLOR_STYLE_FIELDS = `rgbColor(${COLOR_FIELDS}),themeColor`;
const TEXT_FORMAT_FIELDS = `foregroundColorStyle(${COLOR_STYLE_FIELDS}),foregroundColor(${COLOR_FIELDS}),fontFamily,fontSize,bold,italic,strikethrough,underline,link(uri)`;
const CELL_FORMAT_FIELDS = `numberFormat(type,pattern),backgroundColorStyle(${COLOR_STYLE_FIELDS}),backgroundColor(${COLOR_FIELDS}),textFormat(${TEXT_FORMAT_FIELDS}),horizontalAlignment,verticalAlignment,wrapStrategy`;
const EXTENDED_VALUE_FIELDS =
  'stringValue,numberValue,boolValue,formulaValue,errorValue(type,message)';
const DROPDOWN_STYLE_FIELDS = `backgroundColorStyle(${COLOR_STYLE_FIELDS}),foregroundColorStyle(${COLOR_STYLE_FIELDS})`;
const DATA_VALIDATION_FIELDS = `condition(type,values(userEnteredValue,relativeDate,dropdownStyle(${DROPDOWN_STYLE_FIELDS})),allowMultipleSelections),inputMessage,strict,showCustomUi,customUiMode`;
const CELL_DATA_FIELDS = `userEnteredValue(${EXTENDED_VALUE_FIELDS}),effectiveValue(${EXTENDED_VALUE_FIELDS}),formattedValue,note,hyperlink,dataValidation(${DATA_VALIDATION_FIELDS}),userEnteredFormat(${CELL_FORMAT_FIELDS}),effectiveFormat(${CELL_FORMAT_FIELDS}),textFormatRuns(startIndex,format(${TEXT_FORMAT_FIELDS}))`;

/**
 * The `fields` selection for one `Sheet.data` block: the block offsets and
 * the bounded cell allowlist, leaf by leaf, so Google never returns the
 * unprojected parts of the cell tree (pivot tables, chip runs, data-source
 * fields, borders, padding, color alpha, or the row and column metadata).
 */
export const GRID_DATA_FIELDS = `startRow,startColumn,rowData(values(${CELL_DATA_FIELDS}))`;

/**
 * The dropdown chip fields are in the Sheets discovery document (revision
 * 20261215) but not in the bundled client types, so the validation rule is
 * read through these local widenings until the types catch up.
 */
type DropdownStyleData = {
  backgroundColorStyle?: sheets_v4.Schema$ColorStyle | null;
  foregroundColorStyle?: sheets_v4.Schema$ColorStyle | null;
};
type ConditionValueData = sheets_v4.Schema$ConditionValue & {
  dropdownStyle?: DropdownStyleData | null;
};
type DataValidationRuleData = Omit<sheets_v4.Schema$DataValidationRule, 'condition'> & {
  condition?: Omit<sheets_v4.Schema$BooleanCondition, 'values'> & {
    values?: ConditionValueData[];
    allowMultipleSelections?: boolean | null;
  };
  customUiMode?: string | null;
};

/** Project a REST cell value, keeping false, zero, and the empty string and narrowing the error type. */
function projectExtendedValue(data: sheets_v4.Schema$ExtendedValue): ExtendedValueReadout {
  return {
    stringValue: data.stringValue ?? undefined,
    numberValue: data.numberValue ?? undefined,
    boolValue: data.boolValue ?? undefined,
    formulaValue: data.formulaValue ?? undefined,
    errorValue: data.errorValue
      ? {
          type: narrow(
            data.errorValue.type,
            ExtendedValueReadout.shape.errorValue.unwrap().shape.type.unwrap().options,
          ),
          message: data.errorValue.message ?? undefined,
        }
      : undefined,
  };
}

/**
 * Project a REST cell format onto the bounded readout, narrowing its enums
 * and falling back to the deprecated `backgroundColor` for old sheets (the
 * text format's `foregroundColor` fallback lives in `projectTextFormat`).
 */
function projectCellFormat(data: sheets_v4.Schema$CellFormat): CellFormatReadout {
  return {
    numberFormat: data.numberFormat
      ? {
          type: narrow(data.numberFormat.type, NumberFormat.shape.type.options),
          pattern: data.numberFormat.pattern ?? undefined,
        }
      : undefined,
    backgroundColorStyle: data.backgroundColorStyle
      ? projectColorStyle(data.backgroundColorStyle)
      : data.backgroundColor
        ? projectColorStyle({ rgbColor: data.backgroundColor })
        : undefined,
    textFormat: data.textFormat ? projectTextFormat(data.textFormat) : undefined,
    horizontalAlignment: narrow(
      data.horizontalAlignment,
      CellFormat.shape.horizontalAlignment.unwrap().options,
    ),
    verticalAlignment: narrow(
      data.verticalAlignment,
      CellFormat.shape.verticalAlignment.unwrap().options,
    ),
    wrapStrategy: narrow(data.wrapStrategy, CellFormat.shape.wrapStrategy.unwrap().options),
  };
}

function projectDropdownStyle(data: DropdownStyleData): DropdownStyle {
  return {
    backgroundColorStyle: data.backgroundColorStyle
      ? projectColorStyle(data.backgroundColorStyle)
      : undefined,
    foregroundColorStyle: data.foregroundColorStyle
      ? projectColorStyle(data.foregroundColorStyle)
      : undefined,
  };
}

/**
 * Project a REST data validation rule, chip fields included. Total over
 * the condition values: an unrecognized type or relative date drops that
 * one field, never the value, so list options keep their order. A relative
 * date is only ever passed through, never synthesized.
 */
function projectDataValidationRule(data: DataValidationRuleData): DataValidationRuleReadout {
  return {
    condition: data.condition
      ? {
          type: narrow(data.condition.type, BooleanCondition.shape.type.options),
          values: data.condition.values
            ? data.condition.values.map((value) => ({
                userEnteredValue: value.userEnteredValue ?? undefined,
                relativeDate: narrow(
                  value.relativeDate,
                  ConditionValue.shape.relativeDate.unwrap().options,
                ),
                dropdownStyle: value.dropdownStyle
                  ? projectDropdownStyle(value.dropdownStyle)
                  : undefined,
              }))
            : undefined,
          allowMultipleSelections: data.condition.allowMultipleSelections ?? undefined,
        }
      : undefined,
    inputMessage: data.inputMessage ?? undefined,
    strict: data.strict ?? undefined,
    showCustomUi: data.showCustomUi ?? undefined,
    customUiMode: narrow(
      data.customUiMode,
      DataValidationRuleReadout.shape.customUiMode.unwrap().options,
    ),
  };
}

/**
 * Project a REST cell onto the bounded readout. Every other cell field
 * (pivot table, chip runs, data-source table and formula) is left behind,
 * and an absent effective format stays absent rather than gaining a default.
 */
function projectCellData(data: sheets_v4.Schema$CellData): CellDataReadout {
  return {
    userEnteredValue: data.userEnteredValue
      ? projectExtendedValue(data.userEnteredValue)
      : undefined,
    effectiveValue: data.effectiveValue ? projectExtendedValue(data.effectiveValue) : undefined,
    formattedValue: data.formattedValue ?? undefined,
    note: data.note ?? undefined,
    hyperlink: data.hyperlink ?? undefined,
    dataValidation: data.dataValidation
      ? projectDataValidationRule(data.dataValidation)
      : undefined,
    userEnteredFormat: data.userEnteredFormat
      ? projectCellFormat(data.userEnteredFormat)
      : undefined,
    effectiveFormat: data.effectiveFormat ? projectCellFormat(data.effectiveFormat) : undefined,
    textFormatRuns: data.textFormatRuns
      ? data.textFormatRuns.map((run) => ({
          // proto3 omits the zero-valued start of a cell's first run.
          startIndex: run.startIndex ?? 0,
          format: run.format ? projectTextFormat(run.format) : {},
        }))
      : undefined,
  };
}

/**
 * Project one REST grid block. The offsets default to zero because proto3
 * omits a zero-valued start, and every row and cell projects, blank or not,
 * so a cell's position (startRow plus row index, startColumn plus value
 * index) always holds.
 */
export function projectGridData(data: sheets_v4.Schema$GridData): GridData {
  return {
    startRow: data.startRow ?? 0,
    startColumn: data.startColumn ?? 0,
    rowData: data.rowData
      ? data.rowData.map((row) => ({
          values: row.values ? row.values.map(projectCellData) : undefined,
        }))
      : undefined,
  };
}
