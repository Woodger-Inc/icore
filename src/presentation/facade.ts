/**
 * Combines a view factory with renderers for JSON, CSV and text tables.
 *
 * The application defines the data structure. The terminal runs commands and writes their output.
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

/** Renderers for data prepared by the application. */
export type PresentationRenderers = {
  json: {
    /** Serializes the entire value, including nested structures. */
    render(value: unknown): string;
  };
  table: {
    /** Aligns preformatted text cells by column. */
    render(rows: readonly TextTableRow[]): string;
  };
  csv: {
    /** Renders a document with a newline after the last row. */
    render(rows: readonly CsvRow[]): string;
    /** Renders a single CSV row without a trailing newline. */
    renderRow(row: CsvRow): string;
  };
};

/** A single interface for creating views and selecting the output format. */
export type Presentation = PresentationViewFactory & {
  formats: typeof presentationFormats;
  /** Chooses a renderer based on the result type and requested format. */
  render(result: PresentationResult, format?: PresentationFormat): string;
  renderers: PresentationRenderers;
};

export type { PresentationResult } from './view';

/**
 * Creates presentation tools for the terminal. The application selects the fields and maps domain
 * data to a suitable view.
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
