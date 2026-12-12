/**
 * Реестр выбирает самый длинный путь до разбора опций. Ошибка выбранной команды исключает повторный
 * поиск по более короткому пути.
 *
 * Модуль проверяет входные данные, связывает подготовленный вызов с реестром и передаёт его
 * обработчику. Ресурсами, выводом и прикладными правилами управляют другие слои.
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

/** Список зарегистрированных команд и их основных имён в порядке регистрации. */
export type CommandRegistry<T extends readonly DefinedCommand[]> = {
  readonly [registryBrand]: true;
  readonly commands: Readonly<T>;
  readonly commandNames: readonly CommandName<T[number]>[];
};

/** Выбранная команда, фактический путь вызова и оставшиеся позиционные аргументы. */
export type ResolvedCommand<C extends DefinedCommand> = {
  readonly name: CommandName<C>;
  readonly path: C['path'];
  readonly matchedPath: CommandAcceptedPath<C>;
  readonly command: C;
  readonly positionals: readonly string[];
};

/** Проверенный вызов одной команды. Право запуска принадлежит подготовившему его реестру. */
export type PreparedRoute<C extends DefinedCommand> =
  PreparationIdentity & ResolvedCommand<C> & PreparedCommandInput<C['options']> & {
    readonly payload: CommandPayload<C>;
    readonly metadata: C['metadata'];
  };

/** Каждый путь сохраняет связь со своей схемой, результатом подготовки и контекстом. */
export type PreparedCommand<C extends DefinedCommand> =
  C extends DefinedCommand ? PreparedRoute<C> : never;

/**
 * Операции одного реестра. При отдельном запуске приложение само управляет контекстом и выводом.
 */
export type Commands<T extends readonly DefinedCommand[]> = {
  readonly definitions: Readonly<T>;
  readonly names: readonly CommandName<T[number]>[];
  readonly registry: CommandRegistry<T>;
  /** Ищет команду среди уже выделенных позиционных аргументов. */
  readonly resolve: (positionals: readonly string[]) => ResolvedCommand<T[number]>;
  /** Выбирает путь и отделяет опции по схеме команды без вызова prepare. */
  readonly resolveFromArgs: (args: readonly string[]) => ResolvedCommand<T[number]>;
  /** Проверяет аргументы и готовит данные до создания контекста. */
  readonly prepare: (args: readonly string[]) => Promise<PreparedCommand<T[number]>>;
  /** Принимает только исходный вызов, подготовленный этим реестром. */
  readonly run: <P extends PreparedCommand<T[number]>>(
    prepared: P,
    context: NoInfer<SharedCommandContext<P['command']>>
  ) => Promise<CommandResult<P['command']>>;
  /** Точный обработчик ещё неизвестен, поэтому нужен общий контекст. */
  readonly runFromArgs: (
    args: readonly string[],
    context: SharedCommandContext<T[number]>
  ) => Promise<CommandResult<T[number]>>;
};

/** Объявление, регистрация и запуск команд с независимыми типами. */
export type Command = {
  define: typeof defineCommand;
  registry: typeof createCommands;
  run: typeof runCommand;
};

