import { strict as assert } from 'node:assert';
import { describe, test } from 'node:test';
import { IcoreError } from '../errors/icore-error';
import {
  parseOptions,
  parseOptionsDetailed,
  parseOptionsSubsetDetailed,
  type ParseOptionsSubsetResult
} from './parser';
import type { InferOptions, InferProvidedOptions } from './schema';

describe('parseOptions', () => {
  test('parses string choices, boolean flags and number ranges', () => {
    type Options = InferOptions<typeof schema>;

    const minimumLimit = 1;
    const maximumLimit = 1_000;
    const requestedLimit = 100;
    const schema = {
      format: {
        type: 'string',
        choices: ['json', 'table'],
        default: 'table'
      },
      insecure: {
        type: 'boolean'
      },
      limit: {
        type: 'number',
        integer: true,
        min: minimumLimit,
        max: maximumLimit,
        required: true
      }
    } as const;

    const options: Options = parseOptions(schema, {
      insecure: true,
      limit: String(requestedLimit)
    });

    assert.deepStrictEqual(options, {
      format: 'table',
      insecure: true,
      limit: requestedLimit
    });
  });

  test('throws machine-readable errors for unknown options', () => {
    assert.throws(
      () => parseOptions({}, {
        unknown: 'value'
      }),
      (error) => {
        assert.ok(error instanceof IcoreError);
        assert.strictEqual(error.code, 'UNEXPECTED_ARGUMENT');
        assert.strictEqual(error.message, 'Unexpected argument \'--unknown\'');
        assert.deepStrictEqual(error.details, {
          reason: 'unknown-option',
          argument: '--unknown',
          option: 'unknown'
        });

        return true;
      }
    );
  });

  test('throws machine-readable errors for missing required options', () => {
    assert.throws(
      () => parseOptions({
        token: {
          type: 'string',
          required: true
        }
      }, {}),
      (error) => {
        assert.ok(error instanceof IcoreError);
        assert.strictEqual(error.code, 'EXPECTED_REQUIRED_ARGUMENT');
        assert.strictEqual(error.message, 'Expected required argument \'--token\'');
        assert.deepStrictEqual(error.details, {
          reason: 'option',
          argument: '--token',
          option: 'token'
        });

        return true;
      }
    );
  });

  test('throws machine-readable errors for invalid option types', () => {
    assert.throws(
      () => parseOptions({
        limit: {
          type: 'number'
        }
      }, {
        limit: 'many'
      }),
      (error) => {
        assert.ok(error instanceof IcoreError);
        assert.strictEqual(error.code, 'INVALID_OPTION_TYPE');
        assert.strictEqual(error.message, 'Expected \'--limit\' as number');
        assert.deepStrictEqual(error.details, {
          argument: '--limit',
          option: 'limit',
          expected: 'number',
          value: 'many'
        });

        return true;
      }
    );
  });

  test('throws machine-readable errors for invalid option choices', () => {
    assert.throws(
      () => parseOptions({
        format: {
          type: 'string',
          choices: ['json']
        }
      } as const, {
        format: 'xml'
      }),
      (error) => {
        assert.ok(error instanceof IcoreError);
        assert.strictEqual(error.code, 'INVALID_OPTION_CHOICE');
        assert.strictEqual(error.message, 'Expected \'--format\' as one of: json');
        assert.deepStrictEqual(error.details, {
          argument: '--format',
          option: 'format',
          choices: ['json'],
          value: 'xml'
        });

        return true;
      }
    );
  });

  test('supports flag-only boolean options', () => {
    const schema = {
      uppercase: {
        type: 'boolean',
        default: false,
        syntax: 'flag'
      }
    } as const;

    assert.deepStrictEqual(parseOptions(schema, {}), {
      uppercase: false
    });

    assert.deepStrictEqual(parseOptions(schema, {
      uppercase: true
    }), {
      uppercase: true
    });

    for (const value of [
      'true',
      'false',
      false
    ]) {
      assert.throws(
        () => parseOptions(schema, {
          uppercase: value
        }),
        /Expected '--uppercase' as boolean flag/
      );
    }
  });

  test('rejects invalid explicit boolean values', () => {
    for (const value of [
      'true',
      'false',
      '1',
      '0',
      'yes',
      'no',
      'on',
      'off'
    ]) {
      assert.throws(
        () => parseOptions({
          insecure: {
            type: 'boolean'
          }
        }, {
          insecure: value
        }),
        /Expected '--insecure' as boolean flag/
      );
    }
  });

  test('accepts the inclusive upper bound and reports larger arguments', () => {
    const schema = { count: { type: 'number', max: 10 } } as const;

    assert.equal(parseOptions(schema, { count: '10' }).count, 10);
    assert.throws(() => parseOptions(schema, { count: '11' }), (error) => {
      assert.ok(IcoreError.is(error, 'INVALID_OPTION_TYPE'));
      assert.deepEqual(error.details, {
        argument: '--count',
        option: 'count',
        expected: 'maximum',
        max: 10,
        value: 11
      });

      return true;
    });
  });

  test('treats a default above the maximum as a definition error', () => {
    const schema = { count: { type: 'number', max: 10, default: 11 } } as const;

    assert.throws(() => parseOptions(schema, {}), (error) => {
      assert.ok(IcoreError.is(error, 'INVALID_OPTION_DEFAULT'));
      assert.equal(error.category, 'definition');
      assert.deepEqual(error.details, {
        argument: '--count',
        option: 'count',
        expected: 'maximum',
        max: 10,
        value: 11
      });

      return true;
    });
  });

  test('rejects non-integer numbers', () => {
    assert.throws(
      () => parseOptions({
        depth: {
          type: 'number',
          integer: true
        }
      }, { depth: '1.5' }),
      /Expected '--depth' as a safe integer/
    );
  });

  test('checks both safe range and the original decimal fraction for integers', () => {
    const schema = { count: { type: 'number', integer: true } } as const;

    for (const count of [
      '0.99999999999999999', '-1.0000000000000001', '9007199254740991.1',
      '9007199254740992', '9007199254740993', '-9007199254740992',
      `0.${'0'.repeat(400)}1`
    ]) {
      assert.throws(() => parseOptions(schema, { count }), (error) => {
        assert.ok(IcoreError.is(error, 'INVALID_OPTION_TYPE'));
        assert.equal(error.details.expected, 'integer');
        assert.equal(error.details.value, count);
        return true;
      });
    }

    for (const count of ['1.0', '-0.00', '9007199254740991', '-9007199254740991.0']) {
      assert.equal(parseOptions(schema, { count }).count, Number(count));
    }

    assert.throws(
      () => parseOptions({
        count: { ...schema.count, default: Number.MAX_SAFE_INTEGER + 1 }
      }, {}),
      (error) => IcoreError.is(error, 'INVALID_OPTION_DEFAULT')
        && error.details.expected === 'integer'
    );
  });

  test('rejects numbers below the minimum', () => {
    const minimumDepth = 1;
    const belowMinimumDepth = 0;

    assert.throws(
      () => parseOptions({
        depth: {
          type: 'number',
          min: minimumDepth
        }
      }, { depth: String(belowMinimumDepth) }),
      new RegExp(`Expected '--depth' to be greater than or equal to ${minimumDepth}`)
    );
  });

  test('throws machine-readable invalid default errors', () => {
    const minimumLimit = 1;
    const invalidDefaultLimit = 0;
    const scenarios = [
      {
        run: () => parseOptions({
          name: {
            type: 'string',
            default: ''
          }
        }, {}),
        message: 'Expected default for \'--name\' as string',
        details: {
          argument: '--name',
          option: 'name',
          expected: 'string',
          value: ''
        }
      },
      {
        run: () => parseOptions({
          format: {
            type: 'string',
            choices: ['json', 'table'],
            default: 'xml'
          }
        } as const, {}),
        message: 'Expected \'--format\' as one of: json, table',
        details: {
          argument: '--format',
          option: 'format',
          expected: 'choice',
          choices: ['json', 'table'],
          value: 'xml'
        }
      },
      {
        run: () => parseOptions({
          limit: {
            type: 'number',
            integer: true,
            min: minimumLimit,
            default: invalidDefaultLimit
          }
        } as const, {}),
        message: `Expected '--limit' to be greater than or equal to ${minimumLimit}`,
        details: {
          argument: '--limit',
          option: 'limit',
          expected: 'minimum',
          min: minimumLimit,
          value: invalidDefaultLimit
        }
      }
    ];

    for (const scenario of scenarios) {
      assert.throws(
        scenario.run,
        (error) => {
          assert.ok(error instanceof IcoreError);
          assert.strictEqual(error.code, 'INVALID_OPTION_DEFAULT');
          assert.strictEqual(error.message, scenario.message);
          assert.deepStrictEqual(error.details, scenario.details);

          return true;
        }
      );
    }
  });

  test('rejects empty explicit option values', () => {
    assert.throws(
      () => parseOptions({
        name: {
          type: 'string'
        }
      }, {
        name: ''
      }),
      /Expected '--name' as string/
    );

    assert.throws(
      () => parseOptions({
        limit: {
          type: 'number'
        }
      }, {
        limit: ''
      }),
      /Expected '--limit' as number/
    );

    assert.throws(
      () => parseOptions({
        insecure: {
          type: 'boolean'
        }
      }, {
        insecure: ''
      }),
      /Expected '--insecure' as boolean flag/
    );
  });
});

