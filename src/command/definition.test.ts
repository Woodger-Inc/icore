import { strict as assert } from 'node:assert';
import { describe, test } from 'node:test';
import { defineCommand } from './definition';

describe('defineCommand', () => {
  test('rejects missing handlers at definition time', () => {
    assert.throws(
      // @ts-expect-error Проверяем вызов из JavaScript без обработчика.
      () => defineCommand({ path: ['jobs'], options: {} }),
      /Expected a command handler/
    );
  });

  test('rejects non-array paths, non-array alias lists and holes in alias lists', () => {
    const command = { path: ['jobs'] as const, options: {}, handle() {} };

    for (const value of [false, 42, '', null, {}, { 0: ['ls'], length: 1 }]) {
      assert.throws(
        () => Reflect.apply(defineCommand, undefined, [{ ...command, aliases: value }]),
        /Expected an array of command aliases/
      );
      assert.throws(
        () => Reflect.apply(defineCommand, undefined, [{ ...command, path: value }]),
        /Expected an array of command words/
      );
    }

    const aliases: ['ls'][] = [];

    aliases.length = 1;

    assert.throws(
      () => defineCommand({ ...command, aliases }),
      /Expected an array of command words/
    );
  });

  test('rejects empty paths and invalid command words in paths and aliases', () => {
    for (const path of [[], [''], ['jobs', 'a b'], ['-x'], ['jobs', 2]]) {
      const command = { path: ['jobs'], options: {}, handle() {} };

      assert.throws(
        () => Reflect.apply(defineCommand, undefined, [{ ...command, path }]),
        /Expected nonempty command words/
      );
      assert.throws(
        () => Reflect.apply(defineCommand, undefined, [{ ...command, aliases: [path] }]),
        /Expected nonempty command words/
      );
    }
  });

  test('rejects a missing segment before it can shadow a shorter command', () => {
    const path: [string, ...string[]] = ['jobs'];

    // Пропуск второго сегмента совпадал с отсутствующим аргументом при вызове jobs.
    path.length = 2;

    assert.throws(
      () => defineCommand({ path, options: {}, handle() {} }),
      /Expected nonempty command words/
    );
    assert.throws(
      () => defineCommand({ path: ['list'], aliases: [path], options: {}, handle() {} }),
      /Expected nonempty command words/
    );
  });
});
