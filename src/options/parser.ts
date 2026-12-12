/**
 * Модуль проверяет значения опций по схеме и применяет значения по умолчанию. Для каждой опции он
 * сохраняет признак явной передачи.
 *
 * Разбор отдельных аргументов, выбор команды и прикладные правила находятся за пределами модуля.
 */

import { IcoreError, type IcoreErrorDetails } from '../errors/icore-error';
import type {
  BooleanOption,
  InferOptions,
  InferProvidedOptions,
  NumberOption,
  OptionDefinition,
  OptionsSchema,
  RawOptionValue,
  StringOption
} from './schema';

type OptionValueSource = 'value' | 'default';

type WithoutOptionIdentity<TDetails> = TDetails extends unknown
  ? Omit<TDetails, 'argument' | 'option'>
  : never;

/** Значения опций после проверки и сведения об их происхождении. */
export type ParseOptionsResult<TSchema extends OptionsSchema> = {
  /** Проверенные значения, включая заданные по умолчанию. */
  options: InferOptions<TSchema>;
  /** Признаки явной передачи опций. */
  provided: InferProvidedOptions<TSchema>;
};

/** Результат проверки части опций. Остальные значения сохраняются для последующего разбора. */
export type ParseOptionsSubsetResult<TSchema extends OptionsSchema> =
  ParseOptionsResult<TSchema> & {
    /** Значения, отсутствующие в переданной схеме. */
    rest: Record<string, RawOptionValue>;
  };

/**
 * Применяет схему и отклоняет неизвестные опции, недопустимые значения и пропуск обязательной опции
 * без значения по умолчанию.
 */
export function parseOptions<const TSchema extends OptionsSchema>(
  schema: TSchema,
  values: Record<string, RawOptionValue>
): InferOptions<TSchema> {
  return parseOptionsDetailed(schema, values).options;
}

/**
 * Отличает явно заданные значения от подставленных по умолчанию. Проверяет только собственные ключи
 * схемы и входных данных.
 */
export function parseOptionsDetailed<const TSchema extends OptionsSchema>(
  schema: TSchema,
  values: Record<string, RawOptionValue>
): ParseOptionsResult<TSchema> {
  const parsed = Object.create(null) as Partial<Record<keyof TSchema, unknown>>;
  const provided = Object.create(null) as Partial<Record<keyof TSchema, boolean>>;

  for (const name of Object.keys(values)) {
    if (!Object.hasOwn(schema, name)) {
      throw createUnexpectedArgumentError(name);
    }
  }

  for (const name of Object.keys(schema) as (keyof TSchema)[]) {
    const definition = schema[name];
    const optionName = String(name);
    const value = Object.hasOwn(values, optionName)
      ? values[optionName]
      : undefined;

    if (definition === undefined) {
      continue;
    }

    provided[name] = value !== undefined;

    if (value === undefined) {
      if ('default' in definition) {
        parsed[name] = parseDefaultOptionValue(optionName, definition);
        continue;
      }

      if (definition.required === true) {
        throw createExpectedRequiredArgumentError(optionName);
      }

      parsed[name] = undefined;
      continue;
    }

    parsed[name] = parseOptionValue(optionName, definition, value);
  }

  return {
    options: { ...parsed } as InferOptions<TSchema>,
    provided: { ...provided } as InferProvidedOptions<TSchema>
  };
}

/**
 * Проверяет только известные схеме опции. Сохраняет остальные имена и значения без преобразования.
 */
export function parseOptionsSubsetDetailed<const TSchema extends OptionsSchema>(
  schema: TSchema,
  values: Record<string, RawOptionValue>
): ParseOptionsSubsetResult<TSchema> {
  const subsetValues = Object.create(null) as Record<string, RawOptionValue>;
  const rest = Object.create(null) as Record<string, RawOptionValue>;

  for (const [name, value] of Object.entries(values)) {
    if (Object.hasOwn(schema, name)) {
      subsetValues[name] = value;
      continue;
    }

    rest[name] = value;
  }

  return {
    ...parseOptionsDetailed(schema, subsetValues),
    rest: { ...rest }
  };
}

