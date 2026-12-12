/**
 * Модуль помечает ошибки прикладной проверки аргументов и распознаёт ошибки ввода из совместимых
 * копий пакета.
 *
 * Правила проверки, текст справки, вывод сообщений и выбор кода завершения остаются в приложении.
 */

import { isIcoreError, type AnyIcoreError } from './icore-error';

type IcoreUsageError = Extract<
  AnyIcoreError,
  { readonly category: 'usage' }
>;

const cliUsageErrorBrand = Symbol.for('icore.error.CliUsageError.v1');

/** Сообщает о нарушении прикладного правила при проверке аргументов команды. */
export class CliUsageError extends Error {
  /** Ставит общую метку для проверки из другой копии пакета. */
  constructor(message: string) {
    super(message);

    this.name = 'CliUsageError';
    Object.defineProperty(this, cliUsageErrorBrand, {
      value: true
    });
    Object.setPrototypeOf(this, new.target.prototype);
  }

  /** Распознаёт ошибки ввода как приложения, так и механизма команд. */
  static isUsageError(error: unknown): error is CliUsageError | IcoreUsageError {
    return CliUsageError.isCliUsageError(error)
      || (isIcoreError(error) && error.category === 'usage');
  }

  /**
   * Проверяет класс или собственную метку и безопасно отклоняет объекты с недоступными свойствами.
   */
  private static isCliUsageError(error: unknown): error is CliUsageError {
    try {
      if (!(error instanceof Error)) {
        return false;
      }

      if (error instanceof CliUsageError) {
        return true;
      }

      if (
        CliUsageError.ownsProperty(error, cliUsageErrorBrand)
        && Reflect.get(error, cliUsageErrorBrand) === true
      ) {
        return true;
      }

      return false;
    }
    catch {
      return false;
    }
  }

  /** Унаследованная метка не подтверждает происхождение ошибки. */
  private static ownsProperty(value: object, key: PropertyKey): boolean {
    return Object.hasOwn(value, key);
  }
}

/** Распознаёт ошибки ввода из совместимых копий пакета в одной среде JavaScript. */
export function isUsageError(error: unknown): error is CliUsageError | IcoreUsageError {
  return CliUsageError.isUsageError(error);
}
