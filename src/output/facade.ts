/**
 * Модуль создаёт каналы стандартного вывода и диагностики. Запись результата идёт в stdout, запись
 * ошибки в stderr.
 *
 * Форматирование, выбор сообщений и обработка команд остаются в вызывающем коде.
 */

import { createStderrWriter, createStdoutWriter } from './node-writer';
import type { BackpressureTextSink, TextWriter } from './text-writer';

/** Операции вывода с прямым доступом к обоим каналам. */
export type Output = {
  /** Передаёт текст в stdout без добавления перевода строки. */
  write(chunk: string): unknown | Promise<unknown>;
  /** Передаёт сообщение в stderr независимо от основного вывода. */
  error(chunk: string): unknown | Promise<unknown>;
  stdout: TextWriter;
  stderr: TextWriter;
};

/** Неуказанные каналы используют соответствующие потоки процесса. */
export type OutputOptions = {
  stdout?: BackpressureTextSink;
  stderr?: BackpressureTextSink;
};

/**
 * Связывает вывод результата и диагностики с отдельными приёмниками. Ожидайте завершения каждой
 * записи перед следующей.
 */
export function createOutput(options: OutputOptions = {}): Output {
  const stdout = createStdoutWriter(options.stdout);
  const stderr = createStderrWriter(options.stderr);

  return {
    /** Позволяет дождаться завершения записи в stdout. */
    write(chunk) {
      return stdout.write(chunk);
    },
    /** Передаёт ошибку в отдельный канал и сохраняет отказ записи в stderr. */
    error(chunk) {
      return stderr.write(chunk);
    },
    stdout,
    stderr
  };
}
