import type { docs_v1 } from '@googleapis/docs';
import type { Document, DocumentContent, SegmentContent, Tab } from '../entities/Document.js';
import type {
  StructuralElement,
  TableCellElement,
  TableRowElement,
} from '../entities/StructuralElement.js';
import { projectDropdown } from './readDropdown.js';
import { projectInlineObject, projectPositionedObject } from './readObject.js';
import {
  projectColor,
  projectDocumentStyle,
  projectNamedStyles,
  projectParagraphStyle,
  projectTextStyle,
} from './readStyle.js';

/**
 * Concatenate a paragraph's elements into index-faithful text: text runs
 * verbatim, and every non-text element (inline object, footnote reference,
 * chip, rule, ...) as one U+FFFC placeholder per UTF-16 unit it occupies, so
 * `text.length` always equals `endIndex - startIndex` and offsets into the
 * text can be added to `startIndex` to target edits.
 */
function projectParagraph(paragraph: docs_v1.Schema$Paragraph, start?: number) {
  const textRuns: NonNullable<StructuralElement['textRuns']> = [];
  const inlineObjectElements: NonNullable<StructuralElement['inlineObjectElements']> = [];
  const dropdowns: NonNullable<StructuralElement['dropdowns']> = [];
  let text = '';
  let cursor = start;
  for (const element of paragraph.elements ?? []) {
    const startIndex = element.startIndex ?? cursor;
    if (element.textRun) {
      const content = element.textRun.content ?? '';
      const endIndex =
        element.endIndex ?? (startIndex === undefined ? undefined : startIndex + content.length);
      textRuns.push({
        startIndex,
        endIndex,
        content,
        textStyle: projectTextStyle(element.textRun.textStyle),
      });
      text += content;
      cursor = endIndex;
    } else {
      if (element.dropdown) {
        dropdowns.push({
          ...projectDropdown(element.dropdown),
          startIndex,
          endIndex: element.endIndex ?? undefined,
        });
      }
      const inlineObjectId = element.inlineObjectElement?.inlineObjectId;
      if (inlineObjectId) {
        inlineObjectElements.push({
          inlineObjectId,
          startIndex,
          endIndex: element.endIndex ?? undefined,
        });
      }
      const span = (element.endIndex ?? 0) - (startIndex ?? 0);
      if (span > 0) text += '\uFFFC'.repeat(span);
      cursor = element.endIndex ?? startIndex;
    }
  }
  return {
    text,
    textRuns,
    dropdowns: dropdowns.length ? dropdowns : undefined,
    inlineObjectElements: inlineObjectElements.length ? inlineObjectElements : undefined,
    positionedObjectIds: paragraph.positionedObjectIds ?? undefined,
    paragraphStyle: projectParagraphStyle(paragraph.paragraphStyle),
  };
}

/** Project one REST table cell: indices plus its content, recursively. */
function projectTableCell(cell: docs_v1.Schema$TableCell): TableCellElement {
  return {
    startIndex: cell.startIndex ?? undefined,
    endIndex: cell.endIndex ?? undefined,
    content: (cell.content ?? []).map(projectStructuralElement),
  };
}

/** Project one REST table row: indices plus its cells. */
function projectTableRow(row: docs_v1.Schema$TableRow): TableRowElement {
  return {
    startIndex: row.startIndex ?? undefined,
    endIndex: row.endIndex ?? undefined,
    cells: (row.tableCells ?? []).map(projectTableCell),
  };
}

/**
 * Project one REST structural element: indices plus kind, paragraph text, and
 * for tables the dimensions and the cell tree (cell content recurses into
 * this same projector, so nested tables project too). An element of a kind
 * this server does not know keeps its indices and drops the rest (the
 * enum-or-drop policy applied to a discriminator), so edits can still be
 * targeted around it.
 */
export function projectStructuralElement(
  element: docs_v1.Schema$StructuralElement,
): StructuralElement {
  const base = {
    startIndex: element.startIndex ?? undefined,
    endIndex: element.endIndex ?? undefined,
  };
  if (element.paragraph) {
    return { ...base, type: 'paragraph', ...projectParagraph(element.paragraph, base.startIndex) };
  }
  if (element.table) {
    return {
      ...base,
      type: 'table',
      rows: element.table.rows ?? undefined,
      columns: element.table.columns ?? undefined,
      tableRows: element.table.tableRows ? element.table.tableRows.map(projectTableRow) : undefined,
    };
  }
  if (element.sectionBreak) {
    return { ...base, type: 'sectionBreak' };
  }
  if (element.tableOfContents) {
    return { ...base, type: 'tableOfContents' };
  }
  return base;
}