/** Выбирает проверку по типу опции, заданному в схеме. */
function parseOptionValue(
  name: string,
  definition: OptionDefinition,
  value: RawOptionValue
): unknown {
  if (definition.type === 'string') {
    return parseStringOption(name, definition, value);
  }

  if (definition.type === 'boolean') {
    return parseBooleanOption(name, definition, value);
  }

  return parseNumberOption(name, definition, value);
}

/** Проверяет значение по умолчанию без разбора строки и относит сбой к ошибкам схемы. */
function parseDefaultOptionValue(name: string, definition: OptionDefinition): unknown {
  const value = definition.default;

  if (definition.type === 'string') {
    if (typeof value !== 'string' || value.trim() === '') {
      throw createExpectedDefaultError(name, 'string', value);
    }

    assertChoice(name, definition.choices, value, 'default');

    return value;
  }

  if (definition.type === 'boolean') {
    if (typeof value !== 'boolean') {
      throw createExpectedDefaultError(name, 'boolean', value);
    }

    return value;
  }

  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw createExpectedDefaultError(name, 'number', value);
  }

  validateNumberConstraints(name, definition, value, 'default');

  return value;
}

/** Отклоняет пустые строки и сохраняет пробелы в допустимом значении. */
function parseStringOption(name: string, definition: StringOption, value: RawOptionValue): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw createExpectedOptionTypeError(name, 'string', value);
  }

  assertChoice(name, definition.choices, value);

  return value;
}

/** Принимает только логические значения и учитывает запрет отрицательной формы флага. */
function parseBooleanOption(
  name: string,
  definition: BooleanOption,
  value: RawOptionValue
): boolean {
  if (definition.syntax === 'flag') {
    if (value === true) {
      return true;
    }

    throw createExpectedOptionTypeError(name, 'boolean flag', value);
  }

  if (value === true) {
    return true;
  }

  if (value === false) {
    return false;
  }

  throw createExpectedOptionTypeError(name, 'boolean flag', value);
}

/** Проверяет десятичную запись до преобразования, чтобы исключить другие форматы Number(). */
function parseNumberOption(name: string, definition: NumberOption, value: RawOptionValue): number {
  if (typeof value !== 'string' || value.trim() === '') {
    throw createExpectedOptionTypeError(name, 'number', value);
  }

  if (!/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value)) {
    throw createExpectedOptionTypeError(name, 'number', value);
  }

  const parsed = Number(value);

  if (!Number.isFinite(parsed)) {
    throw createExpectedOptionTypeError(name, 'number', value);
  }

  validateNumberConstraints(name, definition, parsed, 'value', value);

  return parsed;
}

/**
 * Последовательно проверяет целочисленность, включительные границы и список значений. Источник
 * значения определяет категорию ошибки.
 */
function validateNumberConstraints(
  name: string,
  definition: NumberOption,
  parsed: number,
  source: OptionValueSource,
  raw?: string
): void {
  // Number() может округлить дробь до безопасного целого, поэтому сверяем исходную запись.
  if (
    definition.integer === true
    && (!Number.isSafeInteger(parsed) || (raw !== undefined && /\.\d*[1-9]/.test(raw)))
  ) {
    const message = `Expected '--${name}' as a safe integer`;

    if (source === 'default') {
      throw createInvalidOptionDefaultError(
        name,
        message,
        {
          expected: 'integer',
          value: parsed
        }
      );
    }

    throw createInvalidOptionTypeError(
      name,
      message,
      {
        expected: 'integer',
        value: raw ?? parsed
      }
    );
  }

  if (definition.min !== undefined && parsed < definition.min) {
    const message = `Expected '--${name}' to be greater than or equal to ${String(definition.min)}`;

    if (source === 'default') {
      throw createInvalidOptionDefaultError(
        name,
        message,
        {
          expected: 'minimum',
          min: definition.min,
          value: parsed
        }
      );
    }

    throw createInvalidOptionTypeError(
      name,
      message,
      {
        expected: 'minimum',
        min: definition.min,
        value: parsed
      }
    );
  }

  if (definition.max !== undefined && parsed > definition.max) {
    const message = `Expected '--${name}' to be less than or equal to ${String(definition.max)}`;

    if (source === 'default') {
      throw createInvalidOptionDefaultError(
        name,
        message,
        {
          expected: 'maximum',
          max: definition.max,
          value: parsed
        }
      );
    }

    throw createInvalidOptionTypeError(
      name,
      message,
      {
        expected: 'maximum',
        max: definition.max,
        value: parsed
      }
    );
  }

  assertChoice(name, definition.choices, parsed, source);
}

