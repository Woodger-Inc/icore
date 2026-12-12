/**
 * The registry selects the longest matching path before parsing options. If validation fails, the
 * error stays with that command and the search stops.
 *
 * This module validates input, binds each prepared invocation to its registry and passes it to the
 * handler. The lifecycle module coordinates resource cleanup and output delivery.
 */

import { isShortcutToken, parseArgv, validateAliases } from '../argv/parser';
import { IcoreError } from '../errors/icore-error';
import { parseOptionsDetailed } from '../options/parser';
import type { OptionsSchema, RawOptionValue } from '../options/schema';
import {
  commandHooks,
  createDescriptor,
  defineCommand,
  type BoundDefinition,
  type BoundDefineCommand,
  type CommandAcceptedPath,
  type CommandName,
  type CommandPath,
  type CommandPayload,
  type CommandResult,
  type CommandTypeBindings,
  type DefinedCommand,
  type PreparedCommandInput,
  type SharedCommandContext
} from './definition';
import { runWithResources, type ExecutionHost, type Outcome } from './lifecycle';

export {
  defineCommand,
  type CommandAcceptedPath,
  type CommandContext,
  type CommandBehavior,
  type CommandDefinition,
  type CommandSpec,
  type CommandInput,
  type CommandName,
  type CommandPath,
  type CommandPayload,
  type CommandResult,
  type CommandTypeBindings,
  type DefinedCommand,
  type PreparedCommandInput,
  type SharedCommandContext
} from './definition';

declare const registryBrand: unique symbol;
declare class PreparationIdentity {
  private readonly prepared: void;
}

/** Registered commands and their canonical names in registration order. */
export type CommandRegistry<T extends readonly DefinedCommand[]> = {
  readonly [registryBrand]: true;
  readonly commands: Readonly<T>;
  readonly commandNames: readonly CommandName<T[number]>[];
};

/** The selected command, the path used to invoke it and the remaining positional arguments. */
export type ResolvedCommand<C extends DefinedCommand> = {
  readonly name: CommandName<C>;
  readonly path: C['path'];
  readonly matchedPath: CommandAcceptedPath<C>;
  readonly command: C;
  readonly positionals: readonly string[];
};

/** A validated invocation. Only the registry that prepared it can run it. */
export type PreparedRoute<C extends DefinedCommand> =
  PreparationIdentity & ResolvedCommand<C> & PreparedCommandInput<C['options']> & {
    readonly payload: CommandPayload<C>;
    readonly metadata: C['metadata'];
  };

/** Preserves the link between each command path and its schema, payload and context. */
export type PreparedCommand<C extends DefinedCommand> =
  C extends DefinedCommand ? PreparedRoute<C> : never;

/**
 * Operations bound to one registry. Callers that run commands directly manage context and output.
 */
export type Commands<T extends readonly DefinedCommand[]> = {
  readonly definitions: Readonly<T>;
  readonly names: readonly CommandName<T[number]>[];
  readonly registry: CommandRegistry<T>;
  /** Finds a command in previously parsed positional arguments. */
  readonly resolve: (positionals: readonly string[]) => ResolvedCommand<T[number]>;
  /** Selects a path and parses options using its schema without calling prepare. */
  readonly resolveFromArgs: (args: readonly string[]) => ResolvedCommand<T[number]>;
  /** Validates arguments and prepares the payload before context creation. */
  readonly prepare: (args: readonly string[]) => Promise<PreparedCommand<T[number]>>;
  /** Accepts only the original invocation prepared by this registry. */
  readonly run: <P extends PreparedCommand<T[number]>>(
    prepared: P,
    context: NoInfer<SharedCommandContext<P['command']>>
  ) => Promise<CommandResult<P['command']>>;
  /** Requires a shared context because the handler is still unknown. */
  readonly runFromArgs: (
    args: readonly string[],
    context: SharedCommandContext<T[number]>
  ) => Promise<CommandResult<T[number]>>;
};

