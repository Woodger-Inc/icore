/**
 * Модуль объединяет фабрику представлений и средства форматирования JSON, CSV и текстовых таблиц.
 *
 * Структуру прикладных данных задаёт приложение. Исполнением команд и записью результата занимается
 * терминал.
 */

import { presentationFormats, type PresentationFormat } from './format-options';
import { renderCsv, renderCsvRow } from './renderers/csv';
import { renderJson } from './renderers/json';
import { renderTextTable } from './renderers/table';
import { renderPresentationResult } from './result-renderer';
import {
  createPresentationViewFactory,
  type CsvRow,
  type PresentationResult,
  type PresentationViewFactory,
  type TextTableRow
} from './view';

/** Средства прямого форматирования подготовленных приложением данных. */
export type PresentationRenderers = {
  json: {
    /** Сериализует значение целиком, включая вложенные структуры. */
    render(value: unknown): string;
  };
  table: {
    /** Выравнивает готовые текстовые ячейки по столбцам. */
    render(rows: readonly TextTableRow[]): string;
  };
  csv: {
    /** Формирует документ с переводом строки после последней записи. */
    render(rows: readonly CsvRow[]): string;
    /** Формирует одну строку CSV без завершающего перевода строки. */
    renderRow(row: CsvRow): string;
  };
};

/** Единый интерфейс для создания представлений и выбора формата вывода. */
export type Presentation = PresentationViewFactory & {
  formats: typeof presentationFormats;
  /** Выбирает способ форматирования по виду результата и запрошенному формату. */
  render(result: PresentationResult, format?: PresentationFormat): string;
  renderers: PresentationRenderers;
};

export type { PresentationResult } from './view';

/**
 * Создаёт набор средств представления для терминала. Приложение само выбирает поля и переводит
 * предметные данные в подходящий вид.
 */
export function createPresentation(): Presentation {
  const viewFactory = createPresentationViewFactory();

  return {
    ...viewFactory,
    formats: presentationFormats,
    render: renderPresentationResult,
    renderers: {
      json: {
        render: renderJson
      },
      table: {
        render: renderTextTable
      },
      csv: {
        render: renderCsv,
        renderRow: renderCsvRow
      }
    }
  };
}
