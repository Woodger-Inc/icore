import { strict as assert } from 'node:assert';
import { describe, test } from 'node:test';
import { CliUsageError, isUsageError } from './cli-usage-error';
import { IcoreError } from './icore-error';

class ForeignBrandedCliUsageError extends Error {
  constructor(message: string) {
    super(message);

    this.name = 'CliUsageError';
    Object.defineProperty(
      this,
      Symbol.for('icore.error.CliUsageError.v1'),
      {
        value: true
      }
    );
  }
}

// A second copy of the package uses the same brand and a different prototype.
function createForeignIcoreError(): Error {
  const error = Object.assign(new Error('Unknown command: missing'), {
    name: 'IcoreError',
    code: 'UNKNOWN_COMMAND',
    category: 'usage',
    details: { reason: 'unresolved', command: 'missing', positionals: ['missing'] }
  });

  return Object.defineProperty(error, Symbol.for('icore.error.IcoreError.v1'), { value: true });
}

describe('CliUsageError', () => {
  describe('.isUsageError', () => {
    test('recognizes application and icore usage errors', () => {
      const applicationError: unknown = new ForeignBrandedCliUsageError('Invalid date range');
      const icoreError: unknown = createForeignIcoreError();

      assert.ok(CliUsageError.isUsageError(applicationError));
      assert.equal(applicationError.message, 'Invalid date range');
      assert.ok(CliUsageError.isUsageError(icoreError));
      assert.equal(icoreError.message, 'Unknown command: missing');
      assert.equal(CliUsageError.isUsageError(new Error('failed')), false);
    });
  });

  test('preserves the standard Error contract', () => {
    const error = new CliUsageError('Invalid date range');

    assert.ok(error instanceof Error);
    assert.equal(error.name, 'CliUsageError');
    assert.equal(error.message, 'Invalid date range');
  });
});

describe('isUsageError', () => {
  test('recognizes branded errors from other physical copies', () => {
    const brandedError = new ForeignBrandedCliUsageError('Invalid date range');

    assert.equal(brandedError instanceof CliUsageError, false);
    assert.equal(isUsageError(brandedError), true);
  });

  test('recognizes branded icore errors from other copies', () => {
    const brandedError = createForeignIcoreError();

    assert.equal(brandedError instanceof IcoreError, false);
    assert.equal(isUsageError(brandedError), true);
  });

  test('recognizes application usage errors and narrows their type', () => {
    const error: unknown = new CliUsageError('Invalid date range');

    assert.ok(isUsageError(error));
    assert.equal(error.message, 'Invalid date range');
  });

  test('recognizes icore usage errors', () => {
    const error = new IcoreError(
      'UNKNOWN_COMMAND',
      'Unknown command: missing',
      {
        reason: 'unresolved',
        command: 'missing',
        positionals: ['missing']
      }
    );

    assert.equal(isUsageError(error), true);
  });

  test('rejects icore definition errors', () => {
    const error = new IcoreError(
      'DUPLICATE_COMMAND',
      'Duplicate command: status',
      {
        command: 'status'
      }
    );

    assert.equal(isUsageError(error), false);
  });

  test('rejects unrelated thrown values', () => {
    const renamedError = new Error('failed');

    renamedError.name = 'CliUsageError';

    assert.equal(isUsageError(new Error('failed')), false);
    assert.equal(isUsageError(renamedError), false);
    assert.equal(isUsageError('failed'), false);
  });
});
