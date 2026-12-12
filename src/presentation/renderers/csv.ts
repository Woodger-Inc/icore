/**
 * Renders prepared rows as CSV, separating fields with commas and escaping special characters.
 *
 * The caller chooses the columns and maps application data to cells.
 */

import type { CsvCell, CsvRow } from '../view';

/** Renders a single CSV row without a trailing newline. */
export function renderCsvRow(values: CsvRow): string {
  return values.map(renderCsvValue).join(',');
}

/** Appends a newline after the last row. An empty input produces an empty string. */
export function renderCsv(rows: readonly CsvRow[]): string {
  if (rows.length === 0) {
    return '';
  }

  return `${rows.map(renderCsvRow).join('\n')}\n`;
}

/** Quotes fields containing commas, quotes or line breaks and doubles embedded quotes. */
function renderCsvValue(value: CsvCell): string {
  const text = String(value);

  if (!/[",\r\n]/.test(text)) {
    return text;
  }

  return `"${text.replaceAll('"', '""')}"`;
}