/** Defines, registers and runs commands with independent types. */
export type Command = {
  define: typeof defineCommand;
  registry: typeof createCommands;
  run: typeof runCommand;
};

/** A builder that shares application types across commands and accepts only its own descriptors. */
export type BoundCommand<T extends CommandTypeBindings> = {
  define: BoundDefineCommand<T>;
  /** Checks that the builder created every command before creating the registry. */
  registry<const D extends readonly BoundDefinition<T>[]>(definitions: D): Commands<D>;
  /** Checks command ownership even when running without explicit registration. */
  run<C extends BoundDefinition<T>>(
    command: C,
    args: readonly string[],
    context: T['context']
  ): Promise<CommandResult<C>>;
};

type CommandRoute<C extends DefinedCommand> = {
  command: C;
  matchedPath: CommandAcceptedPath<C>;
};

const commandRoutesByRegistry = new WeakMap<object, readonly CommandRoute<DefinedCommand>[]>();
const preparedOwners = new WeakMap<object, object>();
const requiresMetadata = new WeakSet<DefinedCommand>();

/**
 * Checks descriptors, short aliases and path uniqueness. Later changes to the input list leave the
 * set of registered commands unchanged.
 */
export function defineCommandRegistry<const T extends readonly DefinedCommand[]>(
  commands: T
): CommandRegistry<T> {
  for (const command of commands) {
    commandHooks(command);
    validateAliases(command.options);
  }

  const registry = Object.freeze({
    commands: Object.freeze([...commands]),
    commandNames: Object.freeze(commands.map((command) => commandPathToName(command.path)))
  }) as unknown as CommandRegistry<T>;

  commandRoutesByRegistry.set(registry, createCommandRoutes(registry.commands));

  return registry;
}

/** Creates an immutable set of operations bound to one registry. */
export function createCommands<const T extends readonly DefinedCommand[]>(
  definitions: T
): Commands<T> {
  const registry = defineCommandRegistry(definitions);
  const commands: Commands<T> = {
    definitions: registry.commands,
    names: registry.commandNames,
    registry,
    /** Uses the supplied positional arguments without parsing them again. */
    resolve(positionals) {
      return resolveCommand(registry, positionals);
    },
    /** Preserves the path used to invoke the command, including aliases. */
    resolveFromArgs(args) {
      return resolveCommandFromArgs(registry, args);
    },
    /** Prepares an invocation without using services from the context. */
    prepare(args) {
      return prepareCommandFromArgs(registry, args);
    },
    /** Checks registry ownership before passing the context to the handler. */
    run(prepared, context) {
      return runPreparedCommand(registry, prepared, context);
    },
    /** Prepares and runs a command with the shared application context. */
    runFromArgs(args, context) {
      return runCommandFromRegistry(registry, args, context);
    }
  };

  return Object.freeze(commands);
}

/** Provides operations to define, register and run individual commands directly. */
export function createCommand(): Command {
  return { define: defineCommand, registry: createCommands, run: runCommand };
}

/** Requires metadata both at definition time and after preparation. */
function createCommandWithTypes<T extends CommandTypeBindings>(
  options: { metadataRequired: true }
): BoundCommand<T & { metadataRequired: true }>;
/** Allows commands to omit metadata when the application types make it optional. */
function createCommandWithTypes<T extends CommandTypeBindings & { metadataRequired?: false }>():
  BoundCommand<T>;
