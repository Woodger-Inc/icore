/**
 * Parses command-line arguments into options and positional arguments.
 *
 * The schema maps short aliases to option names and helps distinguish option values from flags.
 * Command selection and value validation happen separately.
 */

import {
  validateOptionMultiplicity,
  type OptionDefinition,
  type OptionsSchema,
  type RawOptionToken,
  type RawOptionValue
} from '../options/schema';
import { IcoreError } from '../errors/icore-error';

/** Syntax enabled for the selected command or a standalone parse. */
export type ParseArgvOptions = {
  /** Accept groups such as -abc only when every letter names a boolean flag. */
  readonly allowGroupedFlags?: boolean;
};

/** Parsed arguments before handler selection and option validation. */
export type ParsedArgv = {
  /** Positional arguments in input order, including everything after --. */
  positionals: string[];
  /** Raw values keyed by long option name. */
  options: Record<string, RawOptionValue>;
};

type ShortAliasDefinition = {
  name: string;
  definition: OptionDefinition;
};

const shortOptionPrefix = '-';
const longOptionPrefix = '--';
const negatedOptionPrefix = 'no-';
const optionValueSeparator = '=';

/**
 * Parses arguments in one pass. The -- delimiter ends option parsing. Short and long names
 * share one entry. Repeated names are errors unless the schema declares multiple values.
 */
export function parseArgv(
  args: readonly string[],
  schema?: OptionsSchema,
  settings: ParseArgvOptions = {}
): ParsedArgv {
  const allowGroupedFlags = readGroupedFlags(settings);
  const positionals: string[] = [];
  const options = Object.create(null) as Record<string, RawOptionToken | RawOptionToken[]>;
  const aliases = buildShortAliasMap(schema);
  let parseOptions = true;

  /** All spellings use the canonical name for duplicate checks and collection. */
  function record(name: string, value: RawOptionToken, definition?: OptionDefinition): void {
    const previous = options[name];

    if (Array.isArray(previous)) {
      previous.push(value);
      return;
    }

    if (previous !== undefined) {
      throw createDuplicateArgumentError(name);
    }

    options[name] = definition?.multiple === true ? [value] : value;
  }

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];

    if (arg === undefined) {
      continue;
    }

    if (!parseOptions) {
      positionals.push(arg);
      continue;
    }

    if (arg === longOptionPrefix) {
      parseOptions = false;
      continue;
    }

    if (allowGroupedFlags && /^-[A-Za-z]{2,}$/.test(arg)) {
      for (const letter of arg.slice(shortOptionPrefix.length)) {
        const alias = aliases.get(letter);

        if (alias === undefined) {
          throw createUnexpectedArgumentError(arg, `Unknown flag '-${letter}' in '${arg}'`);
        }

        if (alias.definition.type !== 'boolean') {
          throw createUnexpectedArgumentError(
            arg,
            `Option '-${letter}' requires a value and cannot appear in '${arg}'`
          );
        }

        record(alias.name, true);
      }

      continue;
    }

    if (isShortOptionToken(arg)) {
      const alias = aliases.get(arg.slice(shortOptionPrefix.length));

      if (alias === undefined) {
        positionals.push(arg);
        continue;
      }

      if (alias.definition.type === 'boolean') {
        record(alias.name, true);
        continue;
      }

      const nextArg = args[index + 1];

      if (nextArg !== undefined && nextArg !== longOptionPrefix) {
        record(alias.name, nextArg, alias.definition);
        index += 1;
        continue;
      }

      record(alias.name, true, alias.definition);
      continue;
    }

    if (!arg.startsWith(longOptionPrefix)) {
      positionals.push(arg);
      continue;
    }

    const option = arg.slice(longOptionPrefix.length);
    const separatorIndex = option.indexOf(optionValueSeparator);
    const name = separatorIndex === -1
      ? option
      : option.slice(0, separatorIndex);

    if (name === '') {
      throw createUnexpectedArgumentError(arg);
    }

    const definition = getOwnOptionDefinition(schema, name);

    if (
      separatorIndex === -1
      && definition === undefined
      && name.startsWith(negatedOptionPrefix)
    ) {
      const negatedName = name.slice(negatedOptionPrefix.length);
      const negatedDefinition = getOwnOptionDefinition(schema, negatedName);

      if (negatedDefinition?.type === 'boolean') {
        record(negatedName, false);
        continue;
      }
    }

    if (separatorIndex !== -1) {
      record(name, option.slice(separatorIndex + optionValueSeparator.length), definition);
      continue;
    }

    if (definition?.type === 'boolean') {
      record(name, true);
      continue;
    }

    const nextArg = args[index + 1];

    if (
      nextArg !== undefined && nextArg !== longOptionPrefix
      && (definition !== undefined || !nextArg.startsWith(shortOptionPrefix))
    ) {
      record(name, nextArg, definition);
      index += 1;
      continue;
    }

    record(name, true, definition);
  }

  for (const value of Object.values(options)) {
    if (Array.isArray(value)) {
      Object.freeze(value);
    }
  }

  return { positionals, options: { ...options } };
}

