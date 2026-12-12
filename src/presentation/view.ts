/**
 * Defines and creates views of command results independently of the output format.
 *
 * The application maps domain data to a view. Rendering and writing the text happen later.
 */

/** CSV rendering converts numbers and booleans to text. */
export type CsvCell = string | number | boolean;

/** The ordered cells of a CSV row, including a header row. */
export type CsvRow = readonly CsvCell[];

/** Preformatted cells of a single text table row. */
export type TextTableRow = readonly string[];

/** Named fields for table, CSV or JSON output. */
export type PresentationRecord = Readonly<Record<string, unknown>>;

/** An empty result produces no text in any format. */
export type EmptyPresentationView = {
  type: 'empty';
};

/** Preformatted text passes through unchanged in every format. */
export type TextPresentationView = {
  type: 'text';
  value: string;
};

/** A single record or null for rendering in the selected format. */
export type RecordPresentationView = {
  type: 'record';
  value: PresentationRecord | null;
};

/** Records whose fields determine the table or CSV columns. */
export type RecordsPresentationView = {
  type: 'records';
  value: readonly PresentationRecord[];
};

/** Table rows with text cells in a predefined order. */
export type TablePresentationView = {
  type: 'table';
  rows: readonly TextTableRow[];
};

/** CSV rows that preserve cell order and primitive types. */
export type CsvPresentationView = {
  type: 'csv';
  rows: readonly CsvRow[];
};

/** The type field distinguishes the supported views. */
export type PresentationView =
  | EmptyPresentationView
  | TextPresentationView
  | RecordPresentationView
  | RecordsPresentationView
  | TablePresentationView
  | CsvPresentationView;

/** A command result expressed as one of the supported views. */
export type PresentationResult = PresentationView;

/** Creates views before the output format is selected. */
export type PresentationViewFactory = {
  /** Indicates that the command produces no output. */
  empty(): EmptyPresentationView;
  /** Preserves preformatted text, including line breaks. */
  text(value: string): TextPresentationView;
  /** Accepts a single record or null. */
  record(value: PresentationRecord | null): RecordPresentationView;
  /** Accepts records that may have different sets of fields. */
  records(value: readonly PresentationRecord[]): RecordsPresentationView;
  /** Preserves the prepared table rows. */
  table(rows: readonly TextTableRow[]): TablePresentationView;
  /** Preserves the CSV rows, including any supplied header. */
  csv(rows: readonly CsvRow[]): CsvPresentationView;
};

/** Creates a factory that retains the supplied data until rendering. */
export function createPresentationViewFactory(): PresentationViewFactory {
  return {
    /** Suppresses output in every format. */
    empty() {
      return {
        type: 'empty'
      };
    },
    /** Leaves formatting and any trailing newline to the caller. */
    text(value) {
      return {
        type: 'text',
        value
      };
    },
    /** Preserves the distinction between a missing record (null) and a record with no fields. */
    record(value) {
      return {
        type: 'record',
        value
      };
    },
    /** Defers the choice of shared columns until the output format is known. */
    records(value) {
      return {
        type: 'records',
        value
      };
    },
    /** Keeps the column order specified by the caller. */
    table(rows) {
      return {
        type: 'table',
        rows
      };
    },
    /** Preserves the original cell types until rendering in the selected format. */
    csv(rows) {
      return {
        type: 'csv',
        rows
      };
    }
  };
}