/** Binds commands to a specific builder instance even when two builders share the same types. */
function createCommandWithTypes(
  options?: { metadataRequired: true }
): BoundCommand<CommandTypeBindings> {
  const members = new WeakSet<DefinedCommand>();
  const metadataRequired = options?.metadataRequired === true;

  /** Rejects descriptors from other builders even when their types match. */
  function check(command: DefinedCommand): void {
    if (!members.has(command)) {
      throw new TypeError('Expected a command from this builder');
    }
  }

  return {
    /** Records the descriptor only after checking for required metadata. */
    define: ((...args: Parameters<typeof createDescriptor>) => {
      const command = createDescriptor(...args);

      if (metadataRequired) {
        if (command.metadata === undefined) {
          throw new TypeError('Expected command metadata');
        }

        requiresMetadata.add(command);
      }

      members.add(command);

      return command as BoundDefinition<CommandTypeBindings>;
    }) as BoundDefineCommand<CommandTypeBindings>,
    /** Checks every descriptor before registration to prevent mixing builders. */
    registry(definitions) {
      definitions.forEach(check);

      return createCommands(definitions);
    },
    /** Checks that this builder created the command before running it directly. */
    run(command, args, context) {
      check(command);

      return runCommand(command, args, context as SharedCommandContext<typeof command>);
    }
  };
}

createCommand.withTypes = createCommandWithTypes;

/** Checks the canonical command name. The list of names excludes aliases. */
export function isCommandName<
  const TCommands extends readonly DefinedCommand[]
>(
  registry: CommandRegistry<TCommands>,
  value: unknown
): value is CommandName<TCommands[number]> {
  return typeof value === 'string'
    && registry.commandNames.includes(value as CommandName<TCommands[number]>);
}

/** Narrows a prepared command by canonical name even when invoked through an alias. */
export function isPreparedCommandName<
  TPrepared extends PreparedCommand<DefinedCommand>,
  TName extends TPrepared['name']
>(
  prepared: TPrepared,
  name: TName
): prepared is Extract<TPrepared, { name: TName }> {
  return prepared.name === name;
}

/** Finds the longest matching path in positional arguments already separated from options. */
export function resolveCommand<
  const TCommands extends readonly DefinedCommand[]
>(
  registry: CommandRegistry<TCommands>,
  positionals: readonly string[]
): ResolvedCommand<TCommands[number]> {
  for (const route of commandRoutes(registry)) {
    const resolved = resolveCommandRoute(route, positionals);

    if (resolved !== undefined) {
      return resolved;
    }
  }

  throw createUnknownCommandError(positionals);
}

/** The shared parse result for a command and its help and version flags. */
export type Invocation<C extends DefinedCommand> = {
  readonly resolved: ResolvedCommand<C> | undefined;
  readonly positionals: readonly string[];
  readonly options: Record<string, RawOptionValue>;
};

/**
 * Selects a path before parsing options against its schema. A shortcut at the root or a known group
 * can run without selecting a command.
 */
export function parseInvocation<T extends readonly DefinedCommand[]>(
  registry: CommandRegistry<T>,
  args: readonly string[],
  shortcuts: OptionsSchema = {}
): Invocation<T[number]> {
  const routes = commandRoutes(registry);
  const route = findMatchingRawCommandRoute(routes, args);

  if (!route) {
    const positionals = commandPositionalsBeforeOptions(args);
    const firstOption = args[positionals.length];

    if (firstOption !== undefined && isShortcutToken(firstOption, shortcuts)) {
      const group = routes.some((route) => commandPathMatchesArgs(positionals, route.matchedPath));

      if (positionals.length > 0 && !group) {
        throw createUnknownCommandError(positionals);
      }

      const argv = parseArgv(args, shortcuts);

      if (argv.positionals.length !== positionals.length) {
        throw createUnexpectedArgumentError(firstOption);
      }

      return { resolved: undefined, ...argv };
    }

    const interrupted = findOptionBeforeMatchingCommandPath(routes, args);
    const unexpected = positionals.length === 0 ? firstOption : interrupted;

    if (unexpected !== undefined) {
      throw createUnexpectedArgumentError(unexpected);
    }

    throw createUnknownCommandError(positionals);
  }

  const argv = parseArgv(args, { ...route.command.options, ...shortcuts });
  const resolved = resolveCommandRoute(route, argv.positionals);

  if (!resolved) {
    throw createUnknownCommandError(argv.positionals);
  }

  return { resolved, ...argv };
}

