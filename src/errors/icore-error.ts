/**
 * Defines CLI error codes, categories and required details. The constructor and type guards
 * validate details against the code, even for errors from another copy of the package.
 *
 * The calling modules parse arguments, validate option values and resolve commands.
 */

type OptionIdentityDetails = {
  argument: string;
  option: string;
};

type UnknownCommandDetails =
  | {
    reason: 'unresolved';
    command: string;
    positionals: readonly string[];
  }
  | {
    reason: 'path-mismatch';
    command: string;
    path: readonly string[];
    positionals: readonly string[];
  };

type UnexpectedArgumentDetails =
  | {
    reason: 'malformed-option';
    argument: string;
  }
  | {
    reason: 'unknown-option';
    argument: string;
    option: string;
  }
  | {
    reason: 'option-before-command';
    argument: string;
  };

type ExpectedRequiredArgumentDetails =
  | {
    reason: 'option';
    argument: string;
    option: string;
  }
  | {
    reason: 'positional';
    argument: string;
    positional: string;
  };

type InvalidOptionTypeDetails = OptionIdentityDetails & (
  | {
    expected: 'string' | 'boolean flag' | 'number' | 'nonempty array';
    value: unknown;
  }
  | {
    expected: 'integer';
    value: string | number;
  }
  | {
    expected: 'minimum';
    min: number;
    value: number;
  }
  | {
    expected: 'maximum';
    max: number;
    value: number;
  }
);

type InvalidOptionDefaultDetails = OptionIdentityDetails & (
  | {
    expected: 'string' | 'boolean' | 'number' | 'array';
    value: unknown;
  }
  | {
    expected: 'integer';
    value: number;
  }
  | {
    expected: 'minimum';
    min: number;
    value: number;
  }
  | {
    expected: 'maximum';
    max: number;
    value: number;
  }
  | {
    expected: 'choice';
    choices: readonly (string | number)[];
    value: string | number;
  }
);

/** Maps each error code to its required details. */
export type IcoreErrorDetailsMap = {
  UNKNOWN_COMMAND: UnknownCommandDetails;
  UNEXPECTED_ARGUMENT: UnexpectedArgumentDetails;
  DUPLICATE_ARGUMENT: OptionIdentityDetails;
  EXPECTED_REQUIRED_ARGUMENT: ExpectedRequiredArgumentDetails;
  INVALID_OPTION_TYPE: InvalidOptionTypeDetails;
  INVALID_OPTION_CHOICE: OptionIdentityDetails & {
    choices: readonly (string | number)[];
    value: string | number;
  };
  UNEXPECTED_POSITIONAL: {
    command: string;
    positional: string;
    positionals: readonly string[];
    matchedPath?: readonly string[];
  };
  INVALID_OPTION_ALIAS: OptionIdentityDetails & {
    alias: unknown;
  };
  DUPLICATE_ALIAS: {
    argument: string;
    alias: string;
  };
  INVALID_OPTION_DEFAULT: InvalidOptionDefaultDetails;
  DUPLICATE_COMMAND: {
    command: string;
  };
};

/** A stable code that applications can handle without parsing the message. */
export type IcoreErrorCode = keyof IcoreErrorDetailsMap;

/** The detail fields associated with the selected error code. */
export type IcoreErrorDetails<TCode extends IcoreErrorCode> =
  Readonly<IcoreErrorDetailsMap[TCode]>;

/** Distinguishes usage errors from errors in command or option definitions. */
export type IcoreErrorCategory = 'usage' | 'definition';

type DetailsRecord = Readonly<Record<string, unknown>>;

/** Narrowing this union by code also narrows the type of the error details. */
export type AnyIcoreError = {
  [TCode in IcoreErrorCode]: IcoreError<TCode>;
}[IcoreErrorCode];

