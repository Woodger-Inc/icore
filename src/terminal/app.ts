/**
 * Connects the command registry to context creation, rendering, output and error handling.
 *
 * The application supplies its rules and dependencies. The command and option modules parse
 * arguments and validate values.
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
 * A handler can return text, an async iterable of strings, a presentation result or no value. The
 * terminal rejects other results before writing to stdout.
 */
export type TerminalCommandOutput =
  | string
  | AsyncIterable<string>
  | PresentationResult
  | undefined;

/**
 * The outcome of an output attempt that bypasses the error policy. A failure preserves the phase
 * and original error. Some output may already have reached stdout.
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

/** The terminal operation in which the failure occurred. */
export type TerminalErrorPhase =
  | 'prepare'
  | 'acquire'
  | 'execute'
  | 'cleanup'
  | 'render'
  | 'write'
  | 'external';

/**
 * Context for the error policy. After preparation, the context includes the prepared command. Help
 * and version requests skip command preparation and identify the shortcut by name.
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

/** The application defines how to render diagnostics and choose exit codes. */
export type TerminalErrorPolicy<TPrepared> = {
  /** Returns a complete diagnostic message, including any required newlines. */
  renderError?(error: unknown, context: TerminalErrorContext<TPrepared>): string;
  /** Chooses an exit code based on the original error and the phase that failed. */
  resolveExitCode?(error: unknown, context: TerminalErrorContext<TPrepared>): number;
};

type TerminalCommandDefinition = DefinedCommand<
  OptionsSchema,
  unknown,
  TerminalCommandOutput | void | Promise<TerminalCommandOutput | void>
>;

/** Acquires resources after preparation and registers cleanup through the scope. */
type ContextFactory<T extends readonly TerminalCommandDefinition[]> = (
  prepared: PreparedCommand<T[number]>,
  scope: ResourceScope
) => SharedCommandContext<T[number]> | Promise<SharedCommandContext<T[number]>>;

type ContextOptions<T extends readonly TerminalCommandDefinition[]> =
  undefined extends SharedCommandContext<T[number]>
    ? { createContext?: ContextFactory<T> }
    : { createContext: ContextFactory<T> };

// An empty registry can report errors for commands loaded elsewhere.
type TerminalErrorPreparedCommand<
  TCommands extends readonly TerminalCommandDefinition[]
> = [TCommands[number]] extends [never]
  ? unknown
  : PreparedCommand<TCommands[number]>;

/**
 * Terminal dependencies and output policies. The registry determines the command types. With an
 * empty registry, the error policy receives external command data as unknown.
 */
export type TerminalAppOptions<
  TCommands extends readonly TerminalCommandDefinition[]
> = ContextOptions<TCommands> & {
  commands: Commands<TCommands>;
  /** Enables help and version flags that bypass the command's prepare hook. */
  shortcuts?: TerminalShortcuts<TCommands[number]>;
  /** Renders the view returned by the handler as text. */
  presentation?: Presentation;
  /** Sends results and diagnostics to separate channels. */
  output?: Output;
  /** Controls error reporting and exit codes. */
  errorPolicy?: TerminalErrorPolicy<TerminalErrorPreparedCommand<TCommands>>;
  /** Selects an output format based on the prepared command. */
  resolveFormat?(prepared: PreparedCommand<TCommands[number]>): PresentationFormat | undefined;
};

/**
 * The terminal app freezes its public interface at construction. It can run only commands from its
 * own registry. An app with an empty registry can still report external errors.
 */
export type TerminalApp<
  TCommands extends readonly TerminalCommandDefinition[]
> = {
  readonly commands: Commands<TCommands>;
  readonly presentation: Presentation;
  readonly output: Output;
  /** Writes to stderr and returns the exit code. Write failures propagate to the caller. */
  readonly reportError: (
    error: unknown,
    context?: TerminalErrorContext<TerminalErrorPreparedCommand<TCommands>>
  ) => Promise<number>;
  /** Prepares the command without acquiring resources. Use run for help and version flags. */
  readonly prepare: (args: readonly string[]) => Promise<PreparedCommand<TCommands[number]>>;
  /**
   * Creates the context, runs the prepared command and releases resources after output completes.
   */
  readonly runPrepared: (prepared: PreparedCommand<TCommands[number]>) => Promise<number>;
  /**
   * Writes an existing result without adding newlines to strings. On failure, the promise rejects
   * with the original error without invoking the error policy.
   */
  readonly writePreparedOutput: (
    prepared: PreparedCommand<TCommands[number]>,
    output: TerminalCommandOutput
  ) => Promise<void>;
  /**
   * Returns the original error and phase on failure without invoking the error policy. Keep
   * resources open until output completes. Stream read failures belong to the write phase.
   */
  readonly tryWritePreparedOutput: (
    prepared: PreparedCommand<TCommands[number]>,
    output: TerminalCommandOutput
  ) => Promise<TerminalOutputAttempt>;
  /** Handles a shortcut or runs a command through output and resource cleanup. */
  readonly run: (args: readonly string[]) => Promise<number>;
};

/** After rendering, the writer receives a string, an async iterable of strings or no output. */
type RenderedTerminalOutput =
  | string
  | AsyncIterable<string>
  | undefined;

const successExitCode = 0;
const errorExitCode = 1;

/** Checks the output shape. The writer checks each item in an async stream as it arrives. */
export function isTerminalCommandOutput(value: unknown): value is TerminalCommandOutput {
  return value === undefined
    || typeof value === 'string'
    || isAsyncIterable(value)
    || isPresentationResult(value);
}

/**
 * Binds terminal dependencies at construction. Context services remain available until output
 * completes. The terminal reports command errors after releasing resources.
 *
 * An empty registry supports startup diagnostics and contains no executable commands.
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

  /** Waits for the diagnostic write to finish before requesting the exit code. */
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

  /** Propagates the original exception to the caller without invoking the error policy again. */
  async function writePreparedOutput(
    prepared: TPrepared,
    terminalOutput: TerminalCommandOutput
  ): Promise<void> {
    const attempt = await tryWritePreparedOutput(prepared, terminalOutput);

    if (!attempt.ok) {
      throw attempt.error;
    }
  }

  /**
   * Distinguishes rendering failures from write failures so either can be reported after cleanup.
   */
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
   * Checks registry ownership before calling the context factory. Reports failure to the
   * application only after cleanup completes.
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

  /**
   * Writes shortcut text without creating a context. Failures preserve the shortcut name and phase.
   */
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

  /** Parses arguments once and handles shortcut selection before preparing the command payload. */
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
    /** Rejects help and version requests because they produce no command to run later. */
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
    /** Sends preparation failures to the application's error policy before resource acquisition. */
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

/** Separates text and streams from results that require rendering. */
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

/** Waits for each write to complete before reading the next chunk. */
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

/** Includes arguments only when execution started from the original command line. */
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

/** Uses the format option when the application supplies no custom format resolver. */
function resolvePreparedFormat(
  prepared: PreparedCommand<TerminalCommandDefinition>
): PresentationFormat | undefined {
  const options = prepared.options as Record<string, unknown>;
  const format = options['format'];

  return isPresentationFormat(format) ? format : undefined;
}

/** Renders the error for stderr and preserves the original value for exit code selection. */
function renderTerminalError(error: unknown): string {
  if (error instanceof Error) {
    return `${error.message}\n`;
  }

  return `${String(error)}\n`;
}

/** Returns the default failure code when the application supplies no exit code policy. */
function resolveTerminalExitCode(): number {
  return errorExitCode;
}

/** Checks for an async iterator without reading the first item. */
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