/** Selects a command from raw arguments without validating option values or calling hooks. */
export function resolveCommandFromArgs<T extends readonly DefinedCommand[]>(
  registry: CommandRegistry<T>,
  args: readonly string[]
): ResolvedCommand<T[number]> {
  const { resolved, positionals } = parseInvocation(registry, args);

  if (!resolved) {
    throw createUnknownCommandError(positionals);
  }

  return resolved;
}

/**
 * Validates arguments and prepares the command without running the handler or creating a context.
 */
export async function prepareCommandFromArgs<T extends readonly DefinedCommand[]>(
  registry: CommandRegistry<T>,
  args: readonly string[]
): Promise<PreparedCommand<T[number]>> {
  return prepareInvocation(registry, parseInvocation(registry, args));
}

/**
 * Rejects copies and invocations from other registries before resource acquisition or execution.
 */
export function assertPreparedCommand<T extends readonly DefinedCommand[]>(
  registry: CommandRegistry<T>,
  prepared: PreparedCommand<DefinedCommand>
): void {
  if (!commandRoutesByRegistry.has(registry) || preparedOwners.get(prepared) !== registry) {
    throw new TypeError('Expected a command prepared by this registry');
  }
}

/** Checks ownership before any host can acquire resources or execute either handler. */
export function executePreparedCommand<T extends readonly DefinedCommand[]>(
  registry: CommandRegistry<T>,
  prepared: PreparedCommand<T[number]>,
  host: ExecutionHost
): Promise<Outcome> {
  assertPreparedCommand(registry, prepared);

  return runWithResources(host, commandHooks(prepared.command), (context) => ({
    options: prepared.options,
    provided: prepared.provided,
    positionals: prepared.positionals,
    context,
    payload: prepared.payload
  }));
}

/**
 * Runs the prepared command in its original registry without repeating validation or preparation.
 */
export async function runPreparedCommand<
  T extends readonly DefinedCommand[],
  P extends PreparedCommand<T[number]>
>(
  registry: CommandRegistry<T>,
  prepared: P,
  context: NoInfer<SharedCommandContext<P['command']>>
): Promise<CommandResult<P['command']>> {
  const outcome = await executePreparedCommand(registry, prepared, { context });

  if (!outcome.ok) {
    throw outcome.error;
  }

  return outcome.result as CommandResult<P['command']>;
}

/** Prepares and runs a command with the context shared by all commands in the registry. */
export async function runCommandFromRegistry<T extends readonly DefinedCommand[]>(
  registry: CommandRegistry<T>,
  args: readonly string[],
  context: NoInfer<SharedCommandContext<T[number]>>
): Promise<CommandResult<T[number]>> {
  const prepared = await prepareCommandFromArgs(registry, args);

  return runPreparedCommand(registry, prepared, context);
}

/** Runs one defined command. A path mismatch reports the expected path. */
export async function runCommand<C extends DefinedCommand>(
  command: C,
  args: readonly string[],
  context: NoInfer<SharedCommandContext<C>>
): Promise<CommandResult<C>> {
  const registry = defineCommandRegistry([command] as const);
  let invocation: Invocation<C>;

  try {
    invocation = parseInvocation(registry, args);
  }
  catch (error) {
    if (IcoreError.is(error, 'UNKNOWN_COMMAND')) {
      throw createCommandPathMismatchError(command.path, error.details.positionals);
    }

    throw error;
  }

  const prepared = await prepareInvocation(registry, invocation);

  return runPreparedCommand(registry, prepared, context);
}

/**
 * Validates arguments, calls prepare and resolves metadata. The registry takes ownership of the
 * invocation only after preparation succeeds.
 */
