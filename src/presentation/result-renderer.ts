/**
 * Модуль проверяет форму представления и выбирает способ вывода в JSON, CSV или текстовую таблицу.
 * Для объектов он формирует строки и определяет порядок столбцов.
 *
 * Решения о составе прикладных полей и доставке текста остаются за пределами модуля.
 */

import type { PresentationFormat } from './format-options';
import { renderCsv } from './renderers/csv';
import { renderJson } from './renderers/json';
import { renderTextTable } from './renderers/table';
import type { CsvCell, CsvRow, PresentationRecord, PresentationResult, TextTableRow } from './view';

/**
 * Форматирует представление с учётом выбранного формата. Готовый текст и пустой результат не
 * зависят от формата. Для объектов использует их собственные поля.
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

/**
 * Проверяет вид представления и содержимое вложенных строк до передачи данных на форматирование.
 */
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

/** Выбирает сами данные без служебной оболочки представления для передачи в JSON. */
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

/** Выводит поля одной записи отдельными строками с именем и значением. */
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

/** Согласует столбцы всех записей и оставляет пустые ячейки на месте отсутствующих полей. */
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

/** Для одной записи формирует строку заголовков и строку значений в том же порядке. */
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

/** Приводит все записи к общему набору столбцов без чтения унаследованных свойств. */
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

/** Подготавливает ячейки CSV для выравнивания в текстовой таблице. */
function rowsToTextRows(rows: readonly CsvRow[]): TextTableRow[] {
  return rows.map((row) => row.map(formatPresentationCell));
}

/** Закрепляет за каждым полем столбец в порядке первого появления среди записей. */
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

/** Оставляет пропуски пустыми, а составные значения представляет в одной ячейке. */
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

  // JSON.stringify может вернуть undefined. В этом случае для отображения значения допустимо
  // стандартное преобразование String, поэтому отключаем правило no-base-to-string.
  // oxlint-disable-next-line typescript/no-base-to-string
  return JSON.stringify(value) ?? String(value);
}

/** Сохраняет простые значения CSV до экранирования, остальные приводит к тексту. */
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

/** При расширении набора представлений требует явно обработать новый вариант. */
function assertNever(value: never): never {
  throw new Error(`Unexpected presentation result: ${String(value)}`);
}

/** Отличает объект с именованными полями от массива и null. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Допускает в строке таблицы только заранее подготовленные строки. */
function isTextTableRow(value: unknown): value is TextTableRow {
  return isArrayOf(value, (cell): cell is string => typeof cell === 'string');
}

/** Проверяет каждую ячейку перед передачей строки в CSV. */
function isCsvRow(value: unknown): value is CsvRow {
  return isArrayOf(value, isCsvCell);
}

/** Ограничивает значения ячеек CSV строками, числами и логическими значениями. */
function isCsvCell(value: unknown): value is CsvCell {
  return (
    typeof value === 'string'
    || typeof value === 'number'
    || typeof value === 'boolean'
  );
}

/** Проверяет все позиции массива, в том числе пропуски в разреженных строках. */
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
