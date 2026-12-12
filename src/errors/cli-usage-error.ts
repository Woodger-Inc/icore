/**
 * Marks errors from application argument checks and recognizes usage errors across compatible
 * copies of the package.
 *
 * The application controls validation rules, help text, diagnostics and exit codes.
 */

import { isIcoreError, type AnyIcoreError } from './icore-error';

type IcoreUsageError = Extract<
  AnyIcoreError,
  { readonly category: 'usage' }
>;

const cliUsageErrorBrand = Symbol.for('icore.error.CliUsageError.v1');

/** Reports a command argument that violates an application rule. */
export class CliUsageError extends Error {
  /** Adds a shared brand so other copies of the package can recognize the error. */
  constructor(message: string) {
    super(message);

    this.name = 'CliUsageError';
    Object.defineProperty(this, cliUsageErrorBrand, {
      value: true
    });
    Object.setPrototypeOf(this, new.target.prototype);
  }

  /** Recognizes usage errors from the application and the command layer. */
  static isUsageError(error: unknown): error is CliUsageError | IcoreUsageError {
    return CliUsageError.isCliUsageError(error)
      || (isIcoreError(error) && error.category === 'usage');
  }

  /** Checks the class or the instance's own brand. Returns false if property access throws. */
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

  /** An inherited brand cannot establish error identity. */
  private static ownsProperty(value: object, key: PropertyKey): boolean {
    return Object.hasOwn(value, key);
  }
}

/** Recognizes usage errors from compatible copies of the package in the same JavaScript realm. */
export function isUsageError(error: unknown): error is CliUsageError | IcoreUsageError {
  return CliUsageError.isUsageError(error);
}
