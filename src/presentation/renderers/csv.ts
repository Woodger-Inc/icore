/**
 * Модуль формирует CSV из подготовленных строк. Он разделяет ячейки запятыми и экранирует
 * специальные символы.
 *
 * Состав столбцов и преобразование прикладных данных определяет вызывающий код.
 */

import type { CsvCell, CsvRow } from '../view';

/** Формирует одну строку CSV без завершающего перевода строки. */
export function renderCsvRow(values: CsvRow): string {
  return values.map(renderCsvValue).join(',');
}

/** Завершает непустой набор строк переводом строки. Для пустого набора возвращает пустой текст. */
export function renderCsv(rows: readonly CsvRow[]): string {
  if (rows.length === 0) {
    return '';
  }

  return `${rows.map(renderCsvRow).join('\n')}\n`;
}

/**
 * Заключает ячейку с запятой, кавычкой или переносом строки в кавычки и удваивает внутренние
 * кавычки.
 */
function renderCsvValue(value: CsvCell): string {
  const text = String(value);

  if (!/[",\r\n]/.test(text)) {
    return text;
  }

  return `"${text.replaceAll('"', '""')}"`;
}
