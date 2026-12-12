/**
 * Модуль управляет ресурсами одного подготовленного вызова. Он сохраняет их до завершения вывода и
 * освобождает в обратном порядке, включая случай частичного создания контекста.
 *
 * Способ открытия ресурсов определяет приложение. Разбор команды и вывод диагностики остаются за
 * пределами этого модуля.
 */

import type { TerminalOutputAttempt } from './app';

type Cleanup = () => void | Promise<void>;

/** Область регистрации освобождаемых ресурсов одного вызова команды. */
export type ResourceScope = {
  /**
   * Принимает функцию освобождения ресурса только во время создания контекста.
   * Терминал вызывает функции в обратном порядке регистрации.
   */
  defer(cleanup: Cleanup): void;
};

type Failure = {
  phase: 'acquire' | 'execute' | 'render' | 'write' | 'cleanup';
  error: unknown;
};

/**
 * Создаёт контекст, выполняет команду и дожидается вывода. При нескольких сбоях возвращает
 * AggregateError с первичной ошибкой в начале списка и сохраняет её фазу.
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
    /** Отклоняет поздние регистрации, чтобы список не менялся при освобождении ресурсов. */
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
