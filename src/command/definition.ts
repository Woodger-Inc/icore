/**
 * Command definitions bind a path and an option schema to application hooks.
 *
 * Each descriptor holds an immutable snapshot of the definition. The hooks stay private to the
 * package. The registry selects the command and controls the order of hook calls.
 */

import type { ParseArgvOptions } from '../argv/parser';
import type {
  InferOptions,
  InferProvidedOptions,
  OptionDefinition,
  OptionsSchema
} from '../options/schema';
import type { Execution } from './lifecycle';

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

type Metadata<T, TRequired extends boolean> = TRequired extends true
  ? { readonly metadata: T }
  : { readonly metadata?: T };

type Description<
  TSchema extends OptionsSchema,
  TPath extends CommandPath,
  TAliases extends readonly CommandPath[]
> = ParseArgvOptions & {
  readonly path: TPath;
  readonly aliases?: TAliases;
  readonly options: TSchema;
  readonly allowExtraPositionals?: boolean;
};

/** A single argument defines a command or service that needs no preparation. */
export type CommandDefinition<
  S extends OptionsSchema,
  Context,
  Result,
  P extends CommandPath = CommandPath,
  M = unknown,
  A extends readonly CommandPath[] = readonly CommandPath[],
  Required extends boolean = false
> = Description<S, P, A> & Metadata<M, Required>
  & Execution<CommandInput<NoInfer<S>, Context>, Result>
  & { prepare?: never; resolveMetadata?: never };

/** The first argument determines the payload before either consumer is checked. */
export type CommandSpec<
  S extends OptionsSchema,
  Payload,
  P extends CommandPath = CommandPath,
  M = unknown,
  A extends readonly CommandPath[] = readonly CommandPath[],
  Required extends boolean = false
> = Description<S, P, A> & Metadata<M, Required> & {
  prepare: (input: PreparedCommandInput<S>) => Payload | Promise<Payload>;
  resolveMetadata?: never;
  handle?: never;
  serve?: never;
};

const specFields = [
  'path', 'aliases', 'options', 'allowExtraPositionals', 'allowGroupedFlags', 'metadata', 'prepare'
] as const;

/** The second argument refines invocation metadata and runs exactly one handler. */
export type CommandBehavior<
  S extends OptionsSchema,
  Context,
  Result,
  Payload,
  M = unknown,
  Required extends boolean = false
> = Execution<CommandInput<S, Context, Payload>, Result> & {
  [Key in typeof specFields[number]]?: never;
} & {
  resolveMetadata?: (
    payload: NoInfer<Payload>,
    metadata: Metadata<M, Required>['metadata']
  ) => M | Promise<M>;
};

// Object spread and mapped types drop the private marker.
declare class CommandIdentity {
  private defined(): void;
}

declare const commandTypes: unique symbol;

/** Keeps the path list and each path read-only even when the input arrays are mutable. */
type SnapshotPaths<T extends readonly CommandPath[]> = {
  readonly [Index in keyof T]: Readonly<T[Index]>;
};

/** Lists of choices and repeatable defaults belong to the descriptor. */
type SnapshotOption<T> = T extends OptionDefinition ? {
  readonly [Key in keyof T]: Key extends 'choices' | 'default' ? Readonly<T[Key]> : T[Key];
} : never;

type SnapshotSchema<T extends OptionsSchema> = {
  readonly [Name in keyof T]: SnapshotOption<T[Name]>;
};

/**
 * An immutable descriptor that preserves inferred types and keeps command hooks private.
 * Once the context type is erased, no input is known to satisfy the handler.
 */
export type DefinedCommand<
  TSchema extends OptionsSchema = OptionsSchema,
  TContext = never,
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
    // The handler consumes context. Widening the descriptor must not relax its requirements.
    context: (value: TContext) => void;
    result: TResult;
    payload: TPayload;
    aliases: SnapshotPaths<TAliases>;
  };
};

