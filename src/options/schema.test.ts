import { strict as assert } from 'node:assert';
import { describe, test } from 'node:test';
import { parseOptions } from './parser';
import { mergeOptionsSchema, type InferOptions } from './schema';

describe('mergeOptionsSchema', () => {
  test('uses the winning declaration for the shape and choices of each value', () => {
    const schema = mergeOptionsSchema({
      tag: { type: 'string', default: 'old' },
      count: { type: 'number', multiple: true }
    }, {
      tag: { type: 'string', multiple: true, choices: ['a', 'b'], default: [] },
      count: { type: 'number', required: true },
      id: { type: 'number', multiple: true, choices: [1, 2], required: true }
    });
    const options = parseOptions(schema, { count: '5', id: ['2', '1'] });
    const tags: readonly ('a' | 'b')[] = options.tag;
    const ids: readonly (1 | 2)[] = options.id;
    const count: number = options.count;

    assert.deepEqual(tags, []);
    assert.deepEqual(ids, [2, 1]);
    assert.equal(count, 5);
  });

  test('merges schemas and preserves literal option types', () => {
    const sdkOptions = {
      token: {
        type: 'string',
        required: true
      },
      insecure: {
        type: 'boolean'
      }
    } as const;
    const formatOptions = {
      format: {
        type: 'string',
        choices: ['json', 'table'],
        default: 'table'
      }
    } as const;

    const schema = mergeOptionsSchema(sdkOptions, formatOptions);
    const options: InferOptions<typeof schema> = parseOptions(schema, {
      token: 'secret',
      insecure: true
    });
    const format: 'json' | 'table' = options.format;

    assert.deepStrictEqual(options, {
      token: 'secret',
      insecure: true,
      format: 'table'
    });
    assert.strictEqual(format, 'table');
  });

  test('uses later schemas for duplicate option names', () => {
    const schema = mergeOptionsSchema({
      format: {
        type: 'string',
        choices: ['json'],
        default: 'json'
      }
    } as const, {
      format: {
        type: 'string',
        choices: ['json', 'table'],
        default: 'table'
      }
    } as const);

    assert.deepStrictEqual(parseOptions(schema, {}), {
      format: 'table'
    });
  });

  test('preserves option names that match object prototype keys', () => {
    const schema = mergeOptionsSchema({}, {
      ['__proto__']: {
        type: 'string',
        required: true
      }
    } as const);

    assert.deepStrictEqual(parseOptions(schema, {
      ['__proto__']: 'value'
    }), {
      ['__proto__']: 'value'
    });
    assert.strictEqual(Object.getPrototypeOf(schema), Object.prototype);
  });
});
