/**
 * Модуль определяет коды ошибок CLI, их категории и структуру данных для каждого кода. Проверяет
 * соответствие кода и данных при создании и распознавании ошибки, в том числе из другой копии
 * пакета.
 *
 * Разбор аргументов, проверка значений опций и поиск команд остаются в вызывающих модулях.
 */

type OptionIdentityDetails = {
  argument: string;
  option: string;
};

type UnknownCommandDetails =
  | {
    reason: 'unresolved';
    command: string;
    positionals: readonly string[];
  }
  | {
    reason: 'path-mismatch';
    command: string;
    path: readonly string[];
    positionals: readonly string[];
  };

type UnexpectedArgumentDetails =
  | {
    reason: 'malformed-option';
    argument: string;
  }
  | {
    reason: 'unknown-option';
    argument: string;
    option: string;
  }
  | {
    reason: 'option-before-command';
    argument: string;
  };

type ExpectedRequiredArgumentDetails =
  | {
    reason: 'option';
    argument: string;
    option: string;
  }
  | {
    reason: 'positional';
    argument: string;
    positional: string;
  };

type InvalidOptionTypeDetails = OptionIdentityDetails & (
  | {
    expected: 'string' | 'boolean flag' | 'number';
    value: unknown;
  }
  | {
    expected: 'integer';
    value: string | number;
  }
  | {
    expected: 'minimum';
    min: number;
    value: number;
  }
  | {
    expected: 'maximum';
    max: number;
    value: number;
  }
);

type InvalidOptionDefaultDetails = OptionIdentityDetails & (
  | {
    expected: 'string' | 'boolean' | 'number';
    value: unknown;
  }
  | {
    expected: 'integer';
    value: number;
  }
  | {
    expected: 'minimum';
    min: number;
    value: number;
  }
  | {
    expected: 'maximum';
    max: number;
    value: number;
  }
  | {
    expected: 'choice';
    choices: readonly (string | number)[];
    value: string | number;
  }
);

/** Определяет состав данных для каждого кода ошибки. */
export type IcoreErrorDetailsMap = {
  UNKNOWN_COMMAND: UnknownCommandDetails;
  UNEXPECTED_ARGUMENT: UnexpectedArgumentDetails;
  DUPLICATE_ARGUMENT: OptionIdentityDetails;
  EXPECTED_REQUIRED_ARGUMENT: ExpectedRequiredArgumentDetails;
  INVALID_OPTION_TYPE: InvalidOptionTypeDetails;
  INVALID_OPTION_CHOICE: OptionIdentityDetails & {
    choices: readonly (string | number)[];
    value: string | number;
  };
  UNEXPECTED_POSITIONAL: {
    command: string;
    positional: string;
    positionals: readonly string[];
    matchedPath?: readonly string[];
  };
  INVALID_OPTION_ALIAS: OptionIdentityDetails & {
    alias: unknown;
  };
  DUPLICATE_ALIAS: {
    argument: string;
    alias: string;
  };
  INVALID_OPTION_DEFAULT: InvalidOptionDefaultDetails;
  DUPLICATE_COMMAND: {
    command: string;
  };
};

/** Стабильный код, по которому приложение обрабатывает ошибку без разбора её текста. */
export type IcoreErrorCode = keyof IcoreErrorDetailsMap;

/** Поля ошибки, соответствующие выбранному коду. */
export type IcoreErrorDetails<TCode extends IcoreErrorCode> =
  Readonly<IcoreErrorDetailsMap[TCode]>;

/** Отличает ошибку пользовательского ввода от ошибки в объявлении команды или опции. */
export type IcoreErrorCategory = 'usage' | 'definition';

type DetailsRecord = Readonly<Record<string, unknown>>;

/** Объединение сохраняет связь кода с типом данных после сужения. */
export type AnyIcoreError = {
  [TCode in IcoreErrorCode]: IcoreError<TCode>;
}[IcoreErrorCode];

