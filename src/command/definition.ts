/**
 * Command declarations bind a schema, an optional preparation step and a handler.
 * Only the descriptor is public. Execution hooks stay private to this package.
 */

import type {
  InferOptions,
  InferProvidedOptions,
  OptionDefinition,
  OptionsSchema
} from '../options/schema';

export type CommandPath = readonly [string, ...string[]];

export type PreparedCommandInput<TSchema extends OptionsSchema> = {
  readonly options: Readonly<InferOptions<TSchema>>;
  readonly provided: Readonly<InferProvidedOptions<TSchema>>;
  readonly positionals: readonly string[];
};

// Keep context and payload independent so an explicitly typed handler can
// destructure either one without affecting inference of the other.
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

// Keep prepare visible for inference before testing whether it is required.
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

/** Input to define(). Only prepare can supply a payload to subsequent hooks. */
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
  prepare?: Preparation<TSchema, TPayload>;
  /** Select invocation metadata from the checked payload before acquiring resources. */
  resolveMetadata?: (
    payload: NoInfer<TPayload>,
    metadata: Metadata<TMetadata, TRequired>['metadata']
  ) => TMetadata | Promise<TMetadata>;
  handle: (input: CommandInput<NoInfer<TSchema>, TContext, TPayload>) => TResult | Promise<TResult>;
} & RequirePreparation<NoInfer<TSchema>, NoInfer<TPayload>>;

// Private class members are omitted by object spread and mapped copies.
declare class CommandIdentity {
  private readonly defined: void;
}

declare const commandTypes: unique symbol;

type SnapshotPaths<T extends readonly CommandPath[]> = {
  readonly [Index in keyof T]: Readonly<T[Index]>;
};

type SnapshotOption<T> = T extends OptionDefinition ? {
  readonly [Key in keyof T]: Key extends 'choices' ? Readonly<T[Key]> : T[Key];
} : never;

type SnapshotSchema<T extends OptionsSchema> = {
  readonly [Name in keyof T]: SnapshotOption<T[Name]>;
};

/** An immutable descriptor returned by define(). Carries inferred types without exposing hooks. */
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

export type CommandContext<C extends DefinedCommand> = C[typeof commandTypes]['context'];
export type CommandResult<C extends DefinedCommand> = Awaited<C[typeof commandTypes]['result']>;
export type CommandPayload<C extends DefinedCommand> = C[typeof commandTypes]['payload'];

/** Without narrowing the route, a context must work for every possible handler. */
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

export type CommandName<C extends DefinedCommand> = CommandPathName<C['path']>;
export type CommandAcceptedPath<C extends DefinedCommand> =
  C['path'] | C[typeof commandTypes]['aliases'][number];

export type CommandTypeBindings = {
  context: unknown;
  result: unknown;
  metadata: unknown;
  metadataRequired?: boolean;
};

declare const boundTypes: unique symbol;

export type BoundDefinition<T extends CommandTypeBindings> = DefinedCommand & {
  readonly [boundTypes]: (bindings: T) => T;
};

/** Named return type for definitions re-exported in consumer declaration files. */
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

export function commandHooks(command: DefinedCommand): Hooks {
  const implementation = hooks.get(command);

  if (!implementation) {
    throw new TypeError('Expected a command created by define()');
  }

  return implementation;
}

function copyPath(path: CommandPath): CommandPath {
  const words = [...path] as const;

  if (
    !Array.isArray(path)
    || words.length === 0
    || words.some((word) =>
      typeof word !== 'string' || !word || /\s/.test(word) || word.startsWith('-')
    )
  ) {
    throw new TypeError('Expected nonempty command words without whitespace or leading dashes');
  }

  return Object.freeze(words);
}

function copySchema(options: OptionsSchema): OptionsSchema {
  return Object.freeze(Object.fromEntries(Object.entries(options).map(([name, option]) => {
    const choices = 'choices' in option && option.choices !== undefined
      ? { choices: Object.freeze([...option.choices]) }
      : {};

    return [name, Object.freeze({ ...option, ...choices })];
  }))) as OptionsSchema;
}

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

  const descriptor = Object.freeze({
    ...description,
    path: copyPath(path),
    ...(aliases === undefined ? {} : { aliases: Object.freeze(Array.from(aliases, copyPath)) }),
    options: copySchema(options)
  }) as unknown as DefinedCommand<S, Context, Result, P, M, Payload, A>;

  // Erase schema-specific callback types only inside the private hook table.
  hooks.set(descriptor, { prepare, handle, resolveMetadata } as unknown as Hooks);
  return descriptor;
}
