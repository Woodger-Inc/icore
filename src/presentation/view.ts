/**
 * Модуль задаёт нейтральные представления результата команды и создаёт их без привязки к формату
 * вывода.
 *
 * Преобразование прикладных данных выполняет приложение. Форматирование и запись текста выполняются
 * после создания представления.
 */

/** Числа и логические значения преобразуются в текст при формировании CSV. */
export type CsvCell = string | number | boolean;

/** Упорядоченные ячейки одной строки CSV, в том числе строки заголовков. */
export type CsvRow = readonly CsvCell[];

/** Готовые текстовые ячейки одной строки таблицы. */
export type TextTableRow = readonly string[];

/** Именованные поля для вывода в таблицу, CSV или JSON. */
export type PresentationRecord = Readonly<Record<string, unknown>>;

/** Пустой результат не создаёт текста ни в одном формате. */
export type EmptyPresentationView = {
  type: 'empty';
};

/** Готовый текст выводится без изменений при любом формате. */
export type TextPresentationView = {
  type: 'text';
  value: string;
};

/** Одна запись или null для вывода в выбранном формате. */
export type RecordPresentationView = {
  type: 'record';
  value: PresentationRecord | null;
};

/** Список записей, поля которых определяют столбцы таблицы или CSV. */
export type RecordsPresentationView = {
  type: 'records';
  value: readonly PresentationRecord[];
};

/** Строки таблицы с заранее заданным порядком текстовых ячеек. */
export type TablePresentationView = {
  type: 'table';
  rows: readonly TextTableRow[];
};

/** Строки CSV с заданным порядком ячеек и сохранением простых типов. */
export type CsvPresentationView = {
  type: 'csv';
  rows: readonly CsvRow[];
};

/** Варианты представления различаются по полю type. */
export type PresentationView =
  | EmptyPresentationView
  | TextPresentationView
  | RecordPresentationView
  | RecordsPresentationView
  | TablePresentationView
  | CsvPresentationView;

/** Результат команды в одном из поддерживаемых представлений. */
export type PresentationResult = PresentationView;

/** Фабрика создаёт представление до выбора формата. */
export type PresentationViewFactory = {
  /** Обозначает отсутствие вывода. */
  empty(): EmptyPresentationView;
  /** Сохраняет готовый текст, включая переводы строк. */
  text(value: string): TextPresentationView;
  /** Принимает одну запись или null. */
  record(value: PresentationRecord | null): RecordPresentationView;
  /** Принимает записи с возможными различиями в наборе полей. */
  records(value: readonly PresentationRecord[]): RecordsPresentationView;
  /** Сохраняет подготовленные строки таблицы. */
  table(rows: readonly TextTableRow[]): TablePresentationView;
  /** Сохраняет строки CSV вместе с переданными заголовками. */
  csv(rows: readonly CsvRow[]): CsvPresentationView;
};

/** Создаёт фабрику, которая сохраняет переданные данные до этапа форматирования. */
export function createPresentationViewFactory(): PresentationViewFactory {
  return {
    /** Подавляет вывод независимо от выбранного формата. */
    empty() {
      return {
        type: 'empty'
      };
    },
    /** Оставляет оформление и завершающий перевод строки на стороне вызывающего кода. */
    text(value) {
      return {
        type: 'text',
        value
      };
    },
    /** Сохраняет null как отсутствие записи, отличая его от объекта без полей. */
    record(value) {
      return {
        type: 'record',
        value
      };
    },
    /** Откладывает определение общих столбцов до выбора формата. */
    records(value) {
      return {
        type: 'records',
        value
      };
    },
    /** Оставляет порядок столбцов таким, каким его задал вызывающий код. */
    table(rows) {
      return {
        type: 'table',
        rows
      };
    },
    /** Сохраняет исходные типы ячеек до преобразования в выбранный формат. */
    csv(rows) {
      return {
        type: 'csv',
        rows
      };
    }
  };
}
