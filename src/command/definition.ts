/**
 * Command definitions bind a path and an option schema to application hooks.
 *
 * Each descriptor holds an immutable snapshot of the definition. The hooks stay private to the
 * package. The registry selects the command and controls the order of hook calls.
 */

import type {
  InferOptions,
  InferProvidedOptions,
  OptionDefinition,
  OptionsSchema
} from '../options/schema';

/** A nonempty sequence of words. No word may contain whitespace or start with a dash. */
export type CommandPath = readonly [string, ...string[]];

/**
 * Validated options, flags indicating which were supplied, and positionals after the command path.
 */
export type PreparedCommandInput<TSchema extends OptionsSchema> = {
  readonly options: Readonly<InferOptions<TSchema>>;
  readonly provided: Readonly<InferProvidedOptions<TSchema>>;
  readonly positionals: readonly string[];
};

// Infer the context and payload independently even when the handler annotates only one of them.
export type CommandInput<
  TSchema extends OptionsSchema,
  TContext,
  TPayload = void
> = PreparedCommandInput<TSchema> & {
  readonly context: TContext;
} & {
  readonly payload: TPayload;
};

type Preparation<TSchema extends OptionsSchema, TPayload> =
  (input: PreparedCommandInput<TSchema>) => TPayload | Promise<TPayload>;

// Infer the payload before deciding whether the definition requires prepare.
type RequirePreparation<TSchema extends OptionsSchema, TPayload> =
  [TPayload] extends [void] ? unknown : { prepare: Preparation<TSchema, TPayload> };

type Metadata<T, TRequired extends boolean> = TRequired extends true
  ? { readonly metadata: T }
  : { readonly metadata?: T };

type Description<
  TSchema extends OptionsSchema,
  TPath extends CommandPath,
  TAliases extends readonly CommandPath[]
> = {
  readonly path: TPath;
  readonly aliases?: TAliases;
  readonly options: TSchema;
  readonly allowExtraPositionals?: boolean;
};

/**
 * Input to define(). Only prepare can supply the payload used by the handler and resolveMetadata.
 */
export type CommandDefinition<
  TSchema extends OptionsSchema,
  TContext,
  TResult,
  TPath extends CommandPath = CommandPath,
  TMetadata = unknown,
  TPayload = void,
  TAliases extends readonly CommandPath[] = readonly CommandPath[],
  TRequired extends boolean = false
> = Description<TSchema, TPath, TAliases> & Metadata<TMetadata, TRequired> & {
  /** Checks application constraints before context creation. */
  prepare?: Preparation<TSchema, TPayload>;
  /** Refines the metadata using the prepared payload before resource acquisition. */
  resolveMetadata?: (
    payload: NoInfer<TPayload>,
    metadata: Metadata<TMetadata, TRequired>['metadata']
  ) => TMetadata | Promise<TMetadata>;
  /** Runs the command with the prepared payload and application context. */
  handle: (input: CommandInput<NoInfer<TSchema>, TContext, TPayload>) => TResult | Promise<TResult>;
} & RequirePreparation<NoInfer<TSchema>, NoInfer<TPayload>>;

// Object spread and mapped types drop the private field.
declare class CommandIdentity {
  private readonly defined: void;
}

declare const commandTypes: unique symbol;

/** Keeps the path list and each path read-only even when the input arrays are mutable. */
type SnapshotPaths<T extends readonly CommandPath[]> = {
  readonly [Index in keyof T]: Readonly<T[Index]>;
};

/** The choices list is the only nested option value that gets its own copy. */
type SnapshotOption<T> = T extends OptionDefinition ? {
  readonly [Key in keyof T]: Key extends 'choices' ? Readonly<T[Key]> : T[Key];
} : never;

type SnapshotSchema<T extends OptionsSchema> = {
  readonly [Name in keyof T]: SnapshotOption<T[Name]>;
};

/** An immutable descriptor that preserves inferred types and keeps command hooks private. */
export type DefinedCommand<
  TSchema extends OptionsSchema = OptionsSchema,
  TContext = unknown,
  TResult = unknown,
  TPath extends CommandPath = CommandPath,
  TMetadata = unknown,
  TPayload = unknown,
  TAliases extends readonly CommandPath[] = readonly CommandPath[],
  TRequired extends boolean = false
> = CommandIdentity & Description<
  SnapshotSchema<TSchema>,
  Readonly<TPath>,
  SnapshotPaths<TAliases>
> & Metadata<TMetadata, TRequired> & {
  readonly [commandTypes]: {
    context: TContext;
    result: TResult;
    payload: TPayload;
    aliases: SnapshotPaths<TAliases>;
  };
};

/** Application context required by the selected handler. */
export type CommandContext<C extends DefinedCommand> = C[typeof commandTypes]['context'];
/** The handler's result type after awaiting its return value. */
export type CommandResult<C extends DefinedCommand> = Awaited<C[typeof commandTypes]['result']>;
/** The payload that prepare supplies to the handler. */
export type CommandPayload<C extends DefinedCommand> = C[typeof commandTypes]['payload'];

/** Until the command name is narrowed, the context must satisfy every possible handler. */
export type SharedCommandContext<C extends DefinedCommand> =
  (C extends DefinedCommand ? (context: CommandContext<C>) => void : never) extends
    (context: infer TContext) => void ? TContext : never;

