/**
 * Validates option values against a schema, applies defaults and records which options the caller
 * supplied explicitly.
 *
 * Other modules tokenize arguments and select commands. The application defines its own rules.
 */

import { IcoreError, type IcoreErrorDetails } from '../errors/icore-error';
import { validateOptionMultiplicity } from './schema';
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

/** Validated option values and information about their source. */
export type ParseOptionsResult<TSchema extends OptionsSchema> = {
  /** Validated values, including defaults. */
  options: InferOptions<TSchema>;
  /** Flags indicating which options the caller supplied explicitly. */
  provided: InferProvidedOptions<TSchema>;
};

/** Validated options with the remaining raw values available for later parsing. */
export type ParseOptionsSubsetResult<TSchema extends OptionsSchema> =
  ParseOptionsResult<TSchema> & {
    /** Raw values for options outside the supplied schema. */
    rest: Record<string, RawOptionValue>;
  };

/**
 * Applies the schema and rejects unknown options, invalid values and missing required options that
 * have no default.
 */
export function parseOptions<const TSchema extends OptionsSchema>(
  schema: TSchema,
  values: Record<string, RawOptionValue>
): InferOptions<TSchema> {
  return parseOptionsDetailed(schema, values).options;
}

/**
 * Distinguishes explicit values from defaults. Only own properties of the schema and input count.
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

    validateOptionMultiplicity(optionName, definition);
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

    if (definition.multiple === true) {
      const items: readonly RawOptionValue[] = Array.isArray(value) ? value : [value];

      if (items.length === 0) {
        throw createExpectedOptionTypeError(optionName, 'nonempty array', value);
      }

      parsed[name] = Object.freeze(Array.from(items, (item) =>
        parseOptionValue(optionName, definition, item)
      ));
      continue;
    }

    parsed[name] = parseOptionValue(optionName, definition, value);
  }

  return {
    options: { ...parsed } as InferOptions<TSchema>,
    provided: { ...provided } as InferProvidedOptions<TSchema>
  };
}

/** Validates options in the schema and preserves the remaining names and values unchanged. */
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

/** Selects the validator for the declared option type. */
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

/** Checks the default without parsing it as text and reports invalid defaults as schema errors. */
function parseDefaultOptionValue(name: string, definition: OptionDefinition): unknown {
  const value = definition.default;

  if (definition.multiple === true) {
    if (!Array.isArray(value)) {
      throw createExpectedDefaultError(name, 'array', value);
    }

    return Object.freeze(Array.from(value, (item: unknown) =>
      validateDefault(name, definition, item)
    ));
  }

  return validateDefault(name, definition, value);
}

/** Every default must satisfy the same choices and numeric constraints as an explicit value. */
function validateDefault(name: string, definition: OptionDefinition, value: unknown): unknown {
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

/** Rejects blank strings and preserves whitespace in valid values. */
function parseStringOption(name: string, definition: StringOption, value: RawOptionValue): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw createExpectedOptionTypeError(name, 'string', value);
  }

  assertChoice(name, definition.choices, value);

  return value;
}

/** Accepts only booleans and enforces any restriction on negated flags. */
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

/** Checks decimal syntax before conversion to exclude other formats accepted by Number(). */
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
 * Checks the integer requirement, inclusive bounds and allowed values in order. The source of the
 * value determines the error category.
 */
function validateNumberConstraints(
  name: string,
  definition: NumberOption,
  parsed: number,
  source: OptionValueSource,
  raw?: string
): void {
  // Number() can round a fraction to a safe integer, so check the original text too.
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

/** Checks membership in the list of choices without coercing the value. */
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

/** Preserves the name of the option missing from the command schema. */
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

/** Identifies the missing required option. */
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

/** Records the supplied value and the expected option type. */
function createExpectedOptionTypeError(
  name: string,
  expected: 'string' | 'boolean flag' | 'number' | 'nonempty array',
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

/** Reports a default of the wrong type as a schema error. */
function createExpectedDefaultError(
  name: string,
  expected: 'string' | 'boolean' | 'number' | 'array',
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

/** Adds the full argument name and schema key to the details of the failed constraint. */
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

/** Reports the allowed choices alongside the rejected value. */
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

/** Associates an invalid default with its option in the schema. */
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