export async function prepareInvocation<T extends readonly DefinedCommand[]>(
  registry: CommandRegistry<T>,
  invocation: Invocation<T[number]>
): Promise<PreparedCommand<T[number]>> {
  const { resolved, options: rawOptions } = invocation;

  if (!resolved) {
    throw createUnknownCommandError(invocation.positionals);
  }

  const { command } = resolved;

  if (resolved.positionals.length > 0 && command.allowExtraPositionals !== true) {
    const positional = resolved.positionals[0] ?? '';
    const matchedCommand = commandPathToName(resolved.matchedPath);
    const aliasDetails = resolved.matchedPath === command.path
      ? {}
      : {
        matchedPath: [...resolved.matchedPath]
      };

    throw new IcoreError(
      'UNEXPECTED_POSITIONAL',
      `Unexpected positional argument for '${matchedCommand}': ${positional}`,
      {
        command: commandPathToName(command.path),
        positional,
        positionals: [...resolved.positionals],
        ...aliasDetails
      }
    );
  }

  const parsed = parseOptionsDetailed(command.options, rawOptions);
  const input = Object.freeze({
    options: Object.freeze(parsed.options),
    provided: Object.freeze(parsed.provided),
    positionals: Object.freeze(resolved.positionals)
  });

  const { prepare, resolveMetadata } = commandHooks(command);
  const payload = await prepare?.(input);
  const metadata = resolveMetadata === undefined
    ? command.metadata
    : await resolveMetadata(payload, command.metadata);

  if (metadata === undefined && requiresMetadata.has(command)) {
    throw new TypeError('Expected resolved command metadata');
  }

  const prepared = Object.freeze({
    ...resolved,
    ...input,
    payload,
    metadata
  }) as PreparedCommand<T[number]>;

  preparedOwners.set(prepared, registry);

  return prepared;
}

/** Joins the path segments to form the public command name. */
function commandPathToName(path: readonly string[]): string {
  return path.join(' ');
}

/** Lists canonical paths and aliases together, longest first. */
function createCommandRoutes<TCommand extends DefinedCommand>(
  commands: readonly TCommand[]
): CommandRoute<TCommand>[] {
  const routes: CommandRoute<TCommand>[] = [];
  const commandNames = new Set<string>();

  for (const command of commands) {
    appendCommandRoute(routes, commandNames, command, command.path);

    for (const alias of command.aliases ?? []) {
      appendCommandRoute(routes, commandNames, command, alias);
    }
  }

  return routes.sort(
    (left, right) => right.matchedPath.length - left.matchedPath.length
  );
}

/** Checks for name collisions across canonical paths and aliases before adding a route. */
function appendCommandRoute<TCommand extends DefinedCommand>(
  routes: CommandRoute<TCommand>[],
  commandNames: Set<string>,
  command: TCommand,
  matchedPath: CommandPath
): void {
  const name = commandPathToName(matchedPath);

  if (commandNames.has(name)) {
    throw createDuplicateCommandError(name);
  }

  commandNames.add(name);
  routes.push({
    command,
    matchedPath: matchedPath as CommandAcceptedPath<TCommand>
  });
}

/** Looks up routes by the identity of the original registry object. */
function commandRoutes<
  const TCommands extends readonly DefinedCommand[]
>(
  registry: CommandRegistry<TCommands>,
): readonly CommandRoute<TCommands[number]>[] {
  const cached = commandRoutesByRegistry.get(registry);

  if (cached === undefined) {
    throw new TypeError('Expected a command registry created by icore');
  }

  return cached as readonly CommandRoute<TCommands[number]>[];
}

/** Finds the flag that interrupted an otherwise matching path so the error can name it. */
function findOptionBeforeMatchingCommandPath<
  TCommand extends DefinedCommand
>(
  routes: readonly CommandRoute<TCommand>[],
  args: readonly string[]
): string | undefined {
  for (const route of routes) {
    for (let index = 0; index < route.matchedPath.length; index += 1) {
      const arg = args[index];

      if (arg === route.matchedPath[index]) {
        continue;
      }

      if (arg !== undefined && isOptionBeforeCommand(arg)) {
        return arg;
      }

      break;
    }
  }

  return undefined;
}