type CommandPathName<TPath extends readonly string[]> =
  number extends TPath['length']
    ? string
    : TPath extends readonly [infer THead extends string]
      ? THead
      : TPath extends readonly [
        infer THead extends string,
        ...infer TRest extends readonly string[]
      ]
        ? `${THead} ${CommandPathName<TRest>}`
        : never;

/** The canonical path words joined with spaces. */
export type CommandName<C extends DefinedCommand> = CommandPathName<C['path']>;
/** The canonical path and aliases accepted when invoking the command. */
export type CommandAcceptedPath<C extends DefinedCommand> =
  C['path'] | C[typeof commandTypes]['aliases'][number];

/** Shared types for the application. The withTypes() builder can require metadata. */
export type CommandTypeBindings = {
  context: unknown;
  result: unknown;
  metadata: unknown;
  metadataRequired?: boolean;
};

declare const boundTypes: unique symbol;

/** A private brand ties the descriptor to its builder's type bindings. */
export type BoundDefinition<T extends CommandTypeBindings> = DefinedCommand & {
  readonly [boundTypes]: (bindings: T) => T;
};

/** A named type lets applications export commands in their own declaration files. */
export type BoundCommandDefinition<
  T extends CommandTypeBindings,
  S extends OptionsSchema,
  R extends T['result'],
  P extends CommandPath,
  Payload,
  A extends readonly CommandPath[]
> = DefinedCommand<
  S,
  T['context'],
  R,
  P,
  T['metadata'],
  Payload,
  A,
  T['metadataRequired'] extends true ? true : false
> & Pick<BoundDefinition<T>, typeof boundTypes>;

/** Preserves the specific result variant inferred from the handler. */
export type BoundDefineCommand<T extends CommandTypeBindings> = <
  const S extends OptionsSchema,
  const P extends CommandPath,
  R extends T['result'],
  Payload = void,
  const A extends readonly CommandPath[] = readonly []
>(
  definition: CommandDefinition<
    S,
    T['context'],
    R,
    P,
    T['metadata'],
    Payload,
    A,
    T['metadataRequired'] extends true ? true : false
  >
) => BoundCommandDefinition<T, S, R, P, NoInfer<Payload>, A>;

type Hooks = {
  prepare?: (input: PreparedCommandInput<OptionsSchema>) => unknown;
  resolveMetadata?: (payload: unknown, metadata: unknown) => unknown;
  handle: (input: CommandInput<OptionsSchema, unknown, unknown>) => unknown;
};

const hooks = new WeakMap<DefinedCommand, Hooks>();

/** Looks up hooks by descriptor identity. Copies have no entry in the map. */
export function commandHooks(command: DefinedCommand): Hooks {
  const implementation = hooks.get(command);

  if (!implementation) {
    throw new TypeError('Expected a command created by define()');
  }

  return implementation;
}

/**
 * Validates a copy of the path. Array.from turns holes into explicit undefined values so that
 * validation catches missing segments.
 */
function copyPath(path: unknown): CommandPath {
  if (!Array.isArray(path)) {
    throw new TypeError('Expected an array of command words');
  }

  const words = Array.from<unknown>(path);

  if (
    words.length === 0
    || words.some((word) =>
      typeof word !== 'string' || !word || /\s/.test(word) || word.startsWith('-')
    )
  ) {
    throw new TypeError('Expected nonempty command words without whitespace or leading dashes');
  }

  return Object.freeze(words) as CommandPath;
}

/** Copies and freezes the schema, each option definition and each list of choices. */
function copySchema(options: OptionsSchema): OptionsSchema {
  return Object.freeze(Object.fromEntries(Object.entries(options).map(([name, option]) => {
    const choices = 'choices' in option && option.choices !== undefined
      ? { choices: Object.freeze([...option.choices]) }
      : {};

    return [name, Object.freeze({ ...option, ...choices })];
  }))) as OptionsSchema;
}

/**
 * Checks the handler and paths before creating a descriptor for registration. The application owns
 * the metadata, which the descriptor retains by reference.
 */
export function defineCommand<
  const S extends OptionsSchema,
  const P extends CommandPath,
  Context = undefined,
  Result = unknown,
  M = unknown,
  Payload = void,
  const A extends readonly CommandPath[] = readonly []
>(
  definition: CommandDefinition<S, Context, Result, P, M, Payload, A>
): DefinedCommand<S, NoInfer<Context>, Result, P, M, NoInfer<Payload>, A> {
  const { path, aliases, options, prepare, handle, resolveMetadata, ...description } = definition;

  if (typeof handle !== 'function') {
    throw new TypeError('Expected a command handler');
  }

  if (aliases !== undefined && !Array.isArray(aliases)) {
    throw new TypeError('Expected an array of command aliases');
  }

  const descriptor = Object.freeze({
    ...description,
    path: copyPath(path),
    ...(aliases === undefined ? {} : { aliases: Object.freeze(Array.from(aliases, copyPath)) }),
    options: copySchema(options)
  }) as unknown as DefinedCommand<S, Context, Result, P, M, Payload, A>;

  // Only the private map erases the specific hook types. The descriptor itself serves as the key.
  hooks.set(descriptor, { prepare, handle, resolveMetadata } as unknown as Hooks);

  return descriptor;
}