/** Application context required by the selected handler. */
export type CommandContext<C extends DefinedCommand> =
  Parameters<C[typeof commandTypes]['context']>[0];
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
export type BoundDefinition<T extends CommandTypeBindings> =
  DefinedCommand<OptionsSchema, T['context']> & {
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
  RequiresMetadata<T>
> & Pick<BoundDefinition<T>, typeof boundTypes>;

type RequiresMetadata<T extends CommandTypeBindings> =
  T['metadataRequired'] extends true ? true : false;

/**
 * Infer the specific result from handle. A service defaults to undefined and needs a binding
 * that permits completion without output.
 */
export type BoundDefineCommand<T extends CommandTypeBindings> = {
  <
    const S extends OptionsSchema,
    const P extends CommandPath,
    R extends T['result'] = T['result'] & undefined,
    const A extends readonly CommandPath[] = readonly []
  >(
    definition: CommandDefinition<S, T['context'], R, P, T['metadata'], A, RequiresMetadata<T>>
  ): BoundCommandDefinition<T, S, R, P, void, A>;
  <
    const S extends OptionsSchema,
    const P extends CommandPath,
    Payload,
    R extends T['result'] = T['result'] & undefined,
    const A extends readonly CommandPath[] = readonly []
  >(
    spec: CommandSpec<S, Payload, P, T['metadata'], A, RequiresMetadata<T>>,
    behavior: CommandBehavior<
      NoInfer<S>, T['context'], R, Payload, T['metadata'], RequiresMetadata<T>
    >
  ): BoundCommandDefinition<T, S, R, P, NoInfer<Payload>, A>;
};

type HookInput = CommandInput<OptionsSchema, unknown, unknown>;

type Hooks = {
  prepare?: (input: PreparedCommandInput<OptionsSchema>) => unknown;
  resolveMetadata?: (payload: unknown, metadata: unknown) => unknown;
} & Execution<HookInput, unknown>;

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

/** Copies and freezes each declaration and its lists without freezing caller-owned arrays. */
function copySchema(options: OptionsSchema): OptionsSchema {
  return Object.freeze(Object.fromEntries(Object.entries(options).map(([name, option]) => {
    const choices = 'choices' in option && option.choices !== undefined
      ? { choices: Object.freeze([...option.choices]) }
      : {};

    const defaults = Array.isArray(option.default)
      ? { default: Object.freeze(Array.from<unknown>(option.default)) }
      : {};

    return [name, Object.freeze({ ...option, ...choices, ...defaults })];
  }))) as OptionsSchema;
}

/** Defines a command or service that uses parsed input directly. */
export function defineCommand<
  const S extends OptionsSchema,
  const P extends CommandPath,
  Context = undefined,
  Result = undefined,
  M = unknown,
  const A extends readonly CommandPath[] = readonly []
>(
  definition: CommandDefinition<S, Context, Result, P, M, A>
): DefinedCommand<S, NoInfer<Context>, Result, P, M, void, A>;
/** Infers the payload from the first argument independently of the order of the consumers. */
export function defineCommand<
  const S extends OptionsSchema,
  const P extends CommandPath,
  Payload,
  Context = undefined,
  Result = undefined,
  M = unknown,
  const A extends readonly CommandPath[] = readonly []
>(
  spec: CommandSpec<S, Payload, P, M, A>,
  behavior: CommandBehavior<NoInfer<S>, Context, Result, Payload, NoInfer<M>>
): DefinedCommand<S, NoInfer<Context>, Result, P, M, NoInfer<Payload>, A>;
/** Both the standalone API and the bound builder share definition checks. */
export function defineCommand(...args: Parameters<typeof createDescriptor>): unknown {
  return createDescriptor(...args);
}

type HookFields = Partial<Record<'prepare' | 'handle' | 'serve' | 'resolveMetadata', unknown>>;
type DefinitionInput = Description<OptionsSchema, CommandPath, readonly CommandPath[]> & HookFields;

/** Validates the hook layout before taking the descriptor snapshot. */
export function createDescriptor(
  ...args: [definition: DefinitionInput, behavior?: HookFields]
): DefinedCommand {
  const [definition, behavior] = args;
  const { path, aliases, options, prepare, handle, serve, resolveMetadata, ...description } =
    definition;

  if (args.length === 1) {
    if ('prepare' in definition || 'resolveMetadata' in definition) {
      throw new TypeError('Expected define(spec, behavior) for a prepared command');
    }
  }
  else if (
    args.length !== 2 || typeof prepare !== 'function'
    || !behavior || typeof behavior !== 'object'
    || 'handle' in definition || 'serve' in definition || 'resolveMetadata' in definition
    || specFields.some((key) => key in behavior)
  ) {
    throw new TypeError('Expected prepare in the spec and command hooks in the behavior');
  }

  const implementation = readHooks(prepare, behavior ?? { handle, serve, resolveMetadata });

  if (aliases !== undefined && !Array.isArray(aliases)) {
    throw new TypeError('Expected an array of command aliases');
  }

  const descriptor = Object.freeze({
    ...description,
    path: copyPath(path),
    ...(aliases === undefined ? {} : { aliases: Object.freeze(Array.from(aliases, copyPath)) }),
    options: copySchema(options)
  }) as unknown as DefinedCommand;

  hooks.set(descriptor, implementation);

  return descriptor;
}

/** Captures hook references once. Only the private map erases their specific types. */
function readHooks(prepare: unknown, { handle, serve, resolveMetadata }: HookFields): Hooks {
  if (resolveMetadata !== undefined && typeof resolveMetadata !== 'function') {
    throw new TypeError('Expected a metadata resolver');
  }

  if (typeof handle === 'function' && serve === undefined) {
    return { prepare, resolveMetadata, handle } as Hooks;
  }

  if (typeof serve === 'function' && handle === undefined) {
    return { prepare, resolveMetadata, serve } as Hooks;
  }

  throw new TypeError('Expected a command handler with exactly one of handle or serve');
}