/**
 * Project one segment map (headers, footers, or footnotes, keyed by the id
 * that writes address with as `segmentId`): each segment's content through
 * the structural-element projector. An empty or absent map projects to
 * absent, so documents without segments keep their previous shape.
 */
function projectSegments(
  segments: Record<string, { content?: docs_v1.Schema$StructuralElement[] | null }> | undefined,
): Record<string, SegmentContent> | undefined {
  const entries = Object.entries(segments ?? {});
  return entries.length === 0
    ? undefined
    : Object.fromEntries(
        entries.map(([id, segment]) => [
          id,
          { content: (segment.content ?? []).map(projectStructuralElement) },
        ]),
      );
}

function projectProperties(value?: docs_v1.Schema$DropdownDefinitionProperties) {
  if (!value) return undefined;
  return {
    title: value.title ?? undefined,
    options: value.options?.map(({ optionId, displayValue, textStyle }) => ({
      optionId: optionId ?? undefined,
      displayValue: displayValue ?? undefined,
      textStyle: textStyle && {
        foregroundColor: projectColor(textStyle.foregroundColor),
        backgroundColor: projectColor(textStyle.backgroundColor),
      },
    })),
  };
}

function projectDefinition(definition: docs_v1.Schema$DropdownDefinition) {
  const changes = definition.suggestedDropdownDefinitionPropertiesChanges;
  return {
    dropdownDefinitionId: definition.dropdownDefinitionId ?? undefined,
    dropdownDefinitionProperties: projectProperties(definition.dropdownDefinitionProperties),
    suggestedInsertionId: definition.suggestedInsertionId ?? undefined,
    suggestedDeletionId: definition.suggestedDeletionId ?? undefined,
    suggestedDropdownDefinitionPropertiesChanges: changes
      ? Object.fromEntries(
          Object.entries(changes).map(([id, change]) => {
            const state = change.dropdownDefinitionPropertiesSuggestionState;
            return [
              id,
              {
                dropdownDefinitionProperties: projectProperties(
                  change.dropdownDefinitionProperties,
                ),
                dropdownDefinitionPropertiesSuggestionState: state && {
                  titleSuggested: state.titleSuggested ?? undefined,
                  optionsSuggested: state.optionsSuggested ?? undefined,
                },
              },
            ];
          }),
        )
      : undefined,
  };
}

function projectObjects<T, U>(
  objects: Record<string, T> | null | undefined,
  project: (value: T) => U,
) {
  if (!objects) return undefined;
  return Object.fromEntries(Object.entries(objects).map(([id, value]) => [id, project(value)]));
}

function projectContent(data: docs_v1.Schema$DocumentTab): DocumentContent {
  return {
    inlineObjects: projectObjects(data.inlineObjects, projectInlineObject),
    positionedObjects: projectObjects(data.positionedObjects, projectPositionedObject),
    documentStyle: projectDocumentStyle(data.documentStyle),
    namedStyles: projectNamedStyles(data.namedStyles),
    ...(data.dropdownDefinitions && {
      dropdownDefinitions: Object.fromEntries(
        Object.entries(data.dropdownDefinitions).map(([id, definition]) => [
          id,
          projectDefinition(definition),
        ]),
      ),
    }),
    content: data.body?.content ? data.body.content.map(projectStructuralElement) : undefined,
    headers: projectSegments(data.headers ?? undefined),
    footers: projectSegments(data.footers ?? undefined),
    footnotes: projectSegments(data.footnotes ?? undefined),
  };
}

function projectTab(tab: docs_v1.Schema$Tab): Tab {
  return {
    tabId: tab.tabProperties?.tabId ?? undefined,
    title: tab.tabProperties?.title ?? undefined,
    documentTab: tab.documentTab ? projectContent(tab.documentTab) : undefined,
    childTabs: tab.childTabs?.map(projectTab),
  };
}

/** Project a REST document onto the text-with-indices Document shape, cleaning nulls. */
export function projectDocument(data: docs_v1.Schema$Document): Document {
  return {
    documentId: data.documentId ?? '',
    title: data.title ?? undefined,
    revisionId: data.revisionId ?? undefined,
    ...projectContent(data),
    ...(data.tabs && { tabs: data.tabs.map(projectTab) }),
  };
}
