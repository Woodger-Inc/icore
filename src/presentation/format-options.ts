/**
 * Модуль определяет допустимые форматы вывода, общую схему опции --format и проверку её значений.
 *
 * Преобразование результата в текст и запуск команд выполняют другие модули.
 */

import type { OptionsSchema } from '../options/schema';

/** Тип формата выводится из общего списка. */
export type PresentationFormat = typeof presentationFormats[number];

/** Форматы, доступные встроенным средствам представления. */
export const presentationFormats = ['json', 'table', 'csv'] as const;

/** Общая схема опции --format. Если значение не задано, используется таблица. */
export const presentationFormatOptions = {
  format: {
    type: 'string',
    choices: presentationFormats,
    default: 'table'
  }
} as const satisfies OptionsSchema;

/** Проверяет строку по общему списку поддерживаемых форматов. */
export function isPresentationFormat(value: unknown): value is PresentationFormat {
  return typeof value === 'string'
    && presentationFormats.includes(value as PresentationFormat);
}
