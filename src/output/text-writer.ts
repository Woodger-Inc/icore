/**
 * The text writer module adapts writable text sinks to backpressure-aware
 * writer contracts.
 *
 * Allowed here:
 * - the minimal text writer contract;
 * - promise-returning sink support;
 * - Node-style backpressure and writable lifecycle handling;
 *
 * This file must not contain stdout/stderr selection or command semantics.
 */

import { Writable } from 'node:stream';

/** Minimal text destination with synchronous or asynchronous writes. */
export type TextWriter = {
  write(chunk: string): unknown | Promise<unknown>;
};

/**
 * Minimal writable stream shape accepted by icore output adapters.
 */
export type BackpressureTextSink = {
  write(chunk: string): unknown;
  /** Optional `drain` event hook. */
  once?(event: 'drain', listener: () => void): unknown;
};

type TextSinkLifecycleEvent = 'drain' | 'error' | 'close';
type TextSinkLifecycleListener = (() => void) | ((error: unknown) => void);

type DrainableBackpressureTextSink = BackpressureTextSink & {
  once(event: 'drain', listener: () => void): unknown;
};

type EventedBackpressureTextSink = BackpressureTextSink & {
  readonly destroyed?: boolean;
  readonly writableEnded?: boolean;
  once(
    event: TextSinkLifecycleEvent,
    listener: TextSinkLifecycleListener
  ): unknown;
  off(
    event: TextSinkLifecycleEvent,
    listener: TextSinkLifecycleListener
  ): unknown;
};

/**
 * Creates a text writer that preserves writable-stream backpressure.
 *
 * Node Writable streams must acknowledge each chunk and clear backpressure.
 * Promise-returning sinks are awaited. Other sinks returning `false` are
 * resumed after their next `drain` event when they expose a drain hook; without
 * that hook, `false` is treated as synchronous completion. EventEmitter-
 * compatible sinks reject when they emit `error` or `close` before draining.
 * Node-style sinks that are already destroyed or ended reject before writing.
 */
export function createBackpressureTextWriter(
  sink: BackpressureTextSink
): TextWriter {
  return {
    async write(chunk: string): Promise<void> {
      if (sink instanceof Writable) {
        if (sink.errored) {
          throw sink.errored;
        }

        if (!sink.writable || sink.destroyed || sink.writableEnded) {
          throw new Error('Writable sink closed before write');
        }

        await writeNodeStream(sink, chunk);
        return;
      }

      if (
        isEventedBackpressureTextSink(sink)
        && (sink.destroyed === true || sink.writableEnded === true)
      ) {
        throw new Error('Writable sink closed before write');
      }

      const writeResult = sink.write(chunk);

      if (isPromiseLike(writeResult)) {
        await writeResult;

        return;
      }

      if (writeResult !== false) {
        return;
      }

      if (!isDrainableBackpressureTextSink(sink)) {
        return;
      }

      if (isEventedBackpressureTextSink(sink)) {
        await waitForEventedDrain(sink);

        return;
      }

      await waitForDrain(sink);
    }
  };
}

function writeNodeStream(sink: Writable, chunk: string): Promise<void> {
  return new Promise((resolve, reject) => {
    let acknowledged = false;
    let drained = false;

    function cleanup(): void {
      sink.off('error', fail);
      sink.off('close', close);
      sink.off('finish', finish);
      sink.off('drain', drain);
    }

    function complete(): void {
      if (acknowledged && drained) {
        cleanup();
        resolve();
      }
    }

    function fail(error: unknown): void {
      cleanup();
      reject(error);
    }

    function close(): void {
      fail(sink.errored ?? new Error('Writable sink closed before write completed'));
    }

    function drain(): void {
      drained = true;
      complete();
    }

    function finish(): void {
      // end() suppresses drain even after a successful final write.
      if (acknowledged) {
        drain();
      } else {
        close();
      }
    }

    sink.once('error', fail);
    sink.once('close', close);
    sink.once('finish', finish);
    sink.once('drain', drain);

    try {
      const accepted = sink.write(chunk, (error) => {
        if (error) {
          // Node calls the callback before emitting error. Keep listening for
          // that event, including when the stream has no other listeners.
          setImmediate(() => fail(error));
          return;
        }

        acknowledged = true;
        complete();
      });

      if (accepted) {
        drain();
      }
    }
    catch (error) {
      fail(error);
    }
  });
}

function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return (
    typeof value === 'object'
    && value !== null
    && 'then' in value
    && typeof value.then === 'function'
  );
}

function waitForDrain(
  sink: DrainableBackpressureTextSink
): Promise<void> {
  return new Promise((resolve) => {
    sink.once('drain', resolve);
  });
}

function isDrainableBackpressureTextSink(
  sink: BackpressureTextSink
): sink is DrainableBackpressureTextSink {
  return typeof sink.once === 'function';
}

function waitForEventedDrain(
  sink: EventedBackpressureTextSink
): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false;

    function cleanup(): void {
      sink.off('drain', handleDrain);
      sink.off('error', handleError);
      sink.off('close', handleClose);
    }

    function settle(action: () => void): void {
      if (settled) {
        return;
      }

      settled = true;
      cleanup();
      action();
    }

    function handleDrain(): void {
      settle(resolve);
    }

    function handleError(error: unknown): void {
      settle(() => reject(error));
    }

    function handleClose(): void {
      settle(() => reject(new Error('Writable sink closed before drain')));
    }

    sink.once('error', handleError);
    sink.once('close', handleClose);
    sink.once('drain', handleDrain);
  });
}

function isEventedBackpressureTextSink(
  sink: BackpressureTextSink
): sink is EventedBackpressureTextSink {
  const candidate = sink as BackpressureTextSink & {
    off?: unknown;
  };

  return (
    typeof sink.once === 'function'
    && typeof candidate.off === 'function'
  );
}