/** Проверяет принадлежность списку без приведения типов. */
function assertChoice<TValue extends string | number>(
  name: string,
  choices: readonly TValue[] | undefined,
  value: TValue,
  source: OptionValueSource = 'value'
): void {
  if (choices === undefined || choices.includes(value)) {
    return;
  }

  const message = `Expected '--${name}' as one of: ${choices.join(', ')}`;

  if (source === 'default') {
    throw createInvalidOptionDefaultError(
      name,
      message,
      {
        expected: 'choice',
        choices: [...choices],
        value
      }
    );
  }

  throw createInvalidOptionChoiceError(name, choices, value, message);
}

/** Сохраняет имя опции, отсутствующей в схеме команды. */
function createUnexpectedArgumentError(name: string): IcoreError<'UNEXPECTED_ARGUMENT'> {
  return new IcoreError(
    'UNEXPECTED_ARGUMENT',
    `Unexpected argument '--${name}'`,
    {
      reason: 'unknown-option',
      argument: `--${name}`,
      option: name
    }
  );
}

/** Указывает, какая обязательная опция пропущена. */
function createExpectedRequiredArgumentError(
  name: string
): IcoreError<'EXPECTED_REQUIRED_ARGUMENT'> {
  return new IcoreError(
    'EXPECTED_REQUIRED_ARGUMENT',
    `Expected required argument '--${name}'`,
    {
      reason: 'option',
      argument: `--${name}`,
      option: name
    }
  );
}

/** Сохраняет введённое значение и ожидаемый тип опции. */
function createExpectedOptionTypeError(
  name: string,
  expected: 'string' | 'boolean flag' | 'number',
  value: unknown
): IcoreError<'INVALID_OPTION_TYPE'> {
  return createInvalidOptionTypeError(
    name,
    `Expected '--${name}' as ${expected}`,
    {
      expected,
      value
    }
  );
}

/** Отделяет ошибочный тип значения по умолчанию от ошибки ввода. */
function createExpectedDefaultError(
  name: string,
  expected: 'string' | 'boolean' | 'number',
  value: unknown
): IcoreError<'INVALID_OPTION_DEFAULT'> {
  return createInvalidOptionDefaultError(
    name,
    `Expected default for '--${name}' as ${expected}`,
    {
      expected,
      value
    }
  );
}

/** Добавляет к нарушенному ограничению полное имя аргумента и ключ схемы. */
function createInvalidOptionTypeError(
  name: string,
  message: string,
  details: WithoutOptionIdentity<IcoreErrorDetails<'INVALID_OPTION_TYPE'>>
): IcoreError<'INVALID_OPTION_TYPE'> {
  return new IcoreError(
    'INVALID_OPTION_TYPE',
    message,
    {
      argument: `--${name}`,
      option: name,
      ...details
    }
  );
}

/** Возвращает допустимые варианты вместе с отклонённым значением. */
function createInvalidOptionChoiceError<TValue extends string | number>(
  name: string,
  choices: readonly TValue[],
  value: TValue,
  message: string
): IcoreError<'INVALID_OPTION_CHOICE'> {
  return new IcoreError(
    'INVALID_OPTION_CHOICE',
    message,
    {
      argument: `--${name}`,
      option: name,
      choices: [...choices],
      value
    }
  );
}

/** Связывает неверное значение по умолчанию с опцией, объявленной в схеме. */
function createInvalidOptionDefaultError(
  name: string,
  message: string,
  details: WithoutOptionIdentity<IcoreErrorDetails<'INVALID_OPTION_DEFAULT'>>
): IcoreError<'INVALID_OPTION_DEFAULT'> {
  return new IcoreError(
    'INVALID_OPTION_DEFAULT',
    message,
    {
      argument: `--${name}`,
      option: name,
      ...details
    }
  );
}
