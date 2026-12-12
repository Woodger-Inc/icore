/**
 * Терминальное приложение связывает реестр команд с созданием контекста, представлением результата,
 * выводом и обработкой ошибок.
 *
 * Приложение-потребитель задаёт прикладные правила и зависимости. Разбор аргументов и проверку
 * значений выполняют модули команд и опций.
 */

import {
  assertPreparedCommand,
  parseInvocation,
  prepareInvocation,
  type DefinedCommand,
  type SharedCommandContext,
  type Commands,
  type PreparedCommand
} from '../command/mechanics';
import { CliUsageError } from '../errors/cli-usage-error';
import { runWithResources, type ResourceScope } from './lifecycle';
import {
  selectShortcut,
  shortcutOptions,
  type Shortcut,
  type TerminalShortcuts
} from './shortcuts';
import type { OptionsSchema } from '../options/schema';
import {
  createPresentation,
  type Presentation,
  type PresentationResult
} from '../presentation/facade';
import { isPresentationFormat, type PresentationFormat } from '../presentation/format-options';
import { isPresentationResult } from '../presentation/result-renderer';
import { createOutput, type Output } from '../output/facade';

/**
 * Обработчик возвращает текст, асинхронную последовательность строк, данные для представления или
 * ничего. Остальные результаты отклоняются до записи в stdout.
 */
export type TerminalCommandOutput =
  | string
  | AsyncIterable<string>
  | PresentationResult
  | undefined;

/**
 * Результат вывода без вызова обработчика ошибок. При сбое сохраняются фаза и исходная ошибка.
 * Часть данных уже могла попасть в stdout.
 */
export type TerminalOutputAttempt =
  | {
    ok: true;
  }
  | {
    ok: false;
    phase: 'render' | 'write';
    error: unknown;
  };

/** Операция терминала, при которой произошёл сбой. */
export type TerminalErrorPhase =
  | 'prepare'
  | 'acquire'
  | 'execute'
  | 'cleanup'
  | 'render'
  | 'write'
  | 'external';

/**
 * Сведения для обработки ошибки. После подготовки команды доступен её вызов. Справка и версия
 * передают имя флага, поскольку не требуют подготовки команды.
 */
export type TerminalErrorContext<TPrepared> =
  | {
    phase: 'prepare';
    args: readonly string[];
  }
  | {
    phase: 'render' | 'write';
    shortcut: 'help' | 'version';
    args: readonly string[];
  }
  | {
    phase: 'acquire' | 'execute' | 'render' | 'write' | 'cleanup';
    prepared: TPrepared;
    args?: readonly string[];
  }
  | {
    phase: 'external';
    args?: readonly string[];
    prepared?: TPrepared;
  };

/** Приложение определяет текст диагностики и код завершения. */
export type TerminalErrorPolicy<TPrepared> = {
  /** Возвращает готовый текст диагностики вместе с нужными переводами строк. */
  renderError?(error: unknown, context: TerminalErrorContext<TPrepared>): string;
  /** Выбирает код завершения по исходной ошибке и фазе сбоя. */
  resolveExitCode?(error: unknown, context: TerminalErrorContext<TPrepared>): number;
};

type TerminalCommandDefinition = DefinedCommand<
  OptionsSchema,
  unknown,
  TerminalCommandOutput | void | Promise<TerminalCommandOutput | void>
>;

/** Открывает ресурсы после подготовки и регистрирует их освобождение через scope. */
type ContextFactory<T extends readonly TerminalCommandDefinition[]> = (
  prepared: PreparedCommand<T[number]>,
  scope: ResourceScope
) => SharedCommandContext<T[number]> | Promise<SharedCommandContext<T[number]>>;

type ContextOptions<T extends readonly TerminalCommandDefinition[]> =
  undefined extends SharedCommandContext<T[number]>
    ? { createContext?: ContextFactory<T> }
    : { createContext: ContextFactory<T> };

