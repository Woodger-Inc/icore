/**
 * Defines command options, merges schemas and infers types for option values and presence flags.
 *
 * Other modules parse arguments, validate values and select commands.
 */

type OptionBase<TType extends string> = {
  /** The type of each value after parsing. */
  type: TType;
  /** A short alias consisting of a single ASCII letter. */
  alias?: string;
  /** Requires explicit input when the option has no default. */
  required?: boolean;
};

type OptionValues<TValue> =
  | {
    /** A second occurrence of the same option is an error. */
    multiple?: false;
    default?: TValue;
  }
  | {
    /** Collect each occurrence in input order, including duplicates. */
    multiple: true;
    default?: readonly TValue[];
  };

/** A single occurrence before schema validation. */
export type RawOptionToken = string | boolean;

/**
 * Raw options contain text, a bare flag (true) or a negated flag (false). A repeatable option
 * collects all occurrences, including a bare option whose missing value still needs validation.
 */
export type RawOptionValue = RawOptionToken | readonly RawOptionToken[];

/** Declaring `choices` with `as const` narrows the result type to the listed string literals. */
export type StringOption<TChoices extends readonly string[] = readonly string[]> =
  OptionBase<'string'> & OptionValues<string> & {
    /** Allowed strings, matched case-sensitively. */
    choices?: TChoices;
  };

/** Boolean options allow negation unless the schema restricts the flag syntax. */
export type BooleanOption = OptionBase<'boolean'> & {
  multiple?: false;
  default?: boolean;
  /** Allows only the bare flag, without an explicit value or negation. */
  syntax?: 'flag';
};

/**
 * A numeric option with inclusive bounds and an optional integer requirement. Command-line input
 * must use decimal notation without an exponent, a plus sign or redundant leading zeros.
 */
export type NumberOption<TChoices extends readonly number[] = readonly number[]> =
  OptionBase<'number'> & OptionValues<number> & {
    /** Allowed numeric values. */
    choices?: TChoices;
    /** Requires a safe integer with no nonzero fractional part in the original input. */
    integer?: boolean;
    /** Inclusive lower bound. */
    min?: number;
    /** Inclusive upper bound. */
    max?: number;
  };

/** Supported option definitions. */
export type OptionDefinition =
  | StringOption
  | BooleanOption
  | NumberOption;

/** Schema keys are long option names without the -- prefix. */
export type OptionsSchema = Record<string, OptionDefinition>;

/** Checks declarations from JavaScript before either parser relies on the value shape. */
export function validateOptionMultiplicity(name: string, definition: OptionDefinition): void {
  const multiple: unknown = definition.multiple;

  if (multiple !== undefined && typeof multiple !== 'boolean') {
    throw new TypeError(`Expected 'multiple' for '--${name}' to be a boolean`);
  }

  if (multiple === true && definition.type === 'boolean') {
    throw new TypeError(`Boolean option '--${name}' cannot be repeatable`);
  }
}

type Simplify<TValue> = {
  [TName in keyof TValue]: TValue[TName];
} & {};

type MergeOptionsSchemaPair<
  TLeft extends OptionsSchema,
  TRight extends OptionsSchema
> = Simplify<Omit<TLeft, keyof TRight> & TRight>;

type MergeOptionsSchemasWithResult<
  TSchemas extends readonly OptionsSchema[],
  TResult extends OptionsSchema
> = TSchemas extends readonly [
  infer THead extends OptionsSchema,
  ...infer TRest extends readonly OptionsSchema[]
]
  ? MergeOptionsSchemasWithResult<
    TRest,
    MergeOptionsSchemaPair<TResult, THead>
  >
  : TResult;

/** The merged schema type follows the argument order of mergeOptionsSchema. */
export type MergeOptionsSchemas<TSchemas extends readonly OptionsSchema[]> =
  MergeOptionsSchemasWithResult<TSchemas, Record<never, never>>;

type StringOptionValue<TOption> =
  TOption extends { choices: readonly (infer TChoice extends string)[] }
    ? TChoice
    : string;

type NumberOptionValue<TOption> =
  TOption extends { choices: readonly (infer TChoice extends number)[] }
    ? TChoice
    : number;

type ScalarOptionValue<TOption> =
  TOption extends { type: 'string' }
    ? StringOptionValue<TOption>
    : TOption extends { type: 'boolean' }
      ? boolean
      : TOption extends { type: 'number' }
        ? NumberOptionValue<TOption>
        : never;

// Distribute over a runtime boolean while keeping literal choices together in one array.
type OptionResult<TValue, TMultiple> = TMultiple extends true ? readonly TValue[] : TValue;

type OptionValue<TOption> = TOption extends OptionDefinition
  ? OptionResult<ScalarOptionValue<TOption>, TOption['multiple']>
  : never;

type OptionIsAlwaysPresent<TOption> = TOption extends { required: true }
  ? true
  : TOption extends { default: unknown }
    ? true
    : false;

/**
 * Required options and options with defaults always have values. Other options may be undefined.
 * A supplied repeatable option always produces a read-only array, even for one occurrence.
 */
export type InferOptions<TSchema extends OptionsSchema> = {
  [TName in keyof TSchema]: OptionIsAlwaysPresent<TSchema[TName]> extends true
    ? OptionValue<TSchema[TName]>
    : OptionValue<TSchema[TName]> | undefined;
};

/** The flag is true for explicit values, even when they match the default. */
export type InferProvidedOptions<TSchema extends OptionsSchema> = {
  [TName in keyof TSchema]: boolean;
};

/**
 * Merges schemas while preserving literal types. For repeated names, the last definition replaces
 * the entire earlier definition.
 */
export function mergeOptionsSchema<
  const TSchema extends OptionsSchema,
  const TSchemas extends readonly OptionsSchema[]
>(
  schema: TSchema,
  ...schemas: TSchemas
): MergeOptionsSchemas<readonly [TSchema, ...TSchemas]> {
  const merged = Object.assign(
    Object.create(null) as OptionsSchema,
    schema
  );

  for (const nextSchema of schemas) {
    Object.assign(merged, nextSchema);
  }

  return { ...merged } as MergeOptionsSchemas<readonly [TSchema, ...TSchemas]>;
}
