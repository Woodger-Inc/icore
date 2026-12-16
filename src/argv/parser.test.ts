import { strict as assert } from 'node:assert';
import { describe, test } from 'node:test';
import { IcoreError } from '../errors/icore-error';
import { parseArgv } from './parser';

describe('parseArgv', () => {
  test('parses positionals and long options', () => {
    assert.deepStrictEqual(
      parseArgv([
        'users',
        'get-accounts',
        '--token',
        'secret',
        '--format=json',
        '--insecure'
      ]),
      {
        positionals: ['users', 'get-accounts'],
        options: {
          token: 'secret',
          format: 'json',
          insecure: true
        }
      }
    );
  });

  test('preserves option names that match object prototype keys', () => {
    const result = parseArgv([
      '--__proto__',
      'value'
    ], {
      ['__proto__']: {
        type: 'string'
      }
    });

    assert.deepStrictEqual(result, {
      positionals: [],
      options: {
        ['__proto__']: 'value'
      }
    });
    assert.strictEqual(Object.getPrototypeOf(result.options), Object.prototype);
  });

  test('does not treat inherited schema properties as option definitions', () => {
    assert.deepStrictEqual(
      parseArgv([
        '--constructor',
        '-value'
      ], {}),
      {
        positionals: ['-value'],
        options: {
          constructor: true
        }
      }
    );
  });

  test('rejects duplicated prototype-key options', () => {
    assert.throws(
      () => parseArgv(['--__proto__=first', '--__proto__=second']),
      /Unexpected duplicate argument '--__proto__'/
    );
  });

  test('throws machine-readable duplicate argument errors', () => {
    assert.throws(
      () => parseArgv(['--format', 'json', '--format', 'table']),
      (error) => {
        assert.ok(error instanceof IcoreError);
        assert.strictEqual(error.code, 'DUPLICATE_ARGUMENT');
        assert.strictEqual(error.message, 'Unexpected duplicate argument \'--format\'');
        assert.deepStrictEqual(error.details, {
          argument: '--format',
          option: 'format'
        });

        return true;
      }
    );
  });

  test('throws machine-readable malformed option errors', () => {
    assert.throws(
      () => parseArgv(['--=value']),
      (error) => {
        assert.ok(error instanceof IcoreError);
        assert.strictEqual(error.code, 'UNEXPECTED_ARGUMENT');
        assert.strictEqual(error.message, 'Unexpected argument \'--=value\'');
        assert.deepStrictEqual(error.details, {
          reason: 'malformed-option',
          argument: '--=value'
        });

        return true;
      }
    );
  });

  test('uses schema to keep boolean flags from consuming following positionals', () => {
    assert.deepStrictEqual(
      parseArgv([
        'users',
        'get-accounts',
        '--insecure',
        'extra'
      ], {
        insecure: {
          type: 'boolean'
        }
      }),
      {
        positionals: ['users', 'get-accounts', 'extra'],
        options: {
          insecure: true
        }
      }
    );
  });

  test('parses short boolean aliases from schema', () => {
    assert.deepStrictEqual(
      parseArgv([
        'users',
        'get-accounts',
        '-v'
      ], {
        verbose: {
          type: 'boolean',
          alias: 'v'
        }
      }),
      {
        positionals: ['users', 'get-accounts'],
        options: {
          verbose: true
        }
      }
    );
  });

  test('parses short string and number aliases with separate values', () => {
    assert.deepStrictEqual(
      parseArgv([
        'users',
        'get-accounts',
        '-n',
        'User',
        '-c',
        '10'
      ], {
        name: {
          type: 'string',
          alias: 'n'
        },
        count: {
          type: 'number',
          alias: 'c'
        }
      }),
      {
        positionals: ['users', 'get-accounts'],
        options: {
          name: 'User',
          count: '10'
        }
      }
    );
  });

  test('keeps boolean flags from consuming explicit false positionals', () => {
    assert.deepStrictEqual(
      parseArgv([
        'users',
        'get-accounts',
        '--insecure',
        'false'
      ], {
        insecure: {
          type: 'boolean'
        }
      }),
      {
        positionals: ['users', 'get-accounts', 'false'],
        options: {
          insecure: true
        }
      }
    );
  });

  test('keeps short boolean aliases from consuming explicit false positionals', () => {
    assert.deepStrictEqual(
      parseArgv([
        'users',
        'get-accounts',
        '-v',
        'false'
      ], {
        verbose: {
          type: 'boolean',
          alias: 'v'
        }
      }),
      {
        positionals: ['users', 'get-accounts', 'false'],
        options: {
          verbose: true
        }
      }
    );
  });

  test('keeps unknown and unsupported short arguments as positionals', () => {
    assert.deepStrictEqual(
      parseArgv([
        'users',
        'get-accounts',
        '-x',
        '-',
        '-n10',
        '-abc'
      ], {
        name: {
          type: 'string',
          alias: 'n'
        }
      }),
      {
        positionals: ['users', 'get-accounts', '-x', '-', '-n10', '-abc'],
        options: {}
      }
    );
  });

  describe('allowGroupedFlags', () => {
    const schema = {
      all: { type: 'boolean', alias: 'a' },
      brief: { type: 'boolean', alias: 'b', syntax: 'flag' },
      color: { type: 'boolean', alias: 'c' },
      tag: { type: 'string', alias: 't', multiple: true },
      limit: { type: 'number', alias: 'n' }
    } as const;
    const settings = { allowGroupedFlags: true };

    test('requires explicit opt-in even when all aliases are known', () => {
      assert.deepEqual(parseArgv(['-abc'], schema), { options: {}, positionals: ['-abc'] });
      assert.deepEqual(
        parseArgv(['-abc'], schema, settings),
        parseArgv(['-a', '-b', '-c'], schema)
      );
    });

    test('rejects non-boolean settings from JavaScript callers', () => {
      // @ts-expect-error A truthy string must not change how positional data is interpreted.
      assert.throws(() => parseArgv([], schema, { allowGroupedFlags: 'false' }), TypeError);
    });

    test('rejects an entire group with an unknown or value-taking alias', () => {
      for (const arg of ['-abx', '-Ab', '-at', '-na']) {
        assert.throws(() => parseArgv([arg], schema, settings), (error) =>
          IcoreError.is(error, 'UNEXPECTED_ARGUMENT') && error.details.argument === arg);
      }

      assert.throws(() => parseArgv(['-abx'], schema, settings), /Unknown flag '-x'/);
      assert.throws(() => parseArgv(['-at'], schema, settings), /'-t' requires a value/);
    });

    test('reports duplicates by canonical name across all flag spellings', () => {
      for (const args of [['-aa'], ['-ab', '-a'], ['--all', '-ab'], ['-ab', '--no-all']]) {
        assert.throws(() => parseArgv(args, schema, settings), (error) =>
          IcoreError.is(error, 'DUPLICATE_ARGUMENT') && error.details.option === 'all');
      }
    });

    test('preserves values, unsupported short forms and positionals after the delimiter', () => {
      const args = ['--tag', '-abc', '-t', '-ab', '-n', '-1', '-n10', '-x', '--', '-abc'];

      assert.deepEqual(parseArgv(args, schema, settings), {
        options: { tag: ['-abc', '-ab'], limit: '-1' },
        positionals: ['-n10', '-x', '-abc']
      });
    });
  });

  test('collects repeatable values by canonical name in input order', () => {
    const schema = {
      tag: { type: 'string', alias: 't', multiple: true },
      id: { type: 'number', alias: 'i', multiple: true }
    } as const;
    const args = ['--tag=one', '-i', '3', '-t', 'two,three', '--tag', 'one'];
    const { options } = parseArgv(args, schema);

    assert.deepEqual(options, { tag: ['one', 'two,three', 'one'], id: ['3'] });
    assert.ok(Object.isFrozen(options['tag']));
    assert.ok(Object.isFrozen(options['id']));
  });

  test('rejects invalid multiple settings even without a short alias', () => {
    const flag = { all: { type: 'boolean', multiple: true } } as const;
    const text = { tag: { type: 'string', multiple: 'false' } } as const;

    // @ts-expect-error A boolean flag has no list of values.
    assert.throws(() => parseArgv([], flag), /Boolean option '--all'/);
    // @ts-expect-error A truthy string must not enable collection.
    assert.throws(() => parseArgv([], text), TypeError);
  });

  test('retains a missing value for validation and respects the delimiter', () => {
    const schema = { tag: { type: 'string', alias: 't', multiple: true } } as const;

    assert.deepEqual(parseArgv(['-t', 'one', '--tag', '--', '-t'], schema), {
      options: { tag: ['one', true] },
      positionals: ['-t']
    });
    assert.deepEqual(parseArgv(['-t'], schema).options, { tag: [true] });
  });

  test('collects repeated prototype-key options without inheriting definitions', () => {
    const parsed = parseArgv(['-p', 'one', '--__proto__=two'], {
      ['__proto__']: { type: 'string', multiple: true, alias: 'p' }
    });

    assert.deepEqual(parsed.options, { ['__proto__']: ['one', 'two'] });
    assert.equal(Object.getPrototypeOf(parsed.options), Object.prototype);
  });

  test('rejects duplicate scalar values even when other options are repeatable', () => {
    const schema = {
      tag: { type: 'string', multiple: true },
      limit: { type: 'number', alias: 'n', multiple: false }
    } as const;

    assert.throws(() => parseArgv(['-n', '1', '--tag=x', '--limit=2'], schema), (error) =>
      IcoreError.is(error, 'DUPLICATE_ARGUMENT') && error.details.option === 'limit');
  });

  test('keeps short arguments after terminator as positionals', () => {
    assert.deepStrictEqual(
      parseArgv([
        'cmd',
        '--',
        '-v'
      ], {
        verbose: {
          type: 'boolean',
          alias: 'v'
        }
      }),
      {
        positionals: ['cmd', '-v'],
        options: {}
      }
    );
  });

  test('rejects duplicate options provided by short and long names', () => {
    assert.throws(
      () => parseArgv([
        '-v',
        '--verbose'
      ], {
        verbose: {
          type: 'boolean',
          alias: 'v'
        }
      }),
      /Unexpected duplicate argument '--verbose'/
    );
  });

  test('rejects invalid aliases', () => {
    for (const alias of [
      '',
      'vv',
      '-',
      ' ',
      'é'
    ]) {
      assert.throws(
        () => parseArgv([], {
          verbose: {
            type: 'boolean',
            alias
          }
        }),
        /Expected alias for '--verbose' as single ASCII letter/
      );
    }
  });

  test('throws machine-readable invalid alias errors', () => {
    assert.throws(
      () => parseArgv([], {
        verbose: {
          type: 'boolean',
          alias: '1'
        }
      }),
      (error) => {
        assert.ok(error instanceof IcoreError);
        assert.strictEqual(error.code, 'INVALID_OPTION_ALIAS');
        assert.strictEqual(
          error.message,
          'Expected alias for \'--verbose\' as single ASCII letter'
        );
        assert.deepStrictEqual(error.details, {
          argument: '--verbose',
          option: 'verbose',
          alias: '1'
        });

        return true;
      }
    );
  });

  test('throws machine-readable duplicate alias errors', () => {
    assert.throws(
      () => parseArgv([], {
        verbose: {
          type: 'boolean',
          alias: 'v'
        },
        version: {
          type: 'boolean',
          alias: 'v'
        }
      }),
      (error) => {
        assert.ok(error instanceof IcoreError);
        assert.strictEqual(error.code, 'DUPLICATE_ALIAS');
        assert.strictEqual(error.message, 'Unexpected duplicate alias \'-v\'');
        assert.deepStrictEqual(error.details, {
          alias: 'v',
          argument: '-v'
        });

        return true;
      }
    );
  });

  test('does not consume terminator as a short string alias value', () => {
    assert.deepStrictEqual(
      parseArgv([
        'cmd',
        '-n',
        '--',
        'value'
      ], {
        name: {
          type: 'string',
          alias: 'n'
        }
      }),
      {
        positionals: ['cmd', 'value'],
        options: {
          name: true
        }
      }
    );
  });

  test('does not consume terminator as a short number alias value', () => {
    assert.deepStrictEqual(
      parseArgv([
        'cmd',
        '-c',
        '--',
        '10'
      ], {
        count: {
          type: 'number',
          alias: 'c'
        }
      }),
      {
        positionals: ['cmd', '10'],
        options: {
          count: true
        }
      }
    );
  });

  test('parses negated long boolean options from schema', () => {
    assert.deepStrictEqual(
      parseArgv([
        'users',
        'get-accounts',
        '--no-cache'
      ], {
        cache: {
          type: 'boolean'
        }
      }),
      {
        positionals: ['users', 'get-accounts'],
        options: {
          cache: false
        }
      }
    );
  });

  test('keeps consuming following values for schema string options', () => {
    assert.deepStrictEqual(
      parseArgv([
        'users',
        'get-accounts',
        '--token',
        'secret'
      ], {
        token: {
          type: 'string'
        }
      }),
      {
        positionals: ['users', 'get-accounts'],
        options: {
          token: 'secret'
        }
      }
    );
  });

  test('uses schema to consume option values that start with a dash', () => {
    assert.deepStrictEqual(
      parseArgv([
        'users',
        'get-accounts',
        '--limit',
        '-1',
        '--label',
        '-draft'
      ], {
        limit: {
          type: 'number'
        },
        label: {
          type: 'string'
        }
      }),
      {
        positionals: ['users', 'get-accounts'],
        options: {
          limit: '-1',
          label: '-draft'
        }
      }
    );
  });

  test('treats arguments after terminator as positionals', () => {
    assert.deepStrictEqual(
      parseArgv([
        'cmd',
        '--',
        '--name',
        'value',
        '-x'
      ], {
        name: {
          type: 'string'
        }
      }),
      {
        positionals: ['cmd', '--name', 'value', '-x'],
        options: {}
      }
    );
  });
});