// Пустой реестр позволяет сообщать об ошибках команд, загруженных другим кодом.
type TerminalErrorPreparedCommand<
  TCommands extends readonly TerminalCommandDefinition[]
> = [TCommands[number]] extends [never]
  ? unknown
  : PreparedCommand<TCommands[number]>;

/**
 * Зависимости терминала и правила вывода. Типы команд определяет реестр. Для пустого реестра данные
 * внешней команды при обработке ошибок имеют тип unknown.
 */
export type TerminalAppOptions<
  TCommands extends readonly TerminalCommandDefinition[]
> = ContextOptions<TCommands> & {
  commands: Commands<TCommands>;
  /** Подключает флаги справки и версии без вызова prepare. */
  shortcuts?: TerminalShortcuts<TCommands[number]>;
  /** Формирует текст из представления, возвращённого обработчиком. */
  presentation?: Presentation;
  /** Принимает результат и сообщения об ошибках в разные каналы. */
  output?: Output;
  /** Задаёт обработку ошибок и выбор кода завершения. */
  errorPolicy?: TerminalErrorPolicy<TerminalErrorPreparedCommand<TCommands>>;
  /** Выбирает формат по подготовленной команде. */
  resolveFormat?(prepared: PreparedCommand<TCommands[number]>): PresentationFormat | undefined;
};

/**
 * Публичный интерфейс терминала фиксируется при создании. Запуск возможен только для команд своего
 * реестра. Приложение с пустым реестром может сообщать о внешних ошибках.
 */
export type TerminalApp<
  TCommands extends readonly TerminalCommandDefinition[]
> = {
  readonly commands: Commands<TCommands>;
  readonly presentation: Presentation;
  readonly output: Output;
  /**
   * Пишет сообщение в stderr и возвращает код завершения. Ошибка записи передаётся вызывающему
   * коду.
   */
  readonly reportError: (
    error: unknown,
    context?: TerminalErrorContext<TerminalErrorPreparedCommand<TCommands>>
  ) => Promise<number>;
  /**
   * Проверяет и подготавливает команду без открытия ресурсов. Для справки и версии используйте run.
   */
  readonly prepare: (args: readonly string[]) => Promise<PreparedCommand<TCommands[number]>>;
  /** Создаёт контекст, выполняет подготовленную команду и освобождает ресурсы после вывода. */
  readonly runPrepared: (prepared: PreparedCommand<TCommands[number]>) => Promise<number>;
  /**
   * Выводит уже полученный результат. Строки передаются без добавления перевода строки. При сбое
   * возвращённый Promise отклоняется с исходной ошибкой без вызова политики ошибок.
   */
  readonly writePreparedOutput: (
    prepared: PreparedCommand<TCommands[number]>,
    output: TerminalCommandOutput
  ) => Promise<void>;
  /**
   * При сбое возвращает ошибку и фазу без вызова обработчика ошибок. Держите ресурсы открытыми
   * до завершения вывода. Сбой чтения потока относится к фазе write.
   */
  readonly tryWritePreparedOutput: (
    prepared: PreparedCommand<TCommands[number]>,
    output: TerminalCommandOutput
  ) => Promise<TerminalOutputAttempt>;
  /**
   * Обрабатывает служебный флаг или выполняет команду до завершения вывода и освобождения ресурсов.
   */
  readonly run: (args: readonly string[]) => Promise<number>;
};

/**
 * После форматирования для записи остаётся строка, последовательность строк или пустой результат.
 */
type RenderedTerminalOutput =
  | string
  | AsyncIterable<string>
  | undefined;

const successExitCode = 0;
const errorExitCode = 1;

/** Проверяет форму результата. Тип каждого элемента асинхронного потока проверяется при записи. */
export function isTerminalCommandOutput(value: unknown): value is TerminalCommandOutput {
  return value === undefined
    || typeof value === 'string'
    || isAsyncIterable(value)
    || isPresentationResult(value);
}

