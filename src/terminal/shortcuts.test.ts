import { strict as assert } from 'node:assert';
import { describe, test } from 'node:test';
import {
  createCommands,
  createOutput,
  createTerminalApp,
  defineCommand,
  IcoreError
} from '../index';

function setup() {
  const events: string[] = [];
  const search = defineCommand({
    path: ['items', 'search'],
    aliases: [['find'], ['catalog', 'find']],
    allowExtraPositionals: true,
    allowGroupedFlags: true,
    options: {
      query: { type: 'string', required: true, alias: 'q' },
      raw: { type: 'boolean', alias: 'r' },
      tag: { type: 'string', multiple: true, alias: 't' }
    },
    prepare({ options, positionals }) {
      events.push('prepare');
      return [options.query, ...positionals].join('/');
    }
  }, {
    handle({ payload }) {
      return payload;
    }
  });
  const app = createTerminalApp({
    commands: createCommands([search]),
    createContext() {
      events.push('open');
      return undefined;
    },
    output: createOutput({
      stdout: { write(value) { events.push(value); } },
      stderr: { write(value) { events.push(value); } }
    }),
    shortcuts: {
      help({ path, command }) {
        return [path.join(' '), command?.path.join(' ')].join('/');
      },
      version() {
        return 'version';
      }
    },
    errorPolicy: {
      renderError(_error, context) { return context.phase; },
      resolveExitCode() { return 2; }
    }
  });

  return { app, events };
}

describe('createTerminalApp', () => {
  test('reports non-text shortcut results before writing to stdout', async () => {
    const stdout: string[] = [];
    const stderr: string[] = [];
    const app = createTerminalApp({
      commands: createCommands([]),
      shortcuts: {
        // @ts-expect-error A JavaScript handler can return a value of any type.
        version: () => 42
      },
      output: createOutput({
        stdout: { write: (text) => stdout.push(text) },
        stderr: { write: (text) => stderr.push(text) }
      }),
      errorPolicy: {
        renderError(error, context) {
          assert.ok(error instanceof TypeError);
          assert.ok('shortcut' in context);
          assert.equal(context.shortcut, 'version');

          return context.phase;
        }
      }
    });

    const code = await app.run(['--version']);

    assert.equal(code, 1);
    assert.deepEqual(stdout, []);
    assert.deepEqual(stderr, ['render']);
  });

  test('dispatches help for roots, groups, commands and aliases without resources', async () => {
    const { app, events } = setup();

    for (const args of [
      ['--help'], ['items', '-h'], ['catalog', '--help'], ['find', '--help'],
      ['items', 'search', '--raw', '-h'], ['items', 'search', '-v'], ['--version']
    ]) {
      assert.equal(await app.run(args), 0);
    }

    assert.deepEqual(events, [
      '/', 'items/', 'catalog/', 'find/items search', 'items search/items search',
      'version', 'version'
    ]);
  });

  test('uses the command schema for dash-prefixed values, aliases and the delimiter', async () => {
    const { app, events } = setup();

    for (const args of [
      ['--query', '--query'], ['--query', '--help'], ['-q', '-v'], ['-q', 'x', '--', '-h']
    ]) {
      assert.equal(await app.run(['find', ...args]), 0);
    }

    assert.deepEqual(events, [
      'prepare', 'open', '--query',
      'prepare', 'open', '--help',
      'prepare', 'open', '-v',
      'prepare', 'open', 'x/-h'
    ]);
  });

  test('checks grouped shortcuts only after selecting a command and consuming values', async () => {
    const { app, events } = setup();

    assert.equal(await app.run(['find', '-t', 'one', '--tag=two', '-rh']), 0);
    assert.equal(await app.run(['items', 'search', '-rv']), 0);
    assert.deepEqual(events, ['find/items search', 'version']);
    events.length = 0;

    for (const args of [['find', '-hv'], ['find', '-rh', '--help'], ['find', '-hx'], ['-rh']]) {
      assert.equal(await app.run(args), 2);
    }
    assert.deepEqual(events, ['prepare', 'prepare', 'prepare', 'prepare']);
    events.length = 0;

    assert.equal(await app.run(['find', '-q', 'x', '-t', '-rh', '--tag', '--help']), 0);
    assert.deepEqual(events, ['prepare', 'open', 'x']);
  });

  test('rejects conflicting flags and requests that would require guessing a route', async () => {
    const { app, events } = setup();

    for (const args of [
      ['--raw', 'items', 'search', '--help'], ['--help', 'find'], ['missing', '-h'],
      ['--help', '--version'], ['--help=false'], ['find', '-h', '--help'],
      ['find', '--no-help'], ['find', '--unknown', '--help']
    ]) {
      assert.equal(await app.run(args), 2);
      assert.equal(events.pop(), 'prepare');
    }
    await assert.rejects(app.prepare(['find', '-q', 'x', '-h']), /app.run/);
    assert.deepEqual(events, []);
  });

  test('detects option and alias collisions before dispatch', () => {
    const shortcuts = { help: () => 'help' };
    const command = (name: string) => defineCommand({
      path: ['list'],
      options: { [name]: { type: 'boolean', alias: 'h' } },
      handle() {}
    });

    assert.throws(() => createTerminalApp({
      commands: createCommands([command('help')]), shortcuts
    }), /conflicts with shortcut/);
    assert.throws(() => createTerminalApp({
      commands: createCommands([command('history')]), shortcuts
    }), (error) => IcoreError.is(error, 'DUPLICATE_ALIAS'));
  });

  test('reports shortcut render and write failures once without a prepared command', async () => {
    for (const phase of ['render', 'write']) {
      const errors: string[] = [];
      const failure = new Error('failed');
      const app = createTerminalApp({
        commands: createCommands([]),
        shortcuts: {
          help() {
            if (phase === 'render') {
              throw failure;
            }

            return 'ok';
          }
        },
        output: createOutput({
          stdout: { write() { throw failure; } },
          stderr: { write(value) { errors.push(value); } }
        }),
        errorPolicy: {
          renderError(error, context) {
            assert.equal(error, failure);
            assert.ok('shortcut' in context);
            assert.equal(context.shortcut, 'help');
            return context.phase;
          }
        }
      });

      assert.equal(await app.run(['--help']), 1);
      assert.deepEqual(errors, [phase]);
    }
  });
});