/** Selects the first matching prefix from routes sorted by descending path length. */
function findMatchingRawCommandRoute<TCommand extends DefinedCommand>(
  routes: readonly CommandRoute<TCommand>[],
  args: readonly string[]
): CommandRoute<TCommand> | undefined {
  for (const route of routes) {
    if (commandPathMatchesArgs(route.matchedPath, args)) {
      return route;
    }
  }

  return undefined;
}

/** Separates the matched path from the remaining arguments and preserves the canonical name. */
function resolveCommandRoute<TCommand extends DefinedCommand>(
  route: CommandRoute<TCommand>,
  positionals: readonly string[]
): ResolvedCommand<TCommand> | undefined {
  const extraPositionals = resolveMatchingCommandPositionals(
    route.matchedPath,
    positionals
  );

  if (extraPositionals === undefined) {
    return undefined;
  }

  return {
    name: commandPathToName(route.command.path) as CommandName<TCommand>,
    path: route.command.path,
    matchedPath: route.matchedPath,
    command: route.command,
    positionals: extraPositionals
  };
}

/** Returns the remaining arguments only if the entire path matches. */
function resolveMatchingCommandPositionals(
  path: readonly string[],
  positionals: readonly string[]
): string[] | undefined {
  for (let index = 0; index < path.length; index += 1) {
    if (positionals[index] !== path[index]) {
      return undefined;
    }
  }

  return positionals.slice(path.length);
}

/** Marks the missing command explicitly in diagnostics for empty input. */
function formatCommandPositionals(positionals: readonly string[]): string {
  return positionals.length === 0 ? '<empty>' : positionals.join(' ');
}

/**
 * Compares the argument prefix with the path without parsing or copying the remaining arguments.
 */
function commandPathMatchesArgs(path: readonly string[], args: readonly string[]): boolean {
  for (let index = 0; index < path.length; index += 1) {
    if (args[index] !== path[index]) {
      return false;
    }
  }

  return true;
}

/** Collects the words before the first flag to identify a possible command group. */
function commandPositionalsBeforeOptions(args: readonly string[]): string[] {
  const positionals: string[] = [];

  for (const arg of args) {
    if (isOptionBeforeCommand(arg)) {
      break;
    }

    positionals.push(arg);
  }

  return positionals;
}

/** A lone dash counts as a positional argument. */
function isOptionBeforeCommand(arg: string): boolean {
  return arg !== '-' && arg.startsWith('-');
}

/** Records the expected path and the arguments supplied to a direct invocation. */
function createCommandPathMismatchError(
  path: CommandPath,
  positionals: readonly string[]
): IcoreError<'UNKNOWN_COMMAND'> {
  const command = commandPathToName(path);

  return new IcoreError(
    'UNKNOWN_COMMAND',
    `Expected command '${command}'`,
    {
      reason: 'path-mismatch',
      command,
      path: [...path],
      positionals: [...positionals]
    }
  );
}

/** Preserves the input words for the unknown command error. */
function createUnknownCommandError(positionals: readonly string[]): IcoreError<'UNKNOWN_COMMAND'> {
  const command = formatCommandPositionals(positionals);

  return new IcoreError(
    'UNKNOWN_COMMAND',
    `Unknown command: ${command}`,
    {
      reason: 'unresolved',
      command,
      positionals: [...positionals]
    }
  );
}

/** Identifies the flag that appeared before the end of the command path. */
function createUnexpectedArgumentError(argument: string): IcoreError<'UNEXPECTED_ARGUMENT'> {
  return new IcoreError(
    'UNEXPECTED_ARGUMENT',
    `Unexpected argument '${argument}'`,
    {
      reason: 'option-before-command',
      argument
    }
  );
}

/** Reports a path collision during registration. */
function createDuplicateCommandError(command: string): IcoreError<'DUPLICATE_COMMAND'> {
  return new IcoreError(
    'DUPLICATE_COMMAND',
    `Unexpected duplicate command '${command}'`,
    {
      command
    }
  );
}