/**
 * Связывает зависимости терминала при создании приложения. Сервисами из контекста можно
 * пользоваться до завершения вывода. Обработка ошибок команды начинается после освобождения
 * ресурсов.
 *
 * Пустой реестр подходит для вывода диагностики при запуске приложения. Он не содержит исполняемых
 * команд.
 */
export function createTerminalApp<
  const TCommands extends readonly TerminalCommandDefinition[]
>(
  options: TerminalAppOptions<TCommands>
): TerminalApp<TCommands> {
  type TPrepared = PreparedCommand<TCommands[number]>;

  const { commands, createContext, errorPolicy } = options;
  const shortcuts = { ...options.shortcuts };
  const schema = shortcutOptions(commands.definitions, shortcuts);
  const presentation = options.presentation ?? createPresentation();
  const output = options.output ?? createOutput();
  const resolveFormat = options.resolveFormat ?? resolvePreparedFormat;

  /** Сначала дожидается записи диагностики, затем запрашивает код завершения. */
  async function reportError(
    error: unknown,
    context: TerminalErrorContext<TerminalErrorPreparedCommand<TCommands>> = {
      phase: 'external'
    }
  ): Promise<number> {
    const renderedError = errorPolicy?.renderError === undefined
      ? renderTerminalError(error)
      : errorPolicy.renderError(error, context);

    await output.error(renderedError);

    return errorPolicy?.resolveExitCode === undefined
      ? resolveTerminalExitCode()
      : errorPolicy.resolveExitCode(error, context);
  }

  /** Передаёт вызывающему коду исходное исключение, не вызывая обработчик ошибок повторно. */
  async function writePreparedOutput(
    prepared: TPrepared,
    terminalOutput: TerminalCommandOutput
  ): Promise<void> {
    const attempt = await tryWritePreparedOutput(prepared, terminalOutput);

    if (!attempt.ok) {
      throw attempt.error;
    }
  }

  /** Разделяет сбои формирования текста и записи, чтобы их можно было сообщить после очистки. */
  async function tryWritePreparedOutput(
    prepared: TPrepared,
    terminalOutput: unknown
  ): Promise<TerminalOutputAttempt> {
    let renderedOutput: RenderedTerminalOutput;

    try {
      assertPreparedCommand(commands.registry, prepared);
      renderedOutput = renderTerminalOutput(
        terminalOutput,
        resolveFormat(prepared),
        presentation
      );
    }
    catch (error) {
      return { ok: false, phase: 'render', error };
    }

    try {
      await writeTerminalOutput(renderedOutput, output);

      return { ok: true };
    }
    catch (error) {
      return { ok: false, phase: 'write', error };
    }
  }

  /**
   * Проверяет принадлежность вызова до обращения к фабрике контекста. Передаёт ошибку приложению
   * только после завершения очистки.
   */
  async function runPrepared(prepared: TPrepared, args?: readonly string[]): Promise<number> {
    assertPreparedCommand(commands.registry, prepared);

    const failure = await runWithResources<SharedCommandContext<TCommands[number]>>(
      (scope) => createContext
        ? createContext(prepared, scope)
        : undefined as SharedCommandContext<TCommands[number]>,
      (context) => commands.run(prepared, context),
      (result) => tryWritePreparedOutput(prepared, result)
    );

    if (!failure) {
      return successExitCode;
    }

    return reportError(failure.error, createPreparedErrorContext(failure.phase, prepared, args));
  }

  /** Выводит служебный текст без создания контекста. При сбое сохраняет имя флага и фазу. */
  async function runShortcut(shortcut: Shortcut, args: readonly string[]): Promise<number> {
    let phase: 'render' | 'write' = 'render';

    try {
      const text = await shortcut.render();

      if (typeof text !== 'string') {
        throw new TypeError('Expected shortcut text');
      }

      phase = 'write';
      await output.write(text);

      return successExitCode;
    }
    catch (error) {
      return reportError(error, { phase, shortcut: shortcut.name, args });
    }
  }

  /** Разбирает аргументы один раз и отделяет служебные флаги до подготовки данных команды. */
  async function prepareInput(args: readonly string[]) {
    const invocation = parseInvocation(commands.registry, args, schema);
    const shortcut = selectShortcut(invocation, schema, shortcuts);

    if (shortcut) {
      return { shortcut };
    }

    return { prepared: await prepareInvocation(commands.registry, invocation) };
  }

  const app: TerminalApp<TCommands> = {
    commands,
    presentation,
    output,
    reportError,
    /** Отклоняет запрос справки или версии, для которого нет отложенного запуска команды. */
    async prepare(args) {
      const input = await prepareInput(args);

      if (input.shortcut) {
        throw new CliUsageError('Terminal shortcuts must be dispatched by app.run()');
      }

      return input.prepared;
    },
    runPrepared,
    writePreparedOutput,
    tryWritePreparedOutput,
    /** Передаёт ошибку подготовки в политику приложения до открытия ресурсов. */
    async run(args) {
      let input: Awaited<ReturnType<typeof prepareInput>>;

      try {
        input = await prepareInput(args);
      }
      catch (error) {
        return reportError(error, { phase: 'prepare', args });
      }

      return input.shortcut
        ? runShortcut(input.shortcut, args)
        : runPrepared(input.prepared, args);
    }
  };

  return Object.freeze(app);
}

