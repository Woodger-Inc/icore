/**
 * Select the longest command path before tokenizing options. A selected route
 * owns its input, including failures. Only the issuing registry may execute it.
 * Domain behavior, resource management and presentation belong to other layers.
 */

import { isShortcutToken, parseArgv, validateAliases } from '../argv/parser';
import { IcoreError } from '../errors/icore-error';
import { parseOptionsDetailed } from '../options/parser';
import type { OptionsSchema, RawOptionValue } from '../options/schema';
import {
  commandHooks,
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

export {
  defineCommand,
  type CommandAcceptedPath,
  type CommandContext,
  type CommandDefinition,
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

export type CommandRegistry<T extends readonly DefinedCommand[]> = {
  readonly [registryBrand]: true;
  readonly commands: Readonly<T>;
  readonly commandNames: readonly CommandName<T[number]>[];
};

export type ResolvedCommand<C extends DefinedCommand> = {
  readonly name: CommandName<C>;
  readonly path: C['path'];
  readonly matchedPath: CommandAcceptedPath<C>;
  readonly command: C;
  readonly positionals: readonly string[];
};

/** One specific validated route. The brand is private to the issuing registry. */
export type PreparedRoute<C extends DefinedCommand> =
  PreparationIdentity & ResolvedCommand<C> & PreparedCommandInput<C['options']> & {
    readonly payload: CommandPayload<C>;
    readonly metadata: C['metadata'];
  };

/** Distribute over a registry union to preserve path, options and payload correlation. */
export type PreparedCommand<C extends DefinedCommand> =
  C extends DefinedCommand ? PreparedRoute<C> : never;

export type Commands<T extends readonly DefinedCommand[]> = {
  readonly definitions: Readonly<T>;
  readonly names: readonly CommandName<T[number]>[];
  readonly registry: CommandRegistry<T>;
  readonly resolve: (positionals: readonly string[]) => ResolvedCommand<T[number]>;
  readonly resolveFromArgs: (args: readonly string[]) => ResolvedCommand<T[number]>;
  readonly prepare: (args: readonly string[]) => Promise<PreparedCommand<T[number]>>;
  readonly run: <P extends PreparedCommand<T[number]>>(
    prepared: P,
    context: NoInfer<SharedCommandContext<P['command']>>
  ) => Promise<CommandResult<P['command']>>;
  readonly runFromArgs: (
    args: readonly string[],
    context: SharedCommandContext<T[number]>
  ) => Promise<CommandResult<T[number]>>;
};

export type Command = {
  define: typeof defineCommand;
  registry: typeof createCommands;
  run: typeof runCommand;
};

export type BoundCommand<T extends CommandTypeBindings> = {
  define: BoundDefineCommand<T>;
  registry<const D extends readonly BoundDefinition<T>[]>(definitions: D): Commands<D>;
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

export function createCommands<const T extends readonly DefinedCommand[]>(
  definitions: T
): Commands<T> {
  const registry = defineCommandRegistry(definitions);
  const commands: Commands<T> = {
    definitions: registry.commands,
    names: registry.commandNames,
    registry,
    resolve(positionals) {
      return resolveCommand(registry, positionals);
    },
    resolveFromArgs(args) {
      return resolveCommandFromArgs(registry, args);
    },
    prepare(args) {
      return prepareCommandFromArgs(registry, args);
    },
    run(prepared, context) {
      return runPreparedCommand(registry, prepared, context);
    },
    runFromArgs(args, context) {
      return runCommandFromRegistry(registry, args, context);
    }
  };

  return Object.freeze(commands);
}

export function createCommand(): Command {
  return { define: defineCommand, registry: createCommands, run: runCommand };
}

function createCommandWithTypes<T extends CommandTypeBindings>(
  options: { metadataRequired: true }
): BoundCommand<T & { metadataRequired: true }>;
function createCommandWithTypes<T extends CommandTypeBindings & { metadataRequired?: false }>():
  BoundCommand<T>;
function createCommandWithTypes(
  options?: { metadataRequired: true }
): BoundCommand<CommandTypeBindings> {
  const members = new WeakSet<DefinedCommand>();
  const metadataRequired = options?.metadataRequired === true;

  function check(command: DefinedCommand): void {
    if (!members.has(command)) {
      throw new TypeError('Expected a command from this builder');
    }
  }

  return {
    define: ((input: Parameters<typeof defineCommand>[0]) => {
      const command = defineCommand(input);

      if (metadataRequired) {
        if (command.metadata === undefined) {
          throw new TypeError('Expected command metadata');
        }
        requiresMetadata.add(command);
      }

      members.add(command);
      return command as BoundDefinition<CommandTypeBindings>;
    }) as BoundDefineCommand<CommandTypeBindings>,
    registry(definitions) {
      definitions.forEach(check);
      return createCommands(definitions);
    },
    run(command, args, context) {
      check(command);
      return runCommand(command, args, context as SharedCommandContext<typeof command>);
    }
  };
}

createCommand.withTypes = createCommandWithTypes;

/**
 * Checks whether a value is a command name registered in the given registry.
 */
export function isCommandName<
  const TCommands extends readonly DefinedCommand[]
>(
  registry: CommandRegistry<TCommands>,
  value: unknown
): value is CommandName<TCommands[number]> {
  return typeof value === 'string'
    && registry.commandNames.includes(value as CommandName<TCommands[number]>);
}

/**
 * Checks whether a prepared command has the given command name.
 */
export function isPreparedCommandName<
  TPrepared extends PreparedCommand<DefinedCommand>,
  TName extends TPrepared['name']
>(
  prepared: TPrepared,
  name: TName
): prepared is Extract<TPrepared, { name: TName }> {
  return prepared.name === name;
}

/**
 * Resolves a command from already parsed positional arguments.
 */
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

/** A single tokenization shared by terminal shortcuts and command preparation. */
export type Invocation<C extends DefinedCommand> = {
  readonly resolved: ResolvedCommand<C> | undefined;
  readonly positionals: readonly string[];
  readonly options: Record<string, RawOptionValue>;
};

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

export async function prepareCommandFromArgs<T extends readonly DefinedCommand[]>(
  registry: CommandRegistry<T>,
  args: readonly string[]
): Promise<PreparedCommand<T[number]>> {
  return prepareInvocation(registry, parseInvocation(registry, args));
}

export function assertPreparedCommand<T extends readonly DefinedCommand[]>(
  registry: CommandRegistry<T>,
  prepared: PreparedCommand<DefinedCommand>
): void {
  if (!commandRoutesByRegistry.has(registry) || preparedOwners.get(prepared) !== registry) {
    throw new TypeError('Expected a command prepared by this registry');
  }
}

export async function runPreparedCommand<
  T extends readonly DefinedCommand[],
  P extends PreparedCommand<T[number]>
>(
  registry: CommandRegistry<T>,
  prepared: P,
  context: NoInfer<SharedCommandContext<P['command']>>
): Promise<CommandResult<P['command']>> {
  assertPreparedCommand(registry, prepared);

  const { handle } = commandHooks(prepared.command);
  const result = await handle({
    options: prepared.options,
    provided: prepared.provided,
    positionals: prepared.positionals,
    context,
    payload: prepared.payload
  });

  return result as CommandResult<P['command']>;
}

export async function runCommandFromRegistry<T extends readonly DefinedCommand[]>(
  registry: CommandRegistry<T>,
  args: readonly string[],
  context: NoInfer<SharedCommandContext<T[number]>>
): Promise<CommandResult<T[number]>> {
  const prepared = await prepareCommandFromArgs(registry, args);

  return runPreparedCommand(registry, prepared, context);
}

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

function commandPathToName(path: readonly string[]): string {
  return path.join(' ');
}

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

function formatCommandPositionals(positionals: readonly string[]): string {
  return positionals.length === 0 ? '<empty>' : positionals.join(' ');
}

function commandPathMatchesArgs(
  path: readonly string[],
  args: readonly string[]
): boolean {
  for (let index = 0; index < path.length; index += 1) {
    if (args[index] !== path[index]) {
      return false;
    }
  }

  return true;
}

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

function isOptionBeforeCommand(arg: string): boolean {
  return arg !== '-' && arg.startsWith('-');
}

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

function createUnknownCommandError(
  positionals: readonly string[]
): IcoreError<'UNKNOWN_COMMAND'> {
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

function createUnexpectedArgumentError(
  argument: string
): IcoreError<'UNEXPECTED_ARGUMENT'> {
  return new IcoreError(
    'UNEXPECTED_ARGUMENT',
    `Unexpected argument '${argument}'`,
    {
      reason: 'option-before-command',
      argument
    }
  );
}

function createDuplicateCommandError(
  command: string
): IcoreError<'DUPLICATE_COMMAND'> {
  return new IcoreError(
    'DUPLICATE_COMMAND',
    `Unexpected duplicate command '${command}'`,
    {
      command
    }
  );
}
