/**
 * Computes column widths and aligns prepared rows in a text table.
 *
 * The caller selects columns and formats application values before passing in the rows.
 */

import type { TextTableRow } from '../view';

/**
 * Aligns cells by JavaScript string length. ANSI escape sequences, emoji, combining characters,
 * tabs and full-width characters can make the displayed width differ.
 */
export function renderTextTable(rows: readonly TextTableRow[]): string {
  if (rows.length === 0) {
    return '';
  }

  const widths: number[] = [];

  for (const row of rows) {
    for (let columnIndex = 0; columnIndex < row.length; columnIndex += 1) {
      widths[columnIndex] = Math.max(
        widths[columnIndex] ?? 0,
        (row[columnIndex] ?? '').length
      );
    }
  }

  return [
    ...rows.map((row) =>
      widths
        .map((width, columnIndex) => (row[columnIndex] ?? '').padEnd(width))
        .join('  ')
        .trimEnd()
    ),
    ''
  ].join('\n');
}
