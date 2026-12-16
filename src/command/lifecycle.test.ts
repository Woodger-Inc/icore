import { strict as assert } from 'node:assert';
import { describe, test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import {
  createCommand,
  createCommands,
  createOutput,
  createTerminalApp,
  defineCommand,
  isPreparedCommandName,
  runCommand,
  type CommandPayload,
  type CommandResult,
  type ResourceScope,
  type TerminalCommandOutput
} from '../index';

type Bindings = {
  context: { shutdown: Promise<void> };
  metadata: { store: string };
  result: TerminalCommandOutput;
};

describe('service execution', () => {
  test('delivers validated repeated values and grouped flags to a service', async () => {
    const events: string[] = [];
    const watch = defineCommand({
      path: ['watch'],
      allowGroupedFlags: true,
      options: {
        all: { type: 'boolean', alias: 'a' },
        verbose: { type: 'boolean', alias: 'v' },
        id: { type: 'number', alias: 'i', multiple: true, required: true, integer: true }
      },
      async serve({ options }, scope) {
        const ids: readonly number[] = options.id;

        scope.defer(() => { events.push('closed'); });
        if (options.all && options.verbose) {
          events.push(ids.join(','));
        }
      }
    });
    const commands = createCommands([watch]);

    await assert.rejects(commands.runFromArgs(['watch', '-av', '-i', '1', '--id=2.5'], undefined), {
      code: 'INVALID_OPTION_TYPE'
    });
    await commands.runFromArgs(['watch', '-av', '--id=3', '-i', '2'], undefined);
    assert.deepEqual(events, ['3,2', 'closed']);
  });

  test('routes aliases, ordinary commands and services through one terminal registry', async () => {
    const events: string[] = [];
    let stop!: () => void;
    const shutdown = new Promise<void>((resolve) => {
      stop = resolve;
    });
    let acquisition: ResourceScope | undefined;
    let active: ResourceScope | undefined;
    const builder = createCommand.withTypes<Bindings>({ metadataRequired: true });
    const status = builder.define({
      path: ['jobs'],
      options: {},
      metadata: { store: 'default' },
      handle: () => 'ready'
    });
    const watch = builder.define({
      path: ['jobs', 'watch'],
      aliases: [['observe']],
      options: { store: { type: 'string', required: true } },
      metadata: { store: 'default' },
      async prepare({ options }) {
        events.push('prepare');
        return { store: options.store.trim() };
      }
    }, {
      async serve({ context, payload }, scope) {
        active = scope;
        assert.notEqual(scope, acquisition);
        assert.throws(() => acquisition?.defer(() => {}), /registration is closed/);
        events.push(`listen ${payload.store}`);
        scope.defer(() => { events.push('close listener'); });
        await Promise.resolve();
        scope.defer(async () => {
          assert.throws(() => scope.defer(() => {}), /registration is closed/);
          await Promise.resolve();
          events.push('close connection');
        });
        await context.shutdown;
      },
      resolveMetadata(payload, metadata) {
        events.push('metadata');
        return { ...metadata, store: payload.store };
      }
    });
    const app = createTerminalApp({
      commands: builder.registry([status, watch]),
      shortcuts: { help: () => 'help', version: () => 'version' },
      createContext(prepared, scope) {
        acquisition = scope;
        events.push(`open ${prepared.metadata.store}`);
        scope.defer(() => { events.push('close store'); });
        return { shutdown };
      },
      resolveFormat() {
        events.push('format');
        return undefined;
      },
      output: createOutput({ stdout: { write(text) { events.push(text); } } })
    });

    assert.equal(await app.run(['observe', '--help']), 0);
    assert.equal(await app.run(['jobs', 'watch', '-v']), 0);
    assert.deepEqual(events, ['help', 'version']);
    events.length = 0;

    const prepared = await app.prepare(['observe', '--store', ' db ']);

    assert.ok(isPreparedCommandName(prepared, 'jobs watch'));
    assert.deepEqual(prepared.matchedPath, ['observe']);
    assert.equal(prepared.command.metadata.store, 'default');
    assert.deepEqual(events, ['prepare', 'metadata']);

    const running = app.runPrepared(prepared);

    await setImmediate();
    assert.deepEqual(events, ['prepare', 'metadata', 'open db', 'listen db']);
    events.length = 0;
    assert.equal(await app.run(['jobs']), 0);
    assert.deepEqual(events, ['open default', 'format', 'ready', 'close store']);
    events.length = 0;
    stop();
    assert.equal(await running, 0);
    assert.deepEqual(events, ['close connection', 'close listener', 'close store']);
    assert.throws(() => active?.defer(() => {}), /registration is closed/);
  });

  test('reports startup failure before both scopes of cleanup errors', async () => {
    const start = new Error('start');
    const listener = new Error('listener');
    const store = new Error('store');
    const events: string[] = [];
    const service = defineCommand({
      path: ['serve'],
      options: {},
      async serve(_input, scope) {
        scope.defer(() => { throw listener; });
        throw start;
      }
    });
    const app = createTerminalApp({
      commands: createCommands([service]),
      createContext(_prepared, scope) {
        scope.defer(() => { throw store; });
        return undefined;
      },
      errorPolicy: {
        renderError(error, context) {
          assert.equal(context.phase, 'execute');
          assert.ok(error instanceof AggregateError);
          assert.equal(error.cause, start);
          assert.deepEqual(error.errors, [start, listener, store]);
          return 'failed';
        }
      },
      output: createOutput({ stderr: { write(text) { events.push(text); } } })
    });

    assert.equal(await app.run(['serve']), 1);
    assert.deepEqual(events, ['failed']);
  });

  test('reports a service cleanup error once after releasing the context', async () => {
    const closed = new Error('close');
    const events: string[] = [];
    const service = defineCommand({
      path: ['serve'],
      options: {},
      async serve(_input, scope) {
        scope.defer(async () => { throw closed; });
      }
    });
    const app = createTerminalApp({
      commands: createCommands([service]),
      createContext(_prepared, scope) {
        scope.defer(() => { events.push('released'); });
        return undefined;
      },
      errorPolicy: {
        renderError(error, context) {
          assert.equal(error, closed);
          return context.phase;
        }
      },
      output: createOutput({ stderr: { write(text) { events.push(text); } } })
    });

    assert.equal(await app.run(['serve']), 1);
    assert.deepEqual(events, ['released', 'cleanup']);
  });

  test('direct runs await shutdown and close each invocation independently', async () => {
    const events: number[] = [];
    const service = defineCommand({
      path: ['serve'],
      options: { id: { type: 'number', required: true } },
      prepare({ options }) {
        return { id: options.id };
      }
    }, {
      resolveMetadata(payload) {
        return payload.id.toFixed();
      },
      async serve({ payload }, scope) {
        scope.defer(async () => {
          await setImmediate();
          events.push(payload.id);
        });
      }
    });
    const commands = createCommands([service]);
    const prepared = await commands.prepare(['serve', '--id=1']);
    const id: CommandPayload<typeof service>['id'] = prepared.payload.id;
    const result: CommandResult<typeof service> = await commands.run(prepared, undefined);
    const complete: undefined = result;

    assert.equal(complete, undefined);
    assert.deepEqual(events, [id]);
    await commands.runFromArgs(['serve', '--id=2'], undefined);
    await runCommand(service, ['serve', '--id=3'], undefined);
    assert.deepEqual(events, [1, 2, 3]);
  });

  test('releases resources even when serve returns synchronously or produces output', async () => {
    const route = { path: ['serve'] as const, options: {} };
    const events: string[] = [];
    const sync = defineCommand({
      ...route,
      // @ts-expect-error A service must return a promise.
      serve(_input, scope) {
        scope.defer(() => { events.push('sync'); });
      }
    });
    const output = defineCommand({
      ...route,
      // @ts-expect-error A service cannot return terminal output.
      async serve(_input, scope) {
        scope.defer(() => { events.push('output'); });
        return 'unexpected';
      }
    });

    await assert.rejects(runCommand(sync, ['serve'], undefined), /Expected serve/);
    await assert.rejects(runCommand(output, ['serve'], undefined), /Expected serve/);
    assert.deepEqual(events, ['sync', 'output']);
  });
});
