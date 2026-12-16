/**
 * Matches canonical command paths and aliases before parsing arguments with the selected schema.
 * Root and group shortcuts can be parsed without a command. The registry owns the route list,
 * validates option values and runs command hooks.
 */

import { isShortcutToken, parseArgv } from '../argv/parser';
import { IcoreError } from '../errors/icore-error';
import type { OptionsSchema, RawOptionValue } from '../options/schema';
import type { CommandAcceptedPath, CommandName, CommandPath, DefinedCommand } from './definition';

/** The selected command, the path used to invoke it and the remaining positional arguments. */
export type ResolvedCommand<C extends DefinedCommand> = {
  readonly name: CommandName<C>;
  readonly path: C['path'];
  readonly matchedPath: CommandAcceptedPath<C>;
  readonly command: C;
  readonly positionals: readonly string[];
};

/** The shared parse result for a command and its help and version flags. */
export type Invocation<C extends DefinedCommand> = {
  readonly resolved: ResolvedCommand<C> | undefined;
  readonly positionals: readonly string[];
  readonly options: Record<string, RawOptionValue>;
};

/** Each canonical path and alias points to the same registered descriptor. */
export type CommandRoute<C extends DefinedCommand> = {
  readonly command: C;
  readonly matchedPath: CommandAcceptedPath<C>;
};

/** Joins the path segments to form the public command name. */
export function commandPathToName(path: readonly string[]): string {
  return path.join(' ');
}

/** Lists canonical paths and aliases together, longest first. */
export function createCommandRoutes<TCommand extends DefinedCommand>(
  commands: readonly TCommand[]
): readonly CommandRoute<TCommand>[] {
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

/** Resolves a path in arguments that the caller has already separated from options. */
export function resolvePositionals<C extends DefinedCommand>(
  routes: readonly CommandRoute<C>[],
  positionals: readonly string[]
): ResolvedCommand<C> {
  const route = findMatchingRoute(routes, positionals);

  if (!route) {
    throw createUnknownCommandError(positionals);
  }

  return resolveCommandRoute(route, positionals);
}

/** Parses options once. A parsing error stays with the longest matching path. */
export function parseCommandArgs<C extends DefinedCommand>(
  routes: readonly CommandRoute<C>[],
  args: readonly string[],
  shortcuts: OptionsSchema
): Invocation<C> {
  const route = findMatchingRoute(routes, args);

  if (route) {
    const schema = { ...route.command.options, ...shortcuts };
    const argv = parseArgv(args, schema, route.command);

    if (!hasPathPrefix(argv.positionals, route.matchedPath)) {
      throw createUnknownCommandError(argv.positionals);
    }

    return { resolved: resolveCommandRoute(route, argv.positionals), ...argv };
  }

  const positionals = commandPositionalsBeforeOptions(args);
  const firstOption = args[positionals.length];

  if (firstOption === undefined) {
    throw createUnknownCommandError(positionals);
  }

  const knownGroup = positionals.length === 0
    || routes.some((candidate) => hasPathPrefix(candidate.matchedPath, positionals));

  if (!knownGroup) {
    throw createUnknownCommandError(positionals);
  }

  if (!isShortcutToken(firstOption, shortcuts)) {
    throw createUnexpectedArgumentError(firstOption);
  }

  const argv = parseArgv(args, shortcuts);

  if (argv.positionals.length !== positionals.length) {
    throw createUnexpectedArgumentError(firstOption);
  }

  return { resolved: undefined, ...argv };
}

/** A shortcut alone cannot supply a command for resolution or preparation. */
export function requireResolvedCommand<C extends DefinedCommand>(
  invocation: Invocation<C>
): ResolvedCommand<C> {
  if (!invocation.resolved) {
    throw createUnknownCommandError(invocation.positionals);
  }

  return invocation.resolved;
}

/** Selects the first matching prefix from routes sorted by descending path length. */
function findMatchingRoute<C extends DefinedCommand>(
  routes: readonly CommandRoute<C>[],
  args: readonly string[]
): CommandRoute<C> | undefined {
  return routes.find((route) => hasPathPrefix(args, route.matchedPath));
}

/** A route prefixes its arguments, and a group prefixes one or more routes. */
function hasPathPrefix(words: readonly string[], prefix: readonly string[]): boolean {
  return prefix.every((word, index) => words[index] === word);
}

/** Keeps the canonical identity and removes the path actually used, including an alias. */
function resolveCommandRoute<C extends DefinedCommand>(
  route: CommandRoute<C>,
  positionals: readonly string[]
): ResolvedCommand<C> {
  return {
    name: commandPathToName(route.command.path) as CommandName<C>,
    path: route.command.path,
    matchedPath: route.matchedPath,
    command: route.command,
    positionals: positionals.slice(route.matchedPath.length)
  };
}

/** Collects a possible group up to the first flag. A lone dash is a positional argument. */
function commandPositionalsBeforeOptions(args: readonly string[]): string[] {
  const positionals: string[] = [];

  for (const arg of args) {
    if (arg !== '-' && arg.startsWith('-')) {
      break;
    }

    positionals.push(arg);
  }

  return positionals;
}

/** Marks the missing command explicitly in diagnostics for empty input. */
function formatCommandPositionals(positionals: readonly string[]): string {
  return positionals.length === 0 ? '<empty>' : positionals.join(' ');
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
