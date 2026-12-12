import { strict as assert } from 'node:assert';
import { describe, test } from 'node:test';
import {
  createCommand,
  createCommands,
  createTerminalApp,
  defineCommand,
  isPreparedCommandName,
  runCommand,
  runCommandFromRegistry,
  runPreparedCommand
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
  prepare: ({ options }) => ({ limit: options.limit }),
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
