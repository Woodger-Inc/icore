/**
 * Validates views and renders them as JSON, CSV or text tables. For records, it builds rows and
 * determines the column order.
 *
 * The application selects the fields and the output layer delivers the text.
 */

import type { PresentationFormat } from './format-options';
import { renderCsv } from './renderers/csv';
import { renderJson } from './renderers/json';
import { renderTextTable } from './renderers/table';
import type { CsvCell, CsvRow, PresentationRecord, PresentationResult, TextTableRow } from './view';

/**
 * Renders a view in the selected format. Text and empty results are independent of the format.
 * Record output uses the record's own fields.
 */
export function renderPresentationResult(
  result: PresentationResult,
  format: PresentationFormat = 'table'
): string {
  if (result.type === 'empty') {
    return '';
  }

  if (result.type === 'text') {
    return result.value;
  }

  if (format === 'json') {
    return renderJson(presentationResultToJsonValue(result));
  }

  if (result.type === 'table') {
    return format === 'csv'
      ? renderCsv(result.rows)
      : renderTextTable(result.rows);
  }

  if (result.type === 'csv') {
    return format === 'csv'
      ? renderCsv(result.rows)
      : renderTextTable(rowsToTextRows(result.rows));
  }

  if (result.type === 'record') {
    return format === 'csv'
      ? renderCsv(recordToCsvRows(result.value))
      : renderTextTable(recordToTextRows(result.value));
  }

  return format === 'csv'
    ? renderCsv(recordsToCsvRows(result.value))
    : renderTextTable(recordsToTextRows(result.value));
}

/** Checks the view type and the contents of nested rows before rendering. */
export function isPresentationResult(value: unknown): value is PresentationResult {
  if (typeof value !== 'object' || value === null || !('type' in value)) {
    return false;
  }

  const result = value as Record<string, unknown>;

  if (result['type'] === 'empty') {
    return true;
  }

  if (result['type'] === 'text') {
    return typeof result['value'] === 'string';
  }

  if (result['type'] === 'record') {
    return result['value'] === null || isRecord(result['value']);
  }

  if (result['type'] === 'records') {
    return isArrayOf(result['value'], isRecord);
  }

  if (result['type'] === 'table') {
    return isArrayOf(result['rows'], isTextTableRow);
  }

  if (result['type'] === 'csv') {
    return isArrayOf(result['rows'], isCsvRow);
  }

  return false;
}

/** Extracts the underlying data from the view for JSON serialization. */
function presentationResultToJsonValue(result: PresentationResult): unknown {
  if (result.type === 'empty') {
    return null;
  }

  if (result.type === 'text') {
    return result.value;
  }

  if (result.type === 'record') {
    return result.value;
  }

  if (result.type === 'records') {
    return result.value;
  }

  if (result.type === 'table') {
    return result.rows;
  }

  if (result.type === 'csv') {
    return result.rows;
  }

  return assertNever(result);
}

/** Turns each field of a record into a row containing its name and value. */
function recordToTextRows(record: PresentationRecord | null): TextTableRow[] {
  if (record === null) {
    return [];
  }

  return [
    ['field', 'value'],
    ...Object.keys(record).map((key) => [
      key,
      formatPresentationCell(record[key])
    ])
  ];
}

/** Aligns columns across records and leaves cells blank for missing fields. */
function recordsToTextRows(records: readonly PresentationRecord[]): TextTableRow[] {
  if (records.length === 0) {
    return [];
  }

  const keys = collectRecordKeys(records);

  return [
    keys,
    ...records.map((record) =>
      keys.map((key) => Object.hasOwn(record, key)
        ? formatPresentationCell(record[key])
        : ''
      )
    )
  ];
}

/** Builds a header row and a matching row of values for a single record. */
function recordToCsvRows(record: PresentationRecord | null): CsvRow[] {
  if (record === null) {
    return [];
  }

  const keys = Object.keys(record);

  return [
    keys,
    keys.map((key) => toCsvCell(record[key]))
  ];
}

/** Maps all records to a common set of columns without reading inherited properties. */
function recordsToCsvRows(records: readonly PresentationRecord[]): CsvRow[] {
  if (records.length === 0) {
    return [];
  }

  const keys = collectRecordKeys(records);

  return [
    keys,
    ...records.map((record) =>
      keys.map((key) => Object.hasOwn(record, key)
        ? toCsvCell(record[key])
        : ''
      )
    )
  ];
}

/** Converts CSV cells to strings for alignment in a text table. */
function rowsToTextRows(rows: readonly CsvRow[]): TextTableRow[] {
  return rows.map((row) => row.map(formatPresentationCell));
}

/** Assigns columns in the order in which fields first appear across records. */
function collectRecordKeys(records: readonly PresentationRecord[]): string[] {
  const keys: string[] = [];
  const seen = new Set<string>();

  for (const record of records) {
    for (const key of Object.keys(record)) {
      if (!seen.has(key)) {
        keys.push(key);
        seen.add(key);
      }
    }
  }

  return keys;
}

/** Leaves missing values blank and renders each compound value in a single cell. */
function formatPresentationCell(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }

  if (typeof value === 'string') {
    return value;
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }

  // JSON.stringify can return undefined. In that case, allow the default String conversion as a
  // display fallback.
  // oxlint-disable-next-line typescript/no-base-to-string
  return JSON.stringify(value) ?? String(value);
}

/** Preserves primitive CSV values for escaping and converts other values to text. */
function toCsvCell(value: unknown): CsvRow[number] {
  if (
    typeof value === 'string'
    || typeof value === 'number'
    || typeof value === 'boolean'
  ) {
    return value;
  }

  return formatPresentationCell(value);
}

/** Enforces exhaustive handling when a new view type is added. */
function assertNever(value: never): never {
  throw new Error(`Unexpected presentation result: ${String(value)}`);
}

/** Accepts objects with named fields and excludes arrays and null. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Requires every table cell to be a preformatted string. */
function isTextTableRow(value: unknown): value is TextTableRow {
  return isArrayOf(value, (cell): cell is string => typeof cell === 'string');
}

/** Validates each cell before rendering the row as CSV. */
function isCsvRow(value: unknown): value is CsvRow {
  return isArrayOf(value, isCsvCell);
}

/** Restricts CSV cells to strings, numbers and booleans. */
function isCsvCell(value: unknown): value is CsvCell {
  return (
    typeof value === 'string'
    || typeof value === 'number'
    || typeof value === 'boolean'
  );
}

/** Checks every array position, including holes in sparse rows. */
function isArrayOf<TValue>(
  value: unknown,
  isValue: (value: unknown) => value is TValue
): value is TValue[] {
  if (!Array.isArray(value)) {
    return false;
  }

  for (const element of value) {
    if (!isValue(element)) {
      return false;
    }
  }

  return true;
}
