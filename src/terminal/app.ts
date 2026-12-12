/**
 * The terminal app module composes command, presentation, and output mechanics.
 *
 * Allowed here:
 * - preparing and running command facades;
 * - rendering presentation results;
 * - writing command output through the output facade;
 * - reporting terminal errors through caller-configured policy;
 *
 * This file must not contain argv tokenization, option validation internals,
 * domain behavior, or application-specific report mapping.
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
  selectShortcut, shortcutOptions, type Shortcut, type TerminalShortcuts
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
 * Supported terminal output shapes for the terminal app boundary.
 *
 * Terminal output may be ready text, streaming text, a presentation view, or
 * no output. Other result shapes are rejected before writing to stdout.
 */
export type TerminalCommandOutput =
  | string
  | AsyncIterable<string>
  | PresentationResult
  | undefined;

/**
 * Outcome of rendering and writing output without invoking terminal error policy.
 * Failures retain the original thrown value and its phase; stdout may already
 * contain partial output when writing fails.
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

/** Terminal operation in which an error was observed. */
export type TerminalErrorPhase =
  | 'prepare'
  | 'acquire'
  | 'execute'
  | 'cleanup'
  | 'render'
  | 'write'
  | 'external';

/**
 * Context supplied to terminal error policy callbacks.
 *
 * All command phases after preparation carry the prepared command. Shortcut
 * output is identified separately because no command resources are acquired.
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

/** Caller-owned terminal error rendering and process exit-code policy. */
export type TerminalErrorPolicy<TPrepared> = {
  renderError?(
    error: unknown,
    context: TerminalErrorContext<TPrepared>
  ): string;
  resolveExitCode?(
    error: unknown,
    context: TerminalErrorContext<TPrepared>
  ): number;
};

type TerminalCommandDefinition = DefinedCommand<
  OptionsSchema, unknown, TerminalCommandOutput | void | Promise<TerminalCommandOutput | void>
>;

type ContextFactory<T extends readonly TerminalCommandDefinition[]> = (
  prepared: PreparedCommand<T[number]>,
  scope: ResourceScope
) => SharedCommandContext<T[number]> | Promise<SharedCommandContext<T[number]>>;

type ContextOptions<T extends readonly TerminalCommandDefinition[]> =
  undefined extends SharedCommandContext<T[number]>
    ? { createContext?: ContextFactory<T> }
    : { createContext: ContextFactory<T> };

// Empty registries can report errors for commands loaded elsewhere.
type TerminalErrorPreparedCommand<
  TCommands extends readonly TerminalCommandDefinition[]
> = [TCommands[number]] extends [never]
  ? unknown
  : PreparedCommand<TCommands[number]>;

/**
 * Terminal app dependencies and optional output, format, and error policies.
 * The registry determines command types; empty registries support bootstrap
 * output and error reporting with caller-provided prepared data typed as unknown.
 */
export type TerminalAppOptions<
  TCommands extends readonly TerminalCommandDefinition[]
> = ContextOptions<TCommands> & {
  commands: Commands<TCommands>;
  /** Enable reserved help/version flags without running command preparation. */
  shortcuts?: TerminalShortcuts<TCommands[number]>;
  /** Custom presentation facade. */
  presentation?: Presentation;
  /** Custom output facade. */
  output?: Output;
  /** Custom terminal error rendering and exit-code policy. */
  errorPolicy?: TerminalErrorPolicy<TerminalErrorPreparedCommand<TCommands>>;
  /** Resolves output format. */
  resolveFormat?(
    prepared: PreparedCommand<TCommands[number]>
  ): PresentationFormat | undefined;
};

/**
 * Typed command lifecycle with presentation, output, and shared error reporting.
 * Execution stays bound to registered commands; empty registries can report
 * errors with caller-provided prepared data.
 */
export type TerminalApp<
  TCommands extends readonly TerminalCommandDefinition[]
> = {
  readonly commands: Commands<TCommands>;
  readonly presentation: Presentation;
  readonly output: Output;
  /** Renders an error to stderr and returns its process-style exit code. */
  readonly reportError: (
    error: unknown,
    context?: TerminalErrorContext<TerminalErrorPreparedCommand<TCommands>>
  ) => Promise<number>;
  /** Prepare an executable command for later managed execution. */
  readonly prepare: (args: readonly string[]) => Promise<PreparedCommand<TCommands[number]>>;
  /** Acquire context, execute, deliver output and release resources. */
  readonly runPrepared: (prepared: PreparedCommand<TCommands[number]>) => Promise<number>;
  /**
   * Renders and writes already obtained terminal output.
   *
   * String output is written exactly as provided; add a trailing newline in the
   * command result when line output is desired. Rejects with the original error
   * without invoking terminal error policy.
   */
  readonly writePreparedOutput: (
    prepared: PreparedCommand<TCommands[number]>,
    output: TerminalCommandOutput
  ) => Promise<void>;
  /**
   * Renders and writes output, returning failures without invoking error policy.
   * Keep resources open until completion; stream failures have the write phase.
   */
  readonly tryWritePreparedOutput: (
    prepared: PreparedCommand<TCommands[number]>,
    output: TerminalCommandOutput
  ) => Promise<TerminalOutputAttempt>;
  /** Dispatch a shortcut or run a complete managed command. */
  readonly run: (args: readonly string[]) => Promise<number>;
};

/**
 * Converts terminal-supported command output to text or a text stream.
 *
 * This keeps the terminal boundary explicit: application objects must be
 * mapped to text or presentation views before they reach stdout.
 */
type RenderedTerminalOutput =
  | string
  | AsyncIterable<string>
  | undefined;

const successExitCode = 0;
const errorExitCode = 1;

/**
 * Checks the terminal output shape; stream chunks are validated during writing.
 */
export function isTerminalCommandOutput(
  value: unknown
): value is TerminalCommandOutput {
  return value === undefined
    || typeof value === 'string'
    || isAsyncIterable(value)
    || isPresentationResult(value);
}

/**
 * Composes command mechanics, presentation rendering, and output delivery into
 * a terminal application boundary.
 *
 * Handlers own application work. The terminal keeps resources open through
 * output delivery and reports failures only after cleanup.
 *
 * An empty command registry is supported for bootstrap-only presentation,
 * output, and error reporting. Its error policy receives caller-provided
 * prepared command data as unknown. It does not provide resolvable commands.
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

  async function writePreparedOutput(
    prepared: TPrepared,
    terminalOutput: TerminalCommandOutput
  ): Promise<void> {
    const attempt = await tryWritePreparedOutput(prepared, terminalOutput);

    if (!attempt.ok) {
      throw attempt.error;
    }
  }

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

  async function runPrepared(
    prepared: TPrepared,
    args?: readonly string[]
  ): Promise<number> {
    // A foreign or copied command must never reach the context factory.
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

/** Writes already rendered terminal text while preserving stream backpressure. */
async function writeTerminalOutput(
  result: RenderedTerminalOutput,
  output: Output
): Promise<void> {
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

/**
 * Keeps the default format convention local to terminal composition.
 */
function resolvePreparedFormat(
  prepared: PreparedCommand<TerminalCommandDefinition>
): PresentationFormat | undefined {
  const options = prepared.options as Record<string, unknown>;
  const format = options['format'];

  return isPresentationFormat(format) ? format : undefined;
}

/**
 * Converts thrown values to terminal error text without changing the error
 * contract exposed to command handlers.
 */
function renderTerminalError(error: unknown): string {
  if (error instanceof Error) {
    return `${error.message}\n`;
  }

  return `${String(error)}\n`;
}

function resolveTerminalExitCode(): number {
  return errorExitCode;
}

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