describe('parseOptionsDetailed', () => {
  const schema = {
    tag: { type: 'string', multiple: true, choices: ['one', 'two'] },
    id: { type: 'number', multiple: true, integer: true, min: 1, max: 10, default: [2, 3] }
  } as const;

  test('rejects repeatable booleans even without an explicit value', () => {
    const invalid = { all: { type: 'boolean', multiple: true } } as const;

    // @ts-expect-error Direct validation also rejects invalid JavaScript declarations.
    assert.throws(() => parseOptionsDetailed(invalid, {}), /Boolean option '--all'/);
  });

  test('distinguishes absence, defaults and a single explicit value for repeatable options', () => {
    const absent = parseOptionsDetailed(schema, {});
    const supplied = parseOptionsDetailed(schema, { tag: 'one', id: ['2'] });
    const tags: readonly ('one' | 'two')[] | undefined = supplied.options.tag;
    const ids: readonly number[] = supplied.options.id;

    assert.deepEqual(absent, {
      options: { tag: undefined, id: [2, 3] },
      provided: { tag: false, id: false }
    });
    assert.deepEqual(tags, ['one']);
    assert.deepEqual(ids, [2]);
    assert.deepEqual(supplied.provided, { tag: true, id: true });
    assert.ok(Object.isFrozen(absent.options.id));
    assert.ok(Object.isFrozen(tags));
    assert.ok(Object.isFrozen(ids));
  });

  test('preserves order and duplicate values without retaining caller-owned lists', () => {
    const tags = ['one', 'two', 'one'];
    const parsed = parseOptions(schema, { tag: tags, id: ['3', '1', '3'] });

    tags.pop();
    assert.deepEqual(parsed.tag, ['one', 'two', 'one']);
    assert.deepEqual(parsed.id, [3, 1, 3]);
    assert.equal(Reflect.set(parsed.id, 0, 4), false);
  });

  test('requires an occurrence unless the schema supplies a default', () => {
    const required = { tag: { ...schema.tag, required: true } } as const;
    const tags: readonly ('one' | 'two')[] = parseOptions(required, { tag: ['one'] }).tag;

    assert.deepEqual(tags, ['one']);
    assert.throws(() => parseOptions(required, {}), { code: 'EXPECTED_REQUIRED_ARGUMENT' });
    assert.throws(() => parseOptions(required, { tag: [] }), (error) =>
      IcoreError.is(error, 'INVALID_OPTION_TYPE') && error.details.expected === 'nonempty array');
    assert.deepEqual(parseOptionsDetailed({ tag: { ...required.tag, default: [] } }, {}), {
      options: { tag: [] },
      provided: { tag: false }
    });
  });

  test('validates each occurrence and reports the rejected value', () => {
    for (const value of ['0', '11', '1.5', '1.00000000000000001', '1e2', '', true]) {
      assert.throws(() => parseOptions(schema, { id: ['2', value] }), (error) =>
        IcoreError.is(error, 'INVALID_OPTION_TYPE') && error.details.option === 'id');
    }

    assert.throws(() => parseOptions(schema, { tag: ['one', 'other'] }), (error) =>
      IcoreError.is(error, 'INVALID_OPTION_CHOICE') && error.details.value === 'other');
    assert.throws(() => parseOptions(schema, { tag: ['one', ' '] }), {
      code: 'INVALID_OPTION_TYPE'
    });

    const sparse = ['one'];

    sparse.length = 2;
    assert.throws(() => parseOptions(schema, { tag: sparse }), { code: 'INVALID_OPTION_TYPE' });
  });

  test('checks each default and rejects a scalar default for a repeatable option', () => {
    for (const option of [
      { ...schema.tag, default: ['one', 'other'] },
      { ...schema.tag, default: ['one', ''] },
      { ...schema.id, default: [1, 11] },
      { ...schema.id, default: [1, 1.5] }
    ]) {
      assert.throws(() => parseOptions({ key: option }, {}), (error) =>
        IcoreError.is(error, 'INVALID_OPTION_DEFAULT') && error.category === 'definition');
    }

    // @ts-expect-error JavaScript callers can pass a scalar default to a repeatable option.
    assert.throws(() => parseOptions({ tag: { ...schema.tag, default: 'one' } }, {}), (error) =>
      IcoreError.is(error, 'INVALID_OPTION_DEFAULT') && error.details.expected === 'array');
  });

  test('rejects lists supplied to scalar options', () => {
    for (const key of [{ type: 'string' }, { type: 'number' }, { type: 'boolean' }] as const) {
      assert.throws(() => parseOptions({ key }, { key: ['1'] }), {
        code: 'INVALID_OPTION_TYPE'
      });
    }
  });

  test('returns parsed options and user-provided metadata', () => {
    type Options = InferOptions<typeof schema>;
    type Provided = InferProvidedOptions<typeof schema>;

    const schema = {
      token: {
        type: 'string',
        required: true
      },
      format: {
        type: 'string',
        choices: ['json', 'table'],
        default: 'table'
      },
      insecure: {
        type: 'boolean'
      }
    } as const;

    const result = parseOptionsDetailed(schema, {
      token: 'secret',
      insecure: true
    });
    const options: Options = result.options;
    const provided: Provided = result.provided;

    assert.deepStrictEqual(options, {
      token: 'secret',
      format: 'table',
      insecure: true
    });
    assert.deepStrictEqual(provided, {
      token: true,
      format: false,
      insecure: true
    });
  });

  test('preserves option names that match object prototype keys', () => {
    const schema = {
      ['__proto__']: {
        type: 'string'
      }
    } as const;
    const result = parseOptionsDetailed(schema, {
      ['__proto__']: 'value'
    });

    assert.deepStrictEqual(result, {
      options: {
        ['__proto__']: 'value'
      },
      provided: {
        ['__proto__']: true
      }
    });
    assert.strictEqual(Object.getPrototypeOf(result.options), Object.prototype);
    assert.strictEqual(Object.getPrototypeOf(result.provided), Object.prototype);
    assert.deepStrictEqual(parseOptionsDetailed(schema, {}), {
      options: {
        ['__proto__']: undefined
      },
      provided: {
        ['__proto__']: false
      }
    });
  });
});

