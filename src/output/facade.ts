/**
 * Routes results to stdout and diagnostics to stderr.
 *
 * The caller handles commands, chooses messages and formats the text.
 */

import { createStderrWriter, createStdoutWriter } from './node-writer';
import type { BackpressureTextSink, TextWriter } from './text-writer';

/** Output operations with direct access to both channels. */
export type Output = {
  /** Writes text to stdout without appending a newline. */
  write(chunk: string): unknown | Promise<unknown>;
  /** Writes a diagnostic to stderr independently of the main output. */
  error(chunk: string): unknown | Promise<unknown>;
  stdout: TextWriter;
  stderr: TextWriter;
};

/** Each omitted channel defaults to the corresponding process stream. */
export type OutputOptions = {
  stdout?: BackpressureTextSink;
  stderr?: BackpressureTextSink;
};

/**
 * Connects results and diagnostics to separate sinks. Await each write before starting the next.
 */
export function createOutput(options: OutputOptions = {}): Output {
  const stdout = createStdoutWriter(options.stdout);
  const stderr = createStderrWriter(options.stderr);

  return {
    /** Returns the writer's result so the caller can await the stdout write. */
    write(chunk) {
      return stdout.write(chunk);
    },
    /** Sends diagnostics to stderr and propagates write failures. */
    error(chunk) {
      return stderr.write(chunk);
    },
    stdout,
    stderr
  };
}
