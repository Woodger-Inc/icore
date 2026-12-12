/**
 * Модуль подключает потоки Node.js к механизму записи текста.
 *
 * Выбор системного потока остаётся здесь, ожидание записи выполняет адаптер, а содержимое текста
 * определяет приложение.
 */

import {
  createBackpressureTextWriter,
  type BackpressureTextSink,
  type TextWriter
} from './text-writer';

/** Создаёт адаптер для переданного канала или стандартного вывода процесса. */
export function createStdoutWriter(stdout: BackpressureTextSink = process.stdout): TextWriter {
  return createBackpressureTextWriter(stdout);
}

/** Создаёт адаптер для переданного канала или стандартного потока ошибок процесса. */
export function createStderrWriter(stderr: BackpressureTextSink = process.stderr): TextWriter {
  return createBackpressureTextWriter(stderr);
}
