import { strict as assert } from 'node:assert';
import { describe, test } from 'node:test';
import { Writable } from 'node:stream';
import {
  CliUsageError,
  createCommand,
  createCommands,
  createOutput,
  createPresentation,
  createTerminalApp,
  defineCommand,
  isUsageError,
  type ResourceScope
} from '../index';

describe('createTerminalApp', () => {
  test('checks resolved metadata from untyped callers before opening resources', async () => {
    const builder = createCommand.withTypes<{
      context: undefined;
      result: string;
      metadata: string;
    }>({ metadataRequired: true });
    const command = builder.define({
      path: ['read'],
      options: {},
      metadata: 'store',
      prepare() {}
    }, {
      // @ts-expect-error A JavaScript hook can discard required metadata.
      async resolveMetadata() { return undefined; },
      handle() { return 'unexpected'; }
    });
    const events: string[] = [];
    const app = createTerminalApp({
      commands: builder.registry([command]),
      createContext() {
        events.push('open');
        return undefined;
      },
      output: createOutput({ stderr: { write(text) { events.push(text); } } }),
      errorPolicy: {
        renderError(error, context) {
          assert.ok(error instanceof TypeError);
          return context.phase;
        }
      }
    });

    assert.equal(await app.run(['read']), 1);
    assert.deepEqual(events, ['prepare']);
  });

  test('prepares once, acquires from metadata and closes only after the last write', async () => {
    const events: string[] = [];
    let active = false;
    let current: ResourceScope | undefined;
    const commands = createCommand.withTypes<{
      context: { label: string };
      metadata: { database: boolean };
      result: AsyncIterable<string>;
    }>({ metadataRequired: true });
    const list = commands.define({
      path: ['list'],
      options: { local: { type: 'boolean' } },
      metadata: { database: false },
      prepare({ options }) {
        events.push('prepare');
        return { local: options.local === true };
      }
    }, {
      resolveMetadata(payload) {
        events.push('metadata');
        return { database: !payload.local };
      },
      async *handle({ context }) {
        assert.equal(active, true);
        events.push('execute');
        yield context.label;
        yield 'end';
      }
    });
    const app = createTerminalApp({
      commands: commands.registry([list]),
      createContext(prepared, scope) {
        assert.equal(prepared.metadata.database, true);
        current = scope;
        events.push('open');
        active = true;
        scope.defer(() => {
          active = false;
          events.push('close first');
        });
        scope.defer(async () => {
          await Promise.resolve();
          events.push('close second');
        });

        return { label: 'data' };
      },
      output: createOutput({
        stdout: {
          async write(text) {
            await Promise.resolve();
            assert.equal(active, true);
            events.push(text);
          }
        }
      })
    });

    const prepared = await app.prepare(['list']);

    assert.deepEqual(events, ['prepare', 'metadata']);
    assert.equal(await app.runPrepared(prepared), 0);
    assert.deepEqual(events, [
      'prepare', 'metadata', 'open', 'execute', 'data', 'end', 'close second', 'close first'
    ]);
    assert.equal(active, false);
    assert.throws(() => current?.defer(() => {}), /registration is closed/);

    function assertContextRequired(): void {
      // @ts-expect-error A required context needs a factory.
      createTerminalApp({ commands: commands.registry([list]) });
      // @ts-expect-error Callers cannot supply a context before argument validation.
      void app.run(['list'], { label: 'unvalidated' });
    }

    void assertContextRequired;
  });

  test('skips all resources on syntax, semantic or metadata failure', async () => {
    const calls: string[] = [];
    const command = defineCommand({
      path: ['submit'],
      options: { id: { type: 'string', required: true } },
      prepare({ options }) {
        if (options.id === 'bad') {
          throw new CliUsageError('invalid id');
        }

        return options.id;
      }
    }, {
      resolveMetadata() {
        throw new CliUsageError('invalid mode');
      },
      handle() {
        calls.push('execute');
      }
    });

    const app = createTerminalApp({
      commands: createCommands([command]),
      createContext() {
        calls.push('acquire');
        return undefined;
      },
      output: createOutput({ stderr: { write() {} } }),
      errorPolicy: {
        resolveExitCode(error, context) {
          assert.ok(isUsageError(error));
          calls.push(context.phase);
          return 2;
        }
      }
    });

    for (const args of [[], ['--id=bad'], ['--id=other']]) {
      assert.equal(await app.run(['submit', ...args]), 2);
    }

    assert.deepEqual(calls, ['prepare', 'prepare', 'prepare']);
  });

  test('cleans up before reporting and preserves primary phase and error order', async () => {
    for (const failing of ['acquire', 'execute', 'render', 'write', 'cleanup']) {
      const primary = new Error(failing);
      const cleanup = new Error('close');
      const events: string[] = [];
      const presentation = createPresentation();
      const commands = createCommands([
        defineCommand({
          path: ['run'],
          options: {},
          handle() {
            if (failing === 'execute') {
              throw primary;
            }

            return presentation.record({ id: 1 });
          }
        })
      ]);
      const app = createTerminalApp({
        commands,
        createContext(_prepared, scope) {
          scope.defer(() => { events.push('first'); });
          scope.defer(() => {
            events.push('second');
            throw cleanup;
          });

          if (failing === 'acquire') {
            throw primary;
          }
        },
        presentation: {
          ...presentation,
          render() {
            if (failing === 'render') {
              throw primary;
            }

            return 'ok';
          }
        },
        output: createOutput({
          stdout: {
            write() {
              if (failing === 'write') {
                throw primary;
              }
            }
          },
          stderr: { write(text) { events.push(text); } }
        }),
        errorPolicy: {
          renderError(error, context) {
            assert.equal(context.phase, failing);
            assert.deepEqual(context.args, ['run']);
            assert.ok('prepared' in context);
            assert.equal(context.prepared?.name, 'run');

            if (failing === 'cleanup') {
              assert.equal(error, cleanup);
            }
            else {
              assert.ok(error instanceof AggregateError);
              assert.deepEqual(error.errors, [primary, cleanup]);
              assert.equal(error.cause, primary);
            }

            return 'report';
          }
        }
      });

      assert.equal(await app.run(['run']), 1);
      assert.deepEqual(events, ['second', 'first', 'report']);
    }
  });

  test('closes the producer before the resource on a late Node write failure', async () => {
    const events: string[] = [];
    const failure = new Error('broken pipe');
    const sink = new Writable({
      write(_chunk, _encoding, callback) {
        setImmediate(() => callback(failure));
      }
    });
    const app = createTerminalApp({
      commands: createCommands([defineCommand({
        path: ['stream'],
        options: {},
        async *handle() {
          try {
            yield 'first';
            events.push('unexpected second chunk');
          }
          finally {
            events.push('producer');
          }
        }
      })]),
      createContext(_prepared, scope) {
        scope.defer(() => { events.push('resource'); });
      },
      output: createOutput({
        stdout: sink,
        stderr: { write(text) { events.push(text); } }
      }),
      errorPolicy: {
        renderError(error, context) {
          assert.equal(error, failure);
          return context.phase;
        }
      }
    });

    assert.equal(await app.run(['stream']), 1);
    assert.deepEqual(events, ['producer', 'resource', 'write']);
  });

  test('rejects foreign commands before acquisition, rendering or output', async () => {
    const command = defineCommand({ path: ['show'], options: {}, handle() {} });
    const prepared = await createCommands([command]).prepare(['show']);
    const calls: string[] = [];
    const app = createTerminalApp({
      commands: createCommands([command]),
      createContext() {
        calls.push('acquire');
        return undefined;
      },
      resolveFormat() {
        calls.push('render');
        return 'json';
      },
      output: createOutput({ stdout: { write() { calls.push('write'); } } })
    });

    await assert.rejects(app.runPrepared(prepared), /prepared by this registry/);
    await assert.rejects(app.writePreparedOutput(prepared, 'x'), /prepared by this registry/);
    assert.equal((await app.tryWritePreparedOutput(prepared, 'x')).ok, false);
    assert.deepEqual(calls, []);
  });
});
