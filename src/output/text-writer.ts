/**
 * Coordinates synchronous and asynchronous writes with the sink's readiness for more data.
 *
 * For Node.js streams, the adapter tracks write acknowledgments, backpressure, closure and errors.
 * Other modules select the stream and produce the text.
 */

import { Writable } from 'node:stream';

/** A text sink that supports synchronous or asynchronous writes. */
export type TextWriter = {
  write(chunk: string): unknown | Promise<unknown>;
};

/** A minimal sink that can signal backpressure until a drain event. */
export type BackpressureTextSink = {
  write(chunk: string): unknown;
  /** Lets the writer wait for buffer space after write returns false. */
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
  once(event: TextSinkLifecycleEvent, listener: TextSinkLifecycleListener): unknown;
  off(event: TextSinkLifecycleEvent, listener: TextSinkLifecycleListener): unknown;
};

/**
 * Creates a writer for sequential use. For a Node.js Writable, it waits for each write callback
 * and, when necessary, the drain event. For other sinks, it awaits a returned promise. If write
 * returns false and the sink supports once, the writer waits for drain.
 *
 * Without event support, a false return value completes the write synchronously. If the sink
 * supports both once and off, an error or close event before drain rejects the write. Writes to
 * closed streams also fail.
 */
export function createBackpressureTextWriter(sink: BackpressureTextSink): TextWriter {
  return {
    /** Determines how to await completion from the sink type and the return value of write. */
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

/** Subscribes before calling write to catch synchronous errors and close events. */
function writeNodeStream(sink: Writable, chunk: string): Promise<void> {
  return new Promise((resolve, reject) => {
    let acknowledged = false;
    let drained = false;

    /** Removes only this write's listeners, preserving the application's listeners. */
    function cleanup(): void {
      sink.off('error', fail);
      sink.off('close', close);
      sink.off('finish', finish);
      sink.off('drain', drain);
    }

    /** Completes the write once it is acknowledged and the buffer is ready, in either order. */
    function complete(): void {
      if (acknowledged && drained) {
        cleanup();
        resolve();
      }
    }

    /** Rejects the write with the original error and removes the remaining listeners. */
    function fail(error: unknown): void {
      cleanup();
      reject(error);
    }

    /** Uses the stream's own error when available on premature closure. */
    function close(): void {
      fail(sink.errored ?? new Error('Writable sink closed before write completed'));
    }

    /** Marks the buffer ready. The write callback may still be pending. */
    function drain(): void {
      drained = true;
      complete();
    }

    /** Checks whether the stream acknowledged its final write before finishing. */
    function finish(): void {
      // After end(), a successful final write may never emit drain.
      if (acknowledged) {
        drain();
      }
      else {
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
          // Node.js calls the write callback before emitting error. Keep the listener until the
          // next turn in case the stream has no other error listeners.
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

/** Recognizes a thenable without requiring a particular Promise implementation. */
function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return (
    typeof value === 'object'
    && value !== null
    && 'then' in value
    && typeof value.then === 'function'
  );
}

/** Installs only a one-time drain listener on sinks that lack off. */
function waitForDrain(sink: DrainableBackpressureTextSink): Promise<void> {
  return new Promise((resolve) => {
    sink.once('drain', resolve);
  });
}

/** Checks that the sink supports event subscriptions before waiting for drain. */
function isDrainableBackpressureTextSink(
  sink: BackpressureTextSink
): sink is DrainableBackpressureTextSink {
  return typeof sink.once === 'function';
}

/** Waits for the first drain, error or close event and removes the remaining listeners. */
function waitForEventedDrain(sink: EventedBackpressureTextSink): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false;

    /** Removes listeners for all three events. */
    function cleanup(): void {
      sink.off('drain', handleDrain);
      sink.off('error', handleError);
      sink.off('close', handleClose);
    }

    /** Handles only the first event, even if removing a listener triggers another event. */
    function settle(action: () => void): void {
      if (settled) {
        return;
      }

      settled = true;
      cleanup();
      action();
    }

    /** Resumes output when the buffer has space. */
    function handleDrain(): void {
      settle(resolve);
    }

    /** Propagates the original sink error to the caller. */
    function handleError(error: unknown): void {
      settle(() => reject(error));
    }

    /** Stops waiting if the sink closes before drain. */
    function handleClose(): void {
      settle(() => reject(new Error('Writable sink closed before drain')));
    }

    sink.once('error', handleError);
    sink.once('close', handleClose);
    sink.once('drain', handleDrain);
  });
}

/** Waiting for several events requires a way to remove the listeners for the other events. */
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