const icoreErrorCategoryByCode = {
  UNKNOWN_COMMAND: 'usage',
  UNEXPECTED_ARGUMENT: 'usage',
  DUPLICATE_ARGUMENT: 'usage',
  EXPECTED_REQUIRED_ARGUMENT: 'usage',
  INVALID_OPTION_TYPE: 'usage',
  INVALID_OPTION_CHOICE: 'usage',
  UNEXPECTED_POSITIONAL: 'usage',
  INVALID_OPTION_ALIAS: 'definition',
  DUPLICATE_ALIAS: 'definition',
  INVALID_OPTION_DEFAULT: 'definition',
  DUPLICATE_COMMAND: 'definition'
} as const satisfies Record<IcoreErrorCode, IcoreErrorCategory>;

const icoreErrorBrand = Symbol.for('icore.error.IcoreError.v1');

type ErrorArguments<TCode extends IcoreErrorCode> = {
  [K in TCode]: [code: K, message: string, details: IcoreErrorDetails<K>]
}[TCode];

/** Reports failures in argument parsing, command resolution, option validation or schema setup. */
export class IcoreError<
  TCode extends IcoreErrorCode = IcoreErrorCode
> extends Error {
  /** Machine-readable error code. */
  readonly code: TCode;
  /** Category determined by the error code. */
  readonly category: typeof icoreErrorCategoryByCode[TCode];
  /** Structured details for programmatic error handling. */
  readonly details: IcoreErrorDetails<TCode>;

  /** Rejects unknown codes and mismatched details before applying the shared brand. */
  constructor(...args: ErrorArguments<TCode>) {
    const [code, message, details] = args;
    super(message);

    if (!IcoreError.isIcoreErrorCode(code) || !validDetails(code, details)) {
      throw new TypeError('Invalid icore error code or details');
    }

    this.name = 'IcoreError';
    this.code = code;
    this.category = icoreErrorCategoryByCode[code];
    this.details = details;
    Object.defineProperty(this, icoreErrorBrand, {
      value: true
    });
    Object.setPrototypeOf(this, new.target.prototype);
  }

  /** Checks the identity of the error and validates its details against the code. */
  static is(error: unknown): error is AnyIcoreError;
  /** Narrows the details to the variant for the specified code. */
  static is<TCode extends IcoreErrorCode>(error: unknown, code: TCode): error is IcoreError<TCode>;
  /** Returns false if reading properties on an unfamiliar object throws. */
  static is(error: unknown, code?: IcoreErrorCode): error is AnyIcoreError {
    try {
      if (!IcoreError.hasIcoreErrorIdentity(error)) {
        return false;
      }

      const errorCode = error['code'];

      if (
        !IcoreError.isIcoreErrorCode(errorCode)
        || (code !== undefined && errorCode !== code)
        || error['category'] !== icoreErrorCategoryByCode[errorCode]
      ) {
        return false;
      }

      return validDetails(errorCode, error['details']);
    }
    catch {
      return false;
    }
  }

  /** Recognizes errors from another package copy by the instance's own brand. */
  private static hasIcoreErrorIdentity(error: unknown): error is Error & DetailsRecord {
    if (!(error instanceof Error) || !IcoreError.isDetailsRecord(error)) {
      return false;
    }

    if (error instanceof IcoreError) {
      return true;
    }

    if (
      IcoreError.ownsProperty(error, icoreErrorBrand)
      && Reflect.get(error, icoreErrorBrand) === true
    ) {
      return true;
    }

    return false;
  }

  /** Accepts only codes with a defined category. */
  private static isIcoreErrorCode(value: unknown): value is IcoreErrorCode {
    return typeof value === 'string'
      && IcoreError.ownsProperty(icoreErrorCategoryByCode, value);
  }

  /** Requires an object with named fields and excludes arrays and null. */
  private static isDetailsRecord(value: unknown): value is DetailsRecord {
    return typeof value === 'object'
      && value !== null
      && !Array.isArray(value);
  }

  /** Checks that the brand or code is an own property of the object. */
  private static ownsProperty(value: object, key: PropertyKey): boolean {
    return Object.hasOwn(value, key);
  }
}