/** Отделяет готовый текст и поток от данных, требующих форматирования. */
function renderTerminalOutput(
  result: unknown,
  format: PresentationFormat | undefined,
  presentation: Presentation
): RenderedTerminalOutput {
  if (!isTerminalCommandOutput(result)) {
    throw new Error('Expected terminal command output');
  }

  if (
    result === undefined
    || typeof result === 'string'
    || isAsyncIterable(result)
  ) {
    return result;
  }

  return presentation.render(result, format);
}

/** Ожидает подтверждения записи каждого фрагмента перед чтением следующего. */
async function writeTerminalOutput(result: RenderedTerminalOutput, output: Output): Promise<void> {
  if (result === undefined) {
    return;
  }

  if (typeof result === 'string') {
    await output.write(result);

    return;
  }

  for await (const chunk of result) {
    if (typeof chunk !== 'string') {
      throw new TypeError('Expected terminal output chunk to be a string');
    }

    await output.write(chunk);
  }
}

/** Сохраняет аргументы, только если запуск начался с исходной командной строки. */
function createPreparedErrorContext<TPrepared>(
  phase: 'acquire' | 'execute' | 'render' | 'write' | 'cleanup',
  prepared: TPrepared,
  args: readonly string[] | undefined
): TerminalErrorContext<TPrepared> {
  if (args === undefined) {
    return {
      phase,
      prepared
    };
  }

  return {
    phase,
    prepared,
    args
  };
}

/** Применяет принятую в терминале опцию format, если приложение не задало собственный выбор. */
function resolvePreparedFormat(
  prepared: PreparedCommand<TerminalCommandDefinition>
): PresentationFormat | undefined {
  const options = prepared.options as Record<string, unknown>;
  const format = options['format'];

  return isPresentationFormat(format) ? format : undefined;
}

/**
 * Преобразует исключение в текст для stderr, сохраняя исходное значение для выбора кода завершения.
 */
function renderTerminalError(error: unknown): string {
  if (error instanceof Error) {
    return `${error.message}\n`;
  }

  return `${String(error)}\n`;
}

/** Возвращает общий код ошибки, когда приложение не задало собственную политику. */
function resolveTerminalExitCode(): number {
  return errorExitCode;
}

/** Проверяет наличие асинхронного итератора без чтения первого элемента. */
function isAsyncIterable(value: unknown): value is AsyncIterable<string> {
  if (
    (typeof value !== 'object' || value === null)
    && typeof value !== 'function'
  ) {
    return false;
  }

  return typeof (
    value as { [Symbol.asyncIterator]?: unknown }
  )[Symbol.asyncIterator] === 'function';
}