/** Checks tokenization rules when building a registry or adding shortcut flags. */
export function validateArgvSchema(schema: OptionsSchema, settings: ParseArgvOptions): void {
  readGroupedFlags(settings);
  buildShortAliasMap(schema);
}

/** Rejects non-boolean settings from untyped callers before interpreting any token. */
function readGroupedFlags({ allowGroupedFlags = false }: ParseArgvOptions): boolean {
  if (typeof allowGroupedFlags !== 'boolean') {
    throw new TypeError('Expected allowGroupedFlags to be a boolean');
  }

  return allowGroupedFlags;
}

/** Recognizes a shortcut without selecting a command or guessing which other flags take values. */
export function isShortcutToken(token: string, schema: OptionsSchema): boolean {
  if (token.startsWith(longOptionPrefix)) {
    const [name] = token.slice(longOptionPrefix.length).split(optionValueSeparator, 1);

    return name !== undefined && Object.hasOwn(schema, name);
  }

  return isShortOptionToken(token) && buildShortAliasMap(schema).has(token.slice(1));
}

/** Looks up only options declared directly on the schema. */
function getOwnOptionDefinition(
  schema: OptionsSchema | undefined,
  name: string
): OptionDefinition | undefined {
  if (schema === undefined || !Object.hasOwn(schema, name)) {
    return undefined;
  }

  return schema[name];
}

/** Checks that short aliases are unique and maps them to their long option names. */
function buildShortAliasMap(schema: OptionsSchema | undefined): Map<string, ShortAliasDefinition> {
  const aliases = new Map<string, ShortAliasDefinition>();

  if (schema === undefined) {
    return aliases;
  }

  for (const name of Object.keys(schema)) {
    const definition = schema[name];

    if (definition === undefined) {
      continue;
    }

    validateOptionMultiplicity(name, definition);

    if (definition.alias === undefined) {
      continue;
    }

    assertShortAlias(name, definition.alias);

    if (aliases.has(definition.alias)) {
      throw createDuplicateAliasError(definition.alias);
    }

    aliases.set(definition.alias, {
      name,
      definition
    });
  }

  return aliases;
}

/** Requires a single ASCII letter. Aliases are case-sensitive. */
function assertShortAlias(name: string, alias: string): void {
  if (/^[A-Za-z]$/.test(alias)) {
    return;
  }

  throw createInvalidOptionAliasError(name, alias);
}

/** Distinguishes a single short option from a long option or a group of flags. */
function isShortOptionToken(arg: string): boolean {
  return arg.length === shortOptionPrefix.length + 1
    && arg.startsWith(shortOptionPrefix)
    && !arg.startsWith(longOptionPrefix);
}

/** Reports the long option name regardless of which form the caller repeated. */
function createDuplicateArgumentError(name: string): IcoreError<'DUPLICATE_ARGUMENT'> {
  return new IcoreError(
    'DUPLICATE_ARGUMENT',
    `Unexpected duplicate argument '--${name}'`,
    {
      argument: `--${name}`,
      option: name
    }
  );
}

/** Preserves the original token when reporting malformed option syntax. */
function createUnexpectedArgumentError(
  argument: string,
  message = `Unexpected argument '${argument}'`
): IcoreError<'UNEXPECTED_ARGUMENT'> {
  return new IcoreError(
    'UNEXPECTED_ARGUMENT',
    message,
    {
      reason: 'malformed-option',
      argument
    }
  );
}

/** Reports a short alias collision as a schema definition error. */
function createDuplicateAliasError(alias: string): IcoreError<'DUPLICATE_ALIAS'> {
  return new IcoreError(
    'DUPLICATE_ALIAS',
    `Unexpected duplicate alias '-${alias}'`,
    {
      alias,
      argument: `-${alias}`
    }
  );
}

/** Reports the invalid alias alongside the long option name. */
function createInvalidOptionAliasError(
  name: string,
  alias: string
): IcoreError<'INVALID_OPTION_ALIAS'> {
  return new IcoreError(
    'INVALID_OPTION_ALIAS',
    `Expected alias for '--${name}' as single ASCII letter`,
    {
      argument: `--${name}`,
      option: name,
      alias
    }
  );
}
