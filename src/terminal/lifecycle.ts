/**
 * Manages resources for a single prepared invocation. Resources stay available through output and
 * are released in reverse order, even if context creation fails partway through.
 *
 * The application decides how to acquire resources. Other modules parse commands and report errors.
 */

import type { TerminalOutputAttempt } from './app';

type Cleanup = () => void | Promise<void>;

/** Registers cleanup callbacks for a single command invocation. */
export type ResourceScope = {
  /**
   * Accepts cleanup callbacks only during context creation. The terminal runs them in reverse
   * registration order.
   */
  defer(cleanup: Cleanup): void;
};

type Failure = {
  phase: 'acquire' | 'execute' | 'render' | 'write' | 'cleanup';
  error: unknown;
};

/**
 * Creates the context, runs the command and waits for output. For multiple failures, the result
 * preserves the primary failure's phase and lists its error first in the AggregateError.
 */
export async function runWithResources<Context>(
  acquire: (scope: ResourceScope) => Context | Promise<Context>,
  execute: (context: Context) => Promise<unknown>,
  deliver: (result: unknown) => Promise<TerminalOutputAttempt>
): Promise<Failure | undefined> {
  const cleanups: Cleanup[] = [];
  let phase: Failure['phase'] = 'acquire';
  let failure: Failure | undefined;
  const scope: ResourceScope = {
    /** Rejects late registrations so the callback list stays fixed during cleanup. */
    defer(cleanup) {
      if (phase !== 'acquire') {
        throw new Error('Resource registration is closed');
      }

      cleanups.push(cleanup);
    }
  };

  try {
    const context = await acquire(scope);

    phase = 'execute';
    const result = await execute(context);

    phase = 'render';
    const attempt = await deliver(result);

    if (!attempt.ok) {
      failure = attempt;
    }
  }
  catch (error) {
    failure = { phase, error };
  }

  phase = 'cleanup';
  const errors: unknown[] = [];

  for (const close of cleanups.reverse()) {
    try {
      await close();
    }
    catch (error) {
      errors.push(error);
    }
  }

  if (errors.length === 0) {
    return failure;
  }

  if (failure !== undefined) {
    errors.unshift(failure.error);
  }

  return {
    phase: failure?.phase ?? 'cleanup',
    error: errors.length === 1
      ? errors[0]
      : new AggregateError(errors, 'Multiple failures during command and resource cleanup', {
        cause: errors[0]
      })
  };
}
