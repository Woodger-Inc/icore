import { strict as assert } from 'node:assert';
import { describe, test } from 'node:test';
import {
  createCommand,
  createCommands,
  createTerminalApp,
  defineCommand,
  isPreparedCommandName,
  parseArgv,
  parseOptions,
  runCommand,
  runCommandFromRegistry,
  runPreparedCommand,
  type DefinedCommand,
  type ParseArgvOptions,
  type ParsedArgv,
  type RawOptionValue
} from './index';

// These exports test declaration generation for applications that publish their own commands.
const builder = createCommand.withTypes<{
  context: { id: string };
  metadata: { resources: readonly string[] };
  result: string;
}>({ metadataRequired: true });

export const list = builder.define({
  path: ['items', 'list'],
  aliases: [['ls']],
  metadata: { resources: ['store'] },
  options: { limit: { type: 'number', integer: true, default: 5 } },
  prepare: ({ options }) => ({ limit: options.limit })
}, {
  handle: ({ context, payload }) => `${context.id}/${payload.limit}`
});

export const registry = builder.registry([list]);

export function prepare(args: readonly string[]) {
  return registry.prepare(args);
}

export const application = createTerminalApp({
  commands: registry,
  createContext: (prepared) => ({ id: prepared.metadata.resources.join() })
});

describe('createCommand', () => {
  test('keeps inferred command, metadata and payload types across exports', async () => {
    const prepared = await prepare(['ls']);
    const limit: number = prepared.payload.limit;
    const result: string = await registry.run(prepared, { id: 'store' });

    assert.equal(limit, 5);
    assert.equal(result, 'store/5');
    assert.equal(prepared.name, 'items list');
  });
});

function assertCommandContextTypes(): void {
  const erased: DefinedCommand = list;

  // @ts-expect-error An erased descriptor cannot prove that the handler accepts this context.
  void runCommand(erased, ['ls'], {});

  // @ts-expect-error A command requiring an id cannot be registered as accepting an optional id.
  const optional: DefinedCommand<typeof list.options, { id?: string }, string> = list;
  void optional;

  const checked = list satisfies DefinedCommand;
  const result: Promise<string> = runCommand(checked, ['ls'], { id: 'store' });
  void result;

  createTerminalApp({
    commands: createCommands([checked]),
    // @ts-expect-error Checking the descriptor with satisfies preserves the required id.
    createContext: () => ({})
  });
}

void assertCommandContextTypes;

async function assertMixedRegistryTypes(): Promise<void> {
  const show = defineCommand({
    path: ['show'],
    options: {},
    handle({ context }: { context: { key: number } }) {
      return context.key;
    }
  });
  const mixed = createCommands([list, show]);
  const selected = await mixed.prepare(['show']);

  // @ts-expect-error Both handlers must accept the context until the command is narrowed.
  await mixed.run(selected, { id: 'store' });
  // @ts-expect-error An argument array cannot narrow the command type.
  await mixed.runFromArgs(['show'], { id: 'store' });
  // @ts-expect-error Direct execution also requires a shared context.
  await runPreparedCommand(mixed.registry, selected, { id: 'store' });
  // @ts-expect-error The context must satisfy every command in the registry.
  await runCommandFromRegistry(mixed.registry, ['show'], { id: 'store' });
  // @ts-expect-error The selected command type still includes both variants.
  await runCommand(selected.command, ['show'], { id: 'store' });

  if (isPreparedCommandName(selected, 'show')) {
    const value: number = await mixed.run(selected, { key: 42 });
    void value;
  }
}

void assertMixedRegistryTypes;

function assertPreparedHookTypes(): void {
  const users = builder.define({
    prepare({ options }) {
      return { id: options.id, active: true };
    },
    path: ['users'],
    options: { id: { type: 'number', required: true } },
    metadata: { resources: [] }
  }, {
    handle({ payload, context }) {
      const id: number = payload.id;

      // @ts-expect-error The handler cannot read fields that prepare did not return.
      void payload.missing;
      return payload.active ? context.id : String(id);
    },
    resolveMetadata(payload: { id: number }, metadata) {
      return payload.id > 0 ? metadata : { resources: [] };
    }
  });
  const other = defineCommand({
    path: ['orders'],
    options: { limit: { type: 'number', default: 10 } },
    metadata: { resource: 'store' },
    async prepare({ options }) {
      return { limit: options.limit };
    }
  }, {
    async resolveMetadata(payload, metadata) {
      // @ts-expect-error The resolver receives the awaited payload.
      void payload.then;
      return { resource: metadata?.resource ?? payload.limit.toFixed() };
    },
    handle({ payload }) {
      return payload.limit;
    }
  });
  const spec = {
    path: ['jobs'] as const,
    options: {},
    metadata: { resources: [] },
    prepare: () => ({ id: 1 })
  };

  // @ts-expect-error A metadata resolver cannot change the type supplied by prepare.
  builder.define(spec, { resolveMetadata: (x: string) => ({ resources: [x] }), handle: () => '' });
  // @ts-expect-error A handler cannot require a different payload.
  defineCommand(spec, { handle: ({ payload }: { payload: string }) => payload });
  // @ts-expect-error A service cannot return a handle.
  defineCommand(spec, { async serve() { return { close() {} }; } });
  // @ts-expect-error The builder requires a string result from every command.
  builder.define(spec, { async serve() {} });

  const valid: typeof users.metadata.resources = ['db'];
  const numeric: Promise<number> = runCommand(other, ['orders'], undefined);

  void valid;
  void numeric;
}

void assertPreparedHookTypes;

function assertOptionTypes(multiple: boolean): void {
  const settings: ParseArgvOptions = { allowGroupedFlags: true };
  const schema = {
    tag: { type: 'string', multiple: true },
    id: { type: 'number', multiple, required: true }
  } as const;
  const parsed: ParsedArgv = parseArgv(['--tag=a', '--id=1'], schema, settings);
  const raw: RawOptionValue | undefined = parsed.options['tag'];
  const options = parseOptions(schema, parsed.options);

  // @ts-expect-error Raw values may include an array of occurrences.
  const scalar: string | boolean | undefined = raw;
  // @ts-expect-error Optional lists can be absent.
  const required: readonly string[] = options.tag;
  // @ts-expect-error Validated lists cannot be modified.
  options.tag?.push('b');
  // @ts-expect-error A runtime setting can produce either a number or a list of numbers.
  const single: number = options.id;
  // @ts-expect-error The same setting may disable collection.
  const listOnly: readonly number[] = options.id;
  // @ts-expect-error Scalar options cannot have a list default.
  parseOptions({ tag: { type: 'string', default: ['a'] } }, {});

  void scalar;
  void required;
  void single;
  void listOnly;
}

void assertOptionTypes;
