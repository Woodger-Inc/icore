/**
 * Модуль вычисляет ширину столбцов и выравнивает подготовленные строки текстовой таблицы.
 *
 * Выбор столбцов и прикладное форматирование значений выполняются до передачи строк в этот модуль.
 */

import type { TextTableRow } from '../view';

/**
 * Выравнивает ячейки по длине строк JavaScript. Ширина символов на экране может отличаться из-за
 * управляющих последовательностей ANSI, эмодзи, комбинируемых символов, табуляции и полноширинных
 * знаков.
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
