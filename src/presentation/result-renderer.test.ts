import { strict as assert } from 'node:assert';
import { describe, test } from 'node:test';
import { isPresentationResult, renderPresentationResult } from './result-renderer';

describe('renderPresentationResult', () => {
  test('preserves text cells when rendering explicit table rows', () => {
    const result = { type: 'table', rows: [['1,2', 'x']] } as const;

    assert.equal(renderPresentationResult(result), '1,2  x\n');
    assert.equal(renderPresentationResult(result, 'csv'), '"1,2",x\n');
    assert.deepEqual(JSON.parse(renderPresentationResult(result, 'json')), result.rows);
  });

  test('preserves scalar types in JSON and formats CSV cells as terminal text', () => {
    const result = { type: 'csv', rows: [[1, true, 'a,b']] } as const;

    assert.equal(renderPresentationResult(result, 'table'), '1  true  a,b\n');
    assert.equal(renderPresentationResult(result, 'csv'), '1,true,"a,b"\n');
    assert.deepEqual(JSON.parse(renderPresentationResult(result, 'json')), result.rows);
  });

  test('renders a single record as a CSV header followed by one row', () => {
    const result = { type: 'record', value: { id: 1, name: 'a,b', extra: null } } as const;

    assert.equal(renderPresentationResult(result, 'csv'), 'id,name,extra\n1,"a,b",\n');
  });

  test('omits headers for missing records and empty lists in text formats', () => {
    for (const format of ['table', 'csv'] as const) {
      assert.equal(renderPresentationResult({ type: 'record', value: null }, format), '');
      assert.equal(renderPresentationResult({ type: 'records', value: [] }, format), '');
    }
  });

  test('renders records as table by default', () => {
    const output = renderPresentationResult({
      type: 'records',
      value: [
        {
          id: 'account-1',
          active: true
        },
        {
          id: 'account-2',
          balance: 42
        }
      ]
    });

    assert.equal(output, [
      'id         active  balance',
      'account-1  true',
      'account-2          42',
      ''
    ].join('\n'));
  });

  test('renders records as csv', () => {
    const output = renderPresentationResult({
      type: 'records',
      value: [
        {
          id: 'account-1',
          active: true
        }
      ]
    }, 'csv');

    assert.equal(output, [
      'id,active',
      'account-1,true',
      ''
    ].join('\n'));
  });

  test('renders records as json', () => {
    const output = renderPresentationResult({
      type: 'record',
      value: {
        id: 'account-1'
      }
    }, 'json');

    assert.equal(JSON.parse(output).id, 'account-1');
  });

  test('leaves missing own fields blank in tables even when prototype properties exist', () => {
    const output = renderPresentationResult({
      type: 'records',
      value: [
        { id: 'a', constructor: 'owned', toString: 'explicit' },
        { id: 'b' }
      ]
    });

    assert.equal(output, 'id  constructor  toString\na   owned        explicit\nb\n');
  });

  test('leaves missing own fields blank in csv even when prototype properties exist', () => {
    const output = renderPresentationResult({
      type: 'records',
      value: [
        { id: 'a', constructor: 'owned', toString: 'explicit' },
        { id: 'b' }
      ]
    }, 'csv');

    assert.equal(output, 'id,constructor,toString\na,owned,explicit\nb,,\n');
  });

  test('keeps text and empty results format-independent', () => {
    assert.equal(renderPresentationResult({
      type: 'text',
      value: 'ok\n'
    }, 'json'), 'ok\n');
    assert.equal(renderPresentationResult({
      type: 'empty'
    }, 'csv'), '');
  });
});

describe('isPresentationResult', () => {
  test('checks presentation result shapes', () => {
    assert.equal(isPresentationResult({
      type: 'records',
      value: []
    }), true);
    assert.equal(isPresentationResult({
      type: 'records'
    }), false);
    assert.equal(isPresentationResult({
      value: []
    }), false);
  });

  test('validates nested presentation result shapes', () => {
    const sparseRecords: unknown[] = [];
    sparseRecords.length = 1;

    assert.equal(isPresentationResult({
      type: 'records',
      value: [{ id: 'account-1' }]
    }), true);
    assert.equal(isPresentationResult({
      type: 'records',
      value: [null]
    }), false);
    assert.equal(isPresentationResult({
      type: 'records',
      value: [[]]
    }), false);
    assert.equal(isPresentationResult({
      type: 'records',
      value: sparseRecords
    }), false);
    assert.equal(isPresentationResult({
      type: 'table',
      rows: [['id'], ['account-1']]
    }), true);
    assert.equal(isPresentationResult({
      type: 'table',
      rows: [['id'], [1]]
    }), false);
    assert.equal(isPresentationResult({
      type: 'table',
      rows: [null]
    }), false);
    assert.equal(isPresentationResult({
      type: 'csv',
      rows: [['id', 'active'], [1, true]]
    }), true);
    assert.equal(isPresentationResult({
      type: 'csv',
      rows: [['id'], [null]]
    }), false);
    assert.equal(isPresentationResult({
      type: 'csv',
      rows: [null]
    }), false);
  });
});