const icoreErrorCategoryByCode = {
  UNKNOWN_COMMAND: 'usage',
  UNEXPECTED_ARGUMENT: 'usage',
  DUPLICATE_ARGUMENT: 'usage',
  EXPECTED_REQUIRED_ARGUMENT: 'usage',
  INVALID_OPTION_TYPE: 'usage',
  INVALID_OPTION_CHOICE: 'usage',
  UNEXPECTED_POSITIONAL: 'usage',
  INVALID_OPTION_ALIAS: 'definition',
  DUPLICATE_ALIAS: 'definition',
  INVALID_OPTION_DEFAULT: 'definition',
  DUPLICATE_COMMAND: 'definition'
} as const satisfies Record<IcoreErrorCode, IcoreErrorCategory>;

const icoreErrorBrand = Symbol.for('icore.error.IcoreError.v1');

type ErrorArguments<TCode extends IcoreErrorCode> = {
  [K in TCode]: [code: K, message: string, details: IcoreErrorDetails<K>]
}[TCode];

/** Ошибка разбора аргументов, выбора команды, проверки опции или настройки схемы. */
export class IcoreError<
  TCode extends IcoreErrorCode = IcoreErrorCode
> extends Error {
  /** Машиночитаемый код ошибки. */
  readonly code: TCode;
  /** Категория определяется кодом. */
  readonly category: typeof icoreErrorCategoryByCode[TCode];
  /** Данные для программной обработки ошибки. */
  readonly details: IcoreErrorDetails<TCode>;

  /** Отклоняет неизвестный код и несовместимые с ним данные до установки общей метки. */
  constructor(...args: ErrorArguments<TCode>) {
    const [code, message, details] = args;
    super(message);

    if (!IcoreError.isIcoreErrorCode(code) || !validDetails(code, details)) {
      throw new TypeError('Invalid icore error code or details');
    }

    this.name = 'IcoreError';
    this.code = code;
    this.category = icoreErrorCategoryByCode[code];
    this.details = details;
    Object.defineProperty(this, icoreErrorBrand, {
      value: true
    });
    Object.setPrototypeOf(this, new.target.prototype);
  }

  /** Проверяет происхождение ошибки и соответствие данных её коду. */
  static is(error: unknown): error is AnyIcoreError;
  /** При заданном коде дополнительно уточняет тип данных ошибки. */
  static is<TCode extends IcoreErrorCode>(error: unknown, code: TCode): error is IcoreError<TCode>;
  /** Если чтение полей постороннего объекта завершается ошибкой, проверка возвращает false. */
  static is(error: unknown, code?: IcoreErrorCode): error is AnyIcoreError {
    try {
      if (!IcoreError.hasIcoreErrorIdentity(error)) {
        return false;
      }

      const errorCode = error['code'];

      if (
        !IcoreError.isIcoreErrorCode(errorCode)
        || (code !== undefined && errorCode !== code)
        || error['category'] !== icoreErrorCategoryByCode[errorCode]
      ) {
        return false;
      }

      return validDetails(errorCode, error['details']);
    }
    catch {
      return false;
    }
  }

  /** Ошибку из другой копии пакета распознаём по собственной метке экземпляра. */
  private static hasIcoreErrorIdentity(error: unknown): error is Error & DetailsRecord {
    if (!(error instanceof Error) || !IcoreError.isDetailsRecord(error)) {
      return false;
    }

    if (error instanceof IcoreError) {
      return true;
    }

    if (
      IcoreError.ownsProperty(error, icoreErrorBrand)
      && Reflect.get(error, icoreErrorBrand) === true
    ) {
      return true;
    }

    return false;
  }

  /** Учитывает только коды, для которых задана категория. */
  private static isIcoreErrorCode(value: unknown): value is IcoreErrorCode {
    return typeof value === 'string'
      && IcoreError.ownsProperty(icoreErrorCategoryByCode, value);
  }

  /** Исключает массивы и null из объектов с именованными полями. */
  private static isDetailsRecord(value: unknown): value is DetailsRecord {
    return typeof value === 'object'
      && value !== null
      && !Array.isArray(value);
  }

  /** Проверяет принадлежность метки или кода самому объекту. */
  private static ownsProperty(value: object, key: PropertyKey): boolean {
    return Object.hasOwn(value, key);
  }
}