describe('parseOptionsSubsetDetailed', () => {
  test('preserves unvalidated lists for a later subset', () => {
    const result = parseOptionsSubsetDetailed({ tag: { type: 'string', multiple: true } }, {
      tag: ['two', 'one'],
      id: ['3', '1']
    });
    const parsed = parseOptions({ id: { type: 'number', multiple: true } }, result.rest);

    assert.deepEqual(result.options.tag, ['two', 'one']);
    assert.deepEqual(result.rest, { id: ['3', '1'] });
    assert.deepEqual(parsed.id, [3, 1]);
  });

  test('validates known options and returns untouched rest options', () => {
    const schema = {
      help: {
        type: 'boolean'
      },
      version: {
        type: 'boolean',
        default: false
      }
    } as const;

    const result: ParseOptionsSubsetResult<typeof schema> = parseOptionsSubsetDetailed(schema, {
      help: true,
      format: 'json',
      limit: '10'
    });
    const help: boolean | undefined = result.options.help;
    const version: boolean = result.options.version;

    assert.strictEqual(help, true);
    assert.strictEqual(version, false);
    assert.deepStrictEqual(result, {
      options: {
        help: true,
        version: false
      },
      provided: {
        help: true,
        version: false
      },
      rest: {
        format: 'json',
        limit: '10'
      }
    });
  });

  test('does not reject unknown options outside the subset schema', () => {
    assert.deepStrictEqual(
      parseOptionsSubsetDetailed({}, {
        format: 'json',
        verbose: true
      }),
      {
        options: {},
        provided: {},
        rest: {
          format: 'json',
          verbose: true
        }
      }
    );
  });

  test('preserves unknown option names that match object prototype keys', () => {
    const result = parseOptionsSubsetDetailed({}, {
      ['__proto__']: 'value'
    });

    assert.deepStrictEqual(result.rest, {
      ['__proto__']: 'value'
    });
    assert.strictEqual(Object.getPrototypeOf(result.rest), Object.prototype);
  });

  test('rejects invalid known subset options', () => {
    assert.throws(
      () => parseOptionsSubsetDetailed({
        help: {
          type: 'boolean'
        }
      }, {
        help: 'yes',
        format: 'json'
      }),
      /Expected '--help' as boolean flag/
    );
  });
});
