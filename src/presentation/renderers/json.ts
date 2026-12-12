/**
 * Модуль сериализует подготовленное значение в JSON с отступами и завершающим переводом строки.
 *
 * Преобразование прикладных типов перед сериализацией остаётся за вызывающим кодом.
 */

const jsonIndentationSpaces = 2;

/**
 * Выбрасывает исключение, если значение верхнего уровня нельзя представить в JSON. Ошибки
 * сериализации передаются вызывающему коду.
 */
export function renderJson(value: unknown): string {
  const json = JSON.stringify(value, null, jsonIndentationSpaces);

  if (json === undefined) {
    throw new TypeError('Expected a JSON-serializable value');
  }

  return `${json}\n`;
}
