/**
 * Runs a validated invocation. A terminal acquires the context and delivers output. A direct
 * caller supplies an existing context. Both wait for services and release their resources.
 */

type Cleanup = () => void | Promise<void>;

/** Registers cleanup while the owning context factory or service is running. */
export type ResourceScope = {
  /** Runs the callback once in reverse registration order. */
  defer(cleanup: Cleanup): void;
};

/** A service owns its lifetime and cannot also produce terminal output. */
export type Execution<Input, Result> =
  | {
    handle: (input: Input) => Result | Promise<Result>;
    serve?: never;
  }
  | {
    handle?: never;
    serve: undefined extends Result ? (input: Input, scope: ResourceScope) => Promise<void> : never;
  };

/** Context factories and services can register cleanup only during their own phase. */
type ScopeOwner = 'acquire' | 'execute';

/** Commands and terminal shortcuts share the same output phases. */
export type OutputPhase = 'render' | 'write';

/** Phases a prepared command can reach before all resources have been released. */
export type ExecutionPhase = ScopeOwner | OutputPhase | 'cleanup';

/** The output adapter distinguishes rendering failures from write failures. */
export type OutputAttempt =
  | { ok: true }
  | { ok: false; phase: OutputPhase; error: unknown };

/** Direct callers own their context. Managed callers supply acquisition and output adapters. */
export type ExecutionHost =
  | { context: unknown }
  | {
    acquire: (scope: ResourceScope) => unknown;
    deliver: (result: unknown) => Promise<OutputAttempt>;
  };

type Failure = {
  ok: false;
  phase: ExecutionPhase;
  error: unknown;
};

export type Outcome = { ok: true; result: unknown } | Failure;

/**
 * Each scope accepts registrations only during its own phase. The shared stack closes service
 * resources before context dependencies, including after partial startup.
 */
export async function runWithResources<Input>(
  host: ExecutionHost,
  { handle, serve }: Execution<Input, unknown>,
  createInput: (context: unknown) => Input
): Promise<Outcome> {
  const cleanups: Cleanup[] = [];
  let phase: ExecutionPhase = 'acquire';
  let outcome: Outcome = { ok: true, result: undefined };

  /** Captures the registration window so a retained context scope cannot be used by a service. */
  function scope(owner: ScopeOwner): ResourceScope {
    return {
      /** Rejects late registrations so the callback list stays fixed during cleanup. */
      defer(cleanup) {
        if (phase !== owner) {
          throw new Error('Resource registration is closed');
        }

        cleanups.push(cleanup);
      }
    };
  }

  try {
    const context = 'acquire' in host
      ? await host.acquire(scope('acquire'))
      : host.context;

    phase = 'execute';
    const input = createInput(context);

    if (serve) {
      const completion = serve(input, scope('execute'));

      if (typeof completion?.then !== 'function' || await completion !== undefined) {
        throw new TypeError('Expected serve to return a promise resolving to undefined');
      }
    }
    else {
      const result = await handle(input);

      phase = 'render';
      if ('deliver' in host) {
        const attempt = await host.deliver(result);

        if (!attempt.ok) {
          outcome = attempt;
        }
      }
      else {
        outcome = { ok: true, result };
      }
    }
  }
  catch (error) {
    outcome = { ok: false, phase, error };
  }

  phase = 'cleanup';

  return release(cleanups, outcome);
}

/** Preserves the primary failure and phase when one or more cleanup callbacks fail. */
async function release(cleanups: Cleanup[], outcome: Outcome): Promise<Outcome> {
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
    return outcome;
  }

  if (!outcome.ok) {
    errors.unshift(outcome.error);
  }

  return {
    ok: false,
    phase: outcome.ok ? 'cleanup' : outcome.phase,
    error: errors.length === 1
      ? errors[0]
      : new AggregateError(errors, 'Multiple failures during command and resource cleanup', {
        cause: errors[0]
      })
  };
}