/** Recognizes compatible errors across copies of the package in the same JavaScript realm. */
export function isIcoreError(error: unknown): error is AnyIcoreError;
/** Checks the specified code and narrows the associated details. */
export function isIcoreError<TCode extends IcoreErrorCode>(
  error: unknown,
  code: TCode
): error is IcoreError<TCode>;
/** Keeps the full error union when the caller omits the code. */
export function isIcoreError(error: unknown, code?: IcoreErrorCode): error is AnyIcoreError {
  return code === undefined
    ? IcoreError.is(error)
    : IcoreError.is(error, code);
}

/** Accepts strings and numbers as choice values. */
function isScalar(value: unknown): value is number | string {
  return typeof value === 'number' || typeof value === 'string';
}

/** Checks the array and every element before narrowing the error type. */
function isList(value: unknown, accepts: (item: unknown) => boolean): boolean {
  if (!Array.isArray(value)) {
    return false;
  }

  // Array.every skips holes. Iteration also checks missing elements.
  for (const item of value as unknown[]) {
    if (!accepts(item)) {
      return false;
    }
  }

  return true;
}

/** Checks for a string without coercing the value. */
function isString(value: unknown): value is string {
  return typeof value === 'string';
}

/** Checks the required fields for the selected variant during construction and type narrowing. */
function validDetails(code: IcoreErrorCode, input: unknown): boolean {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return false;
  }

  const details = input as DetailsRecord;
  const { command, option, argument, reason, expected, value } = details;
  const identity = isString(argument) && isString(option);

  switch (code) {
    case 'UNKNOWN_COMMAND':
      return isString(command) && isList(details['positionals'], isString)
        && (reason === 'unresolved'
          || (reason === 'path-mismatch' && isList(details['path'], isString)));
    case 'UNEXPECTED_ARGUMENT':
      return isString(argument) && (
        reason === 'malformed-option' || reason === 'option-before-command'
        || (reason === 'unknown-option' && identity)
      );
    case 'DUPLICATE_ARGUMENT':
      return identity;
    case 'EXPECTED_REQUIRED_ARGUMENT':
      return (reason === 'option' && identity)
        || (reason === 'positional' && isString(argument) && isString(details['positional']));
    case 'UNEXPECTED_POSITIONAL':
      return isString(command) && isString(details['positional'])
        && isList(details['positionals'], isString)
        && (!('matchedPath' in details) || isList(details['matchedPath'], isString));
    case 'INVALID_OPTION_ALIAS':
      return identity && Object.hasOwn(details, 'alias');
    case 'DUPLICATE_ALIAS':
      return isString(argument) && isString(details['alias']);
    case 'DUPLICATE_COMMAND':
      return isString(command);
    case 'INVALID_OPTION_CHOICE':
      return identity && isScalar(value) && isList(details['choices'], isScalar);
    case 'INVALID_OPTION_TYPE':
    case 'INVALID_OPTION_DEFAULT': {
      if (!identity || !Object.hasOwn(details, 'value')) {
        return false;
      }

      const isDefault = code === 'INVALID_OPTION_DEFAULT';

      switch (expected) {
        case 'number':
        case 'string':
          return true;
        case 'array':
        case 'boolean':
          return isDefault;
        case 'nonempty array':
        case 'boolean flag':
          return !isDefault;
        case 'choice':
          return isDefault && isScalar(value) && isList(details['choices'], isScalar);
        case 'integer':
          return typeof value === 'number' || (!isDefault && isString(value));
        case 'minimum':
          return typeof value === 'number' && typeof details['min'] === 'number';
        case 'maximum':
          return typeof value === 'number' && typeof details['max'] === 'number';
        default:
          return false;
      }
    }
  }
}
