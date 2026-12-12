/**
 * Connects Node.js streams to the text writer.
 *
 * This module selects the process stream. The adapter waits for writes to complete and the
 * application supplies the text.
 */

import {
  createBackpressureTextWriter,
  type BackpressureTextSink,
  type TextWriter
} from './text-writer';

/** Creates a writer for the supplied sink or process.stdout. */
export function createStdoutWriter(stdout: BackpressureTextSink = process.stdout): TextWriter {
  return createBackpressureTextWriter(stdout);
}

/** Creates a writer for the supplied sink or process.stderr. */
export function createStderrWriter(stderr: BackpressureTextSink = process.stderr): TextWriter {
  return createBackpressureTextWriter(stderr);
}
