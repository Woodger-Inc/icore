/**
 * Адаптер записи текста согласует завершение синхронных и асинхронных операций с готовностью
 * приёмника к следующей записи.
 *
 * Для потоков Node.js он отслеживает подтверждение записи, освобождение буфера, закрытие и ошибки.
 * Выбор потока и формирование текста выполняют другие модули.
 */

import { Writable } from 'node:stream';

/** Приёмник текста с синхронной или асинхронной записью. */
export type TextWriter = {
  write(chunk: string): unknown | Promise<unknown>;
};

/** Минимальный интерфейс приёмника, который может приостановить запись до события drain. */
export type BackpressureTextSink = {
  write(chunk: string): unknown;
  /** Позволяет дождаться свободного места в буфере после возврата false. */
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
 * Создаёт адаптер для последовательной записи текста. Для Writable он ждёт подтверждения каждой
 * записи и при необходимости события drain. Для остальных приёмников дожидается возвращённого
 * Promise или события drain при возврате false и наличии метода once.
 *
 * Если подписка недоступна, возврат false завершает запись синхронно. При наличии once и off ошибка
 * или закрытие до drain прерывают ожидание. Уже закрытые потоки отклоняют запись.
 */
export function createBackpressureTextWriter(sink: BackpressureTextSink): TextWriter {
  return {
    /** Выбирает протокол подтверждения по типу приёмника и возвращаемому значению write. */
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

/** Подписывается на события до вызова write, чтобы не потерять синхронную ошибку или закрытие. */
function writeNodeStream(sink: Writable, chunk: string): Promise<void> {
  return new Promise((resolve, reject) => {
    let acknowledged = false;
    let drained = false;

    /** Снимает только подписки текущей записи, сохраняя слушателей приложения. */
    function cleanup(): void {
      sink.off('error', fail);
      sink.off('close', close);
      sink.off('finish', finish);
      sink.off('drain', drain);
    }

    /** Завершает запись после подтверждения и освобождения буфера независимо от порядка событий. */
    function complete(): void {
      if (acknowledged && drained) {
        cleanup();
        resolve();
      }
    }

    /** Отклоняет запись с исходной ошибкой и снимает оставшиеся подписки. */
    function fail(error: unknown): void {
      cleanup();
      reject(error);
    }

    /** При преждевременном закрытии предпочитает ошибку самого потока. */
    function close(): void {
      fail(sink.errored ?? new Error('Writable sink closed before write completed'));
    }

    /** Отмечает готовность буфера. Подтверждение записи может прийти позже. */
    function drain(): void {
      drained = true;
      complete();
    }

    /** При завершении потока отличает успешную последнюю запись от неподтверждённой. */
    function finish(): void {
      // После end() событие drain может не прийти даже при успешной последней записи.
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
          // Node.js вызывает обработчик записи до события error. Оставляем подписку до следующего
          // такта, даже если у потока нет других слушателей.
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

/** Распознаёт асинхронный результат без требования общей реализации Promise. */
function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return (
    typeof value === 'object'
    && value !== null
    && 'then' in value
    && typeof value.then === 'function'
  );
}

/** Для приёмника без off устанавливает только одноразовый обработчик готовности. */
function waitForDrain(sink: DrainableBackpressureTextSink): Promise<void> {
  return new Promise((resolve) => {
    sink.once('drain', resolve);
  });
}

/** Проверяет наличие подписки перед ожиданием освобождения буфера. */
function isDrainableBackpressureTextSink(
  sink: BackpressureTextSink
): sink is DrainableBackpressureTextSink {
  return typeof sink.once === 'function';
}

/** Ожидает первое из событий готовности, ошибки и закрытия без остаточных подписок. */
function waitForEventedDrain(sink: EventedBackpressureTextSink): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false;

    /** Освобождает обработчики всех трёх конкурирующих событий. */
    function cleanup(): void {
      sink.off('drain', handleDrain);
      sink.off('error', handleError);
      sink.off('close', handleClose);
    }

    /** Учитывает только первое событие, даже при повторном входе во время отписки. */
    function settle(action: () => void): void {
      if (settled) {
        return;
      }

      settled = true;
      cleanup();
      action();
    }

    /** Разрешает продолжить вывод после освобождения буфера. */
    function handleDrain(): void {
      settle(resolve);
    }

    /** Передаёт вызывающему коду исходную ошибку приёмника. */
    function handleError(error: unknown): void {
      settle(() => reject(error));
    }

    /** Прерывает ожидание, если приёмник закрылся до освобождения буфера. */
    function handleClose(): void {
      settle(() => reject(new Error('Writable sink closed before drain')));
    }

    sink.once('error', handleError);
    sink.once('close', handleClose);
    sink.once('drain', handleDrain);
  });
}

/** Для конкурирующих подписок необходима возможность удалить слушатели остальных событий. */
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