/** Распознаёт совместимые ошибки, в том числе из другой копии пакета в той же среде JavaScript. */
export function isIcoreError(error: unknown): error is AnyIcoreError;
/** Проверяет указанный код и уточняет тип связанных с ним данных. */
export function isIcoreError<TCode extends IcoreErrorCode>(
  error: unknown,
  code: TCode
): error is IcoreError<TCode>;
/** Без ограничения по коду сохраняет все варианты объединения ошибок. */
export function isIcoreError(error: unknown, code?: IcoreErrorCode): error is AnyIcoreError {
  return code === undefined
    ? IcoreError.is(error)
    : IcoreError.is(error, code);
}

/** Для числовых и строковых списков выбора исключает остальные типы значений. */
function isScalar(value: unknown): value is number | string {
  return typeof value === 'number' || typeof value === 'string';
}

/** Проверяет форму массива и каждый элемент перед сужением типа ошибки. */
function isList(value: unknown, accepts: (item: unknown) => boolean): boolean {
  if (!Array.isArray(value)) {
    return false;
  }

  // Array.every пропускает незаполненные элементы массива. Здесь нужно проверить каждый элемент.
  for (const item of value as unknown[]) {
    if (!accepts(item)) {
      return false;
    }
  }

  return true;
}

/** Строковые поля протокола не допускают неявного преобразования. */
function isString(value: unknown): value is string {
  return typeof value === 'string';
}

/** Проверяет обязательные поля выбранного варианта при создании и распознавании ошибки. */
function validDetails(code: IcoreErrorCode, input: unknown): boolean {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return false;
  }

  const details = input as DetailsRecord;
  const { command, option, argument, reason, expected, value } = details;
  const identity = isString(argument) && isString(option);

  switch (code) {
    case 'UNKNOWN_COMMAND':
      return isString(command) && isList(details['positionals'], isString)
        && (reason === 'unresolved'
          || (reason === 'path-mismatch' && isList(details['path'], isString)));
    case 'UNEXPECTED_ARGUMENT':
      return isString(argument) && (
        reason === 'malformed-option' || reason === 'option-before-command'
        || (reason === 'unknown-option' && identity)
      );
    case 'DUPLICATE_ARGUMENT':
      return identity;
    case 'EXPECTED_REQUIRED_ARGUMENT':
      return (reason === 'option' && identity)
        || (reason === 'positional' && isString(argument) && isString(details['positional']));
    case 'UNEXPECTED_POSITIONAL':
      return isString(command) && isString(details['positional'])
        && isList(details['positionals'], isString)
        && (!('matchedPath' in details) || isList(details['matchedPath'], isString));
    case 'INVALID_OPTION_ALIAS':
      return identity && Object.hasOwn(details, 'alias');
    case 'DUPLICATE_ALIAS':
      return isString(argument) && isString(details['alias']);
    case 'DUPLICATE_COMMAND':
      return isString(command);
    case 'INVALID_OPTION_CHOICE':
      return identity && isScalar(value) && isList(details['choices'], isScalar);
    case 'INVALID_OPTION_TYPE':
    case 'INVALID_OPTION_DEFAULT': {
      if (!identity || !Object.hasOwn(details, 'value')) {
        return false;
      }

      const isDefault = code === 'INVALID_OPTION_DEFAULT';

      switch (expected) {
        case 'number':
        case 'string':
          return true;
        case 'boolean':
          return isDefault;
        case 'boolean flag':
          return !isDefault;
        case 'choice':
          return isDefault && isScalar(value) && isList(details['choices'], isScalar);
        case 'integer':
          return typeof value === 'number' || (!isDefault && isString(value));
        case 'minimum':
          return typeof value === 'number' && typeof details['min'] === 'number';
        case 'maximum':
          return typeof value === 'number' && typeof details['max'] === 'number';
        default:
          return false;
      }
    }
  }
}
