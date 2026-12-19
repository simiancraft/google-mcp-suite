# Apply one small defect at a time to a throwaway checkout of the head and run the
# two focused test files; a mutant "dies" when at least one test fails.
# Usage: python3 -I mutants.py <throwaway-checkout>
import subprocess, sys, re, pathlib
root = pathlib.Path(sys.argv[1])
G, SP = 'src/sheets/lib/grid.ts', 'src/sheets/lib/spreadsheet.ts'
M = [
 ('block offset no longer defaults to zero', G, "startRow: data.startRow ?? 0,", "startRow: data.startRow ?? undefined,"),
 ('blank cells are skipped, shifting later cells left', G, "row.values.map(projectCellData)", "row.values.filter((c) => Object.keys(c).length > 0).map(projectCellData)"),
 ('blank rows are skipped, shifting later rows up', G, "? data.rowData.map((row) => ({", "? data.rowData.filter((row) => row.values).map((row) => ({"),
 ('boolean false is dropped from a value', G, "boolValue: data.boolValue ?? undefined,", "boolValue: data.boolValue || undefined,"),
 ('numeric zero is dropped from a value', G, "numberValue: data.numberValue ?? undefined,", "numberValue: data.numberValue || undefined,"),
 ('empty string is dropped from a value', G, "stringValue: data.stringValue ?? undefined,", "stringValue: data.stringValue || undefined,"),
 ('error value is not carried', G, "errorValue: data.errorValue\n      ? {", "errorValue: data.errorValue && false\n      ? {"),
 ('unknown error type passes through un-narrowed', G, "type: narrow(\n            data.errorValue.type,\n            ExtendedValueReadout.shape.errorValue.unwrap().shape.type.unwrap().options,\n          ),", "type: data.errorValue.type as never,"),
 ('legacy background color fallback removed', G, "? projectColorStyle({ rgbColor: data.backgroundColor })", "? undefined"),
 ('legacy color wins over the modern style', G, "backgroundColorStyle: data.backgroundColorStyle\n      ? projectColorStyle(data.backgroundColorStyle)\n      : data.backgroundColor\n        ? projectColorStyle({ rgbColor: data.backgroundColor })\n        : undefined,", "backgroundColorStyle: data.backgroundColor\n      ? projectColorStyle({ rgbColor: data.backgroundColor })\n      : data.backgroundColorStyle\n        ? projectColorStyle(data.backgroundColorStyle)\n        : undefined,"),
 ('omitted run start no longer defaults to zero', G, "startIndex: run.startIndex ?? 0,", "startIndex: run.startIndex ?? undefined,"),
 ('missing run format no longer becomes empty', G, "format: run.format ? projectTextFormat(run.format) : {},", "format: run.format ? projectTextFormat(run.format) : undefined,"),
 ('explicit false allowMultipleSelections is dropped', G, "allowMultipleSelections: data.condition.allowMultipleSelections ?? undefined,", "allowMultipleSelections: data.condition.allowMultipleSelections || undefined,"),
 ('explicit false strict is dropped', G, "strict: data.strict ?? undefined,", "strict: data.strict || undefined,"),
 ('customUiMode passes through un-narrowed', G, "customUiMode: narrow(\n      data.customUiMode,\n      DataValidationRuleReadout.shape.customUiMode.unwrap().options,\n    ),", "customUiMode: (data.customUiMode ?? undefined) as never,"),
 ('per-option dropdownStyle is not carried', G, "dropdownStyle: value.dropdownStyle\n                  ? projectDropdownStyle(value.dropdownStyle)\n                  : undefined,", "dropdownStyle: undefined,"),
 ('a condition value with an unknown relative date is dropped', G, "? data.condition.values.map((value) => ({", "? data.condition.values.filter((value) => value.relativeDate !== 'NEXT_DECADE').map((value) => ({"),
 ('a relative date is synthesized', G, "relativeDate: narrow(\n                  value.relativeDate,\n                  ConditionValue.shape.relativeDate.unwrap().options,\n                ),", "relativeDate: narrow(\n                  value.relativeDate ?? 'TODAY',\n                  ConditionValue.shape.relativeDate.unwrap().options,\n                ),"),
 ('absent effective format gains a default', G, "effectiveFormat: data.effectiveFormat ? projectCellFormat(data.effectiveFormat) : undefined,", "effectiveFormat: projectCellFormat(data.effectiveFormat ?? {}),"),
 ('unknown number format type drops the whole number format', G, "numberFormat: data.numberFormat\n      ? {", "numberFormat: data.numberFormat && narrow(data.numberFormat.type, NumberFormat.shape.type.options)\n      ? {"),
 ('mask loses customUiMode', G, ",inputMessage,strict,showCustomUi,customUiMode`", ",inputMessage,strict,showCustomUi`"),
 ('mask loses dropdownStyle', G, "userEnteredValue,relativeDate,dropdownStyle(${DROPDOWN_STYLE_FIELDS})", "userEnteredValue,relativeDate"),
 ('mask loses allowMultipleSelections', G, "),allowMultipleSelections),inputMessage", ")),inputMessage"),
 ('mask leaks borders', G, "),horizontalAlignment,verticalAlignment,wrapStrategy`", "),horizontalAlignment,verticalAlignment,wrapStrategy,borders`"),
 ('mask leaks color alpha', G, "const COLOR_FIELDS = 'red,green,blue';", "const COLOR_FIELDS = 'red,green,blue,alpha';"),
 ('mask leaks pivotTable', G, "formattedValue,note,hyperlink,", "formattedValue,note,hyperlink,pivotTable,"),
 ('mask loses the legacy colors that feed the fallback', G, ",backgroundColor(${COLOR_FIELDS})", ""),
 ('grid data is carried without the opt-in', SP, "...(includeGridData && {\n                    data:", "...(true && {\n                    data:"),
 ('grid data is dropped even with the opt-in', SP, "...(includeGridData && {\n                    data:", "...(false && {\n                    data:"),
 ('a sheet with no data loses its empty data list', SP, "data: (sheet.data ?? []).map(projectGridData),", "data: sheet.data ? sheet.data.map(projectGridData) : undefined,"),
 ('block order is reversed', SP, "data: (sheet.data ?? []).map(projectGridData),", "data: (sheet.data ?? []).map(projectGridData).reverse(),"),
 ('default mask selects grid data', SP, "...(includeGridData ? [`data(${GRID_DATA_FIELDS})`] : []),", "...[`data(${GRID_DATA_FIELDS})`],"),
 ('default mask selects comment anchors', SP, "...(includeComments ? ['commentAnchors'] : []),", "...['commentAnchors'],"),
 ('comments mask loses top-level comments', SP, "...(includeComments ? ['comments'] : []),", ""),
 ('metadata mask loses merges', SP, ",drawings,embeddedImages,merges';", ",drawings,embeddedImages';"),
 ('metadata mask loses namedRanges', SP, "    'namedRanges',\n", ""),
]
killed = 0
for i, (name, rel, old, new) in enumerate(M, 1):
    path = root / rel
    src = path.read_text()
    if src.count(old) != 1:
        print(f"{i:02d} SETUP-ERROR  {name}: anchor found {src.count(old)} times"); continue
    path.write_text(src.replace(old, new))
    try:
        r = subprocess.run(['bun', 'test', 'src/sheets/lib/grid.test.ts', 'src/sheets/lib/spreadsheet.test.ts'], cwd=root, capture_output=True, text=True)
    finally:
        path.write_text(src)
    out = r.stdout + r.stderr
    fails = re.search(r'^\s*(\d+) fail', out, re.M)
    passes = re.search(r'^\s*(\d+) pass', out, re.M)
    dead = r.returncode != 0
    killed += dead
    print(f"{i:02d} {'KILLED  ' if dead else 'SURVIVED'} {name} [{rel.split('/')[-1]}]: {fails.group(1) if fails else '?'} failing, {passes.group(1) if passes else '?'} passing")
print(f"\n{killed} of {len(M)} mutants killed by the focused tests")
clean = subprocess.run(['git', 'status', '--porcelain'], cwd=root, capture_output=True, text=True).stdout.strip()
print('checkout restored clean:', clean == '')