/** Конструктор с общими типами приложения. Принимает только собственные дескрипторы. */
export type BoundCommand<T extends CommandTypeBindings> = {
  define: BoundDefineCommand<T>;
  /** Проверяет происхождение всех команд до создания реестра. */
  registry<const D extends readonly BoundDefinition<T>[]>(definitions: D): Commands<D>;
  /** Проверяет принадлежность команды даже при запуске без явной регистрации. */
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
 * Проверяет дескрипторы, короткие имена опций и уникальность путей. Изменения исходного списка
 * после регистрации не влияют на состав реестра.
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

/** Создаёт неизменяемый набор операций, связанных с одним реестром. */
export function createCommands<const T extends readonly DefinedCommand[]>(
  definitions: T
): Commands<T> {
  const registry = defineCommandRegistry(definitions);
  const commands: Commands<T> = {
    definitions: registry.commands,
    names: registry.commandNames,
    registry,
    /** Использует готовые позиционные аргументы без повторного разбора. */
    resolve(positionals) {
      return resolveCommand(registry, positionals);
    },
    /** Сохраняет фактически использованный путь, в том числе альтернативный. */
    resolveFromArgs(args) {
      return resolveCommandFromArgs(registry, args);
    },
    /** Подготавливает вызов без обращения к сервисам из контекста. */
    prepare(args) {
      return prepareCommandFromArgs(registry, args);
    },
    /** Проверяет принадлежность вызова перед передачей контекста. */
    run(prepared, context) {
      return runPreparedCommand(registry, prepared, context);
    },
    /** Выполняет подготовку и запуск с общим контекстом приложения. */
    runFromArgs(args, context) {
      return runCommandFromRegistry(registry, args, context);
    }
  };

  return Object.freeze(commands);
}

/** Предоставляет операции объявления, регистрации и прямого запуска отдельных команд. */
export function createCommand(): Command {
  return { define: defineCommand, registry: createCommands, run: runCommand };
}

/** Требует метаданные как при объявлении, так и после подготовки вызова. */
function createCommandWithTypes<T extends CommandTypeBindings>(
  options: { metadataRequired: true }
): BoundCommand<T & { metadataRequired: true }>;
/** Разрешает команды без метаданных, если типы приложения их не требуют. */
function createCommandWithTypes<T extends CommandTypeBindings & { metadataRequired?: false }>():
  BoundCommand<T>;
/** Связывает команды с экземпляром конструктора, даже если типы двух конструкторов совпадают. */
function createCommandWithTypes(
  options?: { metadataRequired: true }
): BoundCommand<CommandTypeBindings> {
  const members = new WeakSet<DefinedCommand>();
  const metadataRequired = options?.metadataRequired === true;

  /** Отклоняет дескриптор, выданный другим конструктором с теми же типами. */
  function check(command: DefinedCommand): void {
    if (!members.has(command)) {
      throw new TypeError('Expected a command from this builder');
    }
  }

  return {
    /** Добавляет дескриптор в набор допустимых только после проверки обязательных метаданных. */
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
    /** Проверяет весь список до регистрации, чтобы исключить смешение конструкторов. */
    registry(definitions) {
      definitions.forEach(check);

      return createCommands(definitions);
    },
    /** Для прямого запуска действует та же проверка принадлежности, что и для регистрации. */
    run(command, args, context) {
      check(command);

      return runCommand(command, args, context as SharedCommandContext<typeof command>);
    }
  };
}

createCommand.withTypes = createCommandWithTypes;

/** Проверяет основное имя команды. Альтернативные пути в список имён не входят. */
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
 * Уточняет тип подготовленного вызова по основному имени, включая вызовы по альтернативному пути.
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

/** Ищет самый длинный путь в позиционных аргументах, которые уже отделены от опций. */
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

/** Результат общего разбора аргументов для команды и флагов справки и версии. */
export type Invocation<C extends DefinedCommand> = {
  readonly resolved: ResolvedCommand<C> | undefined;
  readonly positionals: readonly string[];
  readonly options: Record<string, RawOptionValue>;
};

/**
 * Сначала выбирает путь, затем разбирает опции только по его схеме. Вызов без команды допустим для
 * служебного флага в корне или у известной группы.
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

/** Выбирает команду по исходным аргументам без проверки значений опций и вызова обработчиков. */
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

/** Проверяет аргументы и выполняет подготовку без запуска обработчика и создания контекста. */
export async function prepareCommandFromArgs<T extends readonly DefinedCommand[]>(
  registry: CommandRegistry<T>,
  args: readonly string[]
): Promise<PreparedCommand<T[number]>> {
  return prepareInvocation(registry, parseInvocation(registry, args));
}

/** Отклоняет копии и вызовы другого реестра до открытия ресурсов и обращения к обработчику. */
export function assertPreparedCommand<T extends readonly DefinedCommand[]>(
  registry: CommandRegistry<T>,
  prepared: PreparedCommand<DefinedCommand>
): void {
  if (!commandRoutesByRegistry.has(registry) || preparedOwners.get(prepared) !== registry) {
    throw new TypeError('Expected a command prepared by this registry');
  }
}

/**
 * Запускает подготовленную команду в исходном реестре, не повторяя проверку аргументов и подготовку
 * данных.
 */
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

/** Подготавливает и выполняет команду с общим для реестра контекстом приложения. */
export async function runCommandFromRegistry<T extends readonly DefinedCommand[]>(
  registry: CommandRegistry<T>,
  args: readonly string[],
  context: NoInfer<SharedCommandContext<T[number]>>
): Promise<CommandResult<T[number]>> {
  const prepared = await prepareCommandFromArgs(registry, args);

  return runPreparedCommand(registry, prepared, context);
}

/** Запускает одну объявленную команду. При несовпадении пути ошибка содержит ожидаемый путь. */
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
 * Проверяет аргументы, вызывает prepare и уточняет метаданные. Связь с реестром возникает только
 * после успешной подготовки.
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

/** Составляет публичное имя из сегментов пути. */
function commandPathToName(path: readonly string[]): string {
  return path.join(' ');
}

/** Строит общий список основных и альтернативных путей в порядке убывания длины. */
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

/** Проверяет уникальность имени для обоих видов путей перед добавлением. */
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

/** Возвращает маршруты только по исходному объекту реестра. */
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

/** Находит флаг, прервавший совпадающий путь, чтобы указать его в сообщении об ошибке. */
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

/** Выбирает первый совпавший префикс в списке, отсортированном по длине пути. */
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

/** Отделяет фактический путь вызова от аргументов, сохраняя основное имя команды. */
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

/** Возвращает остаток аргументов только при полном совпадении пути. */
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

/** Обозначает отсутствие команды явно для диагностики пустого ввода. */
function formatCommandPositionals(positionals: readonly string[]): string {
  return positionals.length === 0 ? '<empty>' : positionals.join(' ');
}

/** Сравнивает начало аргументов с путём без разбора и выделения остатка. */
function commandPathMatchesArgs(path: readonly string[], args: readonly string[]): boolean {
  for (let index = 0; index < path.length; index += 1) {
    if (args[index] !== path[index]) {
      return false;
    }
  }

  return true;
}

/** Выделяет возможный путь до первого флага при поиске группы команд. */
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

/** Одиночный дефис сохраняет значение позиционного аргумента. */
function isOptionBeforeCommand(arg: string): boolean {
  return arg !== '-' && arg.startsWith('-');
}

/** При прямом вызове сохраняет ожидаемый путь и полученные аргументы. */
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

/** Сохраняет введённые слова для диагностики неизвестной команды. */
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

/** Указывает флаг, переданный до завершения пути команды. */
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

/** Сообщает о конфликте путей на этапе регистрации. */
function createDuplicateCommandError(command: string): IcoreError<'DUPLICATE_COMMAND'> {
  return new IcoreError(
    'DUPLICATE_COMMAND',
    `Unexpected duplicate command '${command}'`,
    {
      command
    }
  );
}
