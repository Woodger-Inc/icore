import { strict as assert } from 'node:assert';
import { describe, test } from 'node:test';
import { defineCommand } from './definition';
import { runCommand } from './mechanics';

describe('defineCommand', () => {
  test('takes a read-only snapshot of list defaults for each command', async () => {
    const defaults = ['one', 'two'];
    const command = defineCommand({
      path: ['list'],
      options: { tag: { type: 'string', multiple: true, default: defaults } },
      handle({ options, provided }) {
        return { tags: options.tag, explicit: provided.tag };
      }
    });

    defaults.push('three');
    assert.deepEqual(command.options.tag.default, ['one', 'two']);
    assert.ok(Object.isFrozen(command.options.tag.default));

    const result = await runCommand(command, ['list'], undefined);

    assert.deepEqual(result, { tags: ['one', 'two'], explicit: false });
    assert.ok(Object.isFrozen(result.tags));
    assert.deepEqual(await runCommand(command, ['list', '--tag=one'], undefined), {
      tags: ['one'],
      explicit: true
    });

    function checkReadonlyDefaults(): void {
      // @ts-expect-error Mutable input lists become read-only on the descriptor.
      command.options.tag.default.push('other');
    }

    void checkReadonlyDefaults;
  });

  test('rejects missing handlers at definition time', () => {
    assert.throws(
      // @ts-expect-error JavaScript callers can omit the handler.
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

    // A hole in the second slot used to match the missing argument after jobs.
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

describe('command hooks', () => {
  const route = { path: ['jobs'] as const, options: {} };
  const spec = { ...route, prepare: () => ({ id: 1 }) };
  const handler = { handle: () => 'ok' };
  const service = { async serve() {} };

  test('rejects mixed layouts even when properties come from another object', () => {
    const legacy = { ...spec, ...handler };
    const mixed = { ...handler, ...service };
    const resolver = { resolveMetadata: () => ({}) };

    // @ts-expect-error Preparation requires a separate behavior argument.
    assert.throws(() => defineCommand(legacy), /define\(spec, behavior\)/);
    // @ts-expect-error A metadata resolver requires a producer.
    assert.throws(() => defineCommand({ ...route, ...handler, ...resolver }), /define\(spec/);
    // @ts-expect-error The first argument must prepare the payload.
    assert.throws(() => defineCommand(route, handler), /Expected prepare/);
    // @ts-expect-error Only the second argument may contain a handler.
    assert.throws(() => defineCommand(legacy, service), /Expected prepare/);
    // @ts-expect-error The resolver belongs to the behavior.
    assert.throws(() => defineCommand({ ...spec, ...resolver }, handler), /Expected prepare/);
    // @ts-expect-error Only the first argument may contain prepare.
    assert.throws(() => defineCommand(spec, legacy), /Expected prepare/);
    // @ts-expect-error The behavior cannot override a route or its metadata.
    assert.throws(() => defineCommand(spec, { ...handler, ...route }), /Expected prepare/);
    // @ts-expect-error The spec owns flag syntax even when the behavior is supplied separately.
    assert.throws(() => defineCommand(spec, { ...handler, allowGroupedFlags: true }), /spec/);
    // @ts-expect-error A command cannot both handle and serve.
    assert.throws(() => defineCommand({ ...route, ...mixed }), /exactly one/);
    // @ts-expect-error Prepared commands also require exactly one handler.
    assert.throws(() => defineCommand(spec, mixed), /exactly one/);
  });

  test('rejects incomplete or malformed JavaScript behavior before registration', () => {
    for (const args of [
      [spec, null],
      [spec, {}],
      [spec, { ...service, resolveMetadata: false }],
      [spec, handler, service],
      [{ ...spec, prepare: true }, service],
      [{ ...route, ...service, handle: null }],
      [{ ...route, serve: true }]
    ]) {
      assert.throws(() => Reflect.apply(defineCommand, undefined, args), TypeError);
    }
  });

  test('retains private hooks when behavior objects change', async () => {
    const behavior = { ...service, resolveMetadata: () => 'jobs' };
    const command = defineCommand(spec, behavior);

    behavior.serve = async () => { throw new Error('replaced'); };
    behavior.resolveMetadata = () => { throw new Error('replaced'); };

    await runCommand(command, ['jobs'], undefined);
    assert.deepEqual(Object.keys(command).sort(), ['options', 'path']);
    assert.ok(Object.isFrozen(command));
  });
});
