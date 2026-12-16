# Migrating to icore 4

Keep CLI types, resource wiring, rendering and error policy in bootstrap. Convert input to application requests before passing it into a use case. Application and domain code can keep their own types and errors.

For TypeScript projects, upgrade to TypeScript 5.4 or later before updating `icore`. The declarations use the built-in [`NoInfer` type](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-5-4.html#the-noinfer-utility-type).

## Managed execution

This example loads a file only after checking the requested offset. Help and version open no files. The same declaration supplies the command path, alias and resource requirements.

```ts
import { open, type FileHandle } from 'node:fs/promises';
import { CliUsageError, createCommand, createTerminalApp, isUsageError } from 'icore';

type Bindings = {
  context: { file: FileHandle };
  result: string;
  metadata: { filename: string };
};

const command = createCommand.withTypes<Bindings>({ metadataRequired: true });

const read = command.define({
  path: ['files', 'read'],
  aliases: [['read']],
  options: {
    file: { type: 'string' },
    offset: { type: 'number', integer: true, min: 0, default: 0 }
  },
  metadata: { filename: 'input.txt' },
  prepare({ options }) {
    const filename = options.file?.trim();

    if (filename?.includes('\0')) {
      throw new CliUsageError('Invalid file path');
    }

    return { filename, offset: options.offset };
  }
}, {
  resolveMetadata(payload, metadata) {
    return payload.filename === undefined ? metadata : { filename: payload.filename };
  },
  async handle({ context, payload }) {
    const text = await context.file.readFile('utf8');

    return text.slice(payload.offset);
  }
});

const app = createTerminalApp({
  commands: command.registry([read]),
  shortcuts: {
    help: ({ path, command }) => {
      const name = command ? path.join(' ') : 'files read';

      return `Usage: ${name} [--file PATH] [--offset N]\n`;
    },
    version: () => '1.0.0\n'
  },
  async createContext(prepared, scope) {
    const file = await open(prepared.metadata.filename, 'r');

    scope.defer(() => file.close());
    return { file };
  },
  errorPolicy: {
    resolveExitCode: (error) => isUsageError(error) ? 2 : 1
  }
});

async function main(): Promise<void> {
  process.exitCode = await app.run(process.argv.slice(2));
}

void main();
```

## Input and dispatch

- Remove imports of `CommandResolutionOptions` and drop the options argument containing `strict` from preparation and execution calls. Put the complete command path before flags. Change `--raw stream run` to `stream run --raw`. Canonical paths and aliases use the same longest-prefix rule.
- Pass argv once to the terminal. Remove preliminary global parsing from the runner. Use `mergeOptionsSchema` to include shared execution options in each relevant command.
- Configuring `shortcuts.help` reserves `--help` and `-h`. Configuring `shortcuts.version` reserves `--version` and `-v`. Route and alias conflicts fail during setup. Simultaneous shortcuts, duplicates and explicit boolean values fail during preparation.
- `--help`, `files --help` and `read --help` work without required command options. The help callback receives the matched path and the descriptor when a full command matched. A string option consumes its next value even when that value looks like a shortcut. The `--` delimiter ends option parsing.
- `integer: true` accepts safe integers including `1.0`. It rejects `0.99999999999999999` and `9007199254740992` before checking bounds. Invalid integer arguments keep the original decimal text in `details.value`. Unsafe numeric defaults fail as definition errors. Use a string schema for exact identifiers or larger integers and convert in `prepare`.

## Definitions and preparation

- Supply `{ metadataRequired: true }` as the argument to `createCommand.withTypes<Bindings>()`. Remove the flag from the type argument. Use the same builder instance for definitions, registration and direct execution.
- Without preparation, keep one argument of type `CommandDefinition`. Its type parameters no longer include a payload. For prepared commands, replace the single object with `define(spec, behavior)`. This also applies to `defineCommand()`. Prefer inference, or use `CommandSpec` and `CommandBehavior` for separate inputs.
- Put the path, aliases, schema, positional policy, static metadata and `prepare` in the first argument. Put the optional `resolveMetadata` and exactly one of `handle` or `serve` in the second. Both receive the payload inferred from synchronous or asynchronous preparation in either declaration order. At runtime `resolveMetadata` always runs before context creation.
- Infer a registered descriptor with `typeof read` or use `DefinedCommand` as a generic constraint. Hooks are private. In tests, inject dependencies before calling `define()` or use a definition factory. Run the prepared invocation with the same registry that created it, including when using test fixtures.
- Supply a nonempty sequence of words for each path and alias. Missing segments, whitespace and leading dashes are rejected when defining a command. Paths, aliases, option definitions, choice lists and registered command lists are read-only snapshots.
- Check semantic preconditions in `prepare`. Throw `CliUsageError` for application input errors. A typed payload requires a producer. A command without a payload may omit preparation. The library can enforce hook order, but only the application knows which semantic rules to check.
- Choose dependencies in `resolveMetadata(payload, metadata)`. Read the per-call result from `prepared.metadata`. Static `prepared.command.metadata` stays available for help. Treat application-owned payloads and metadata as immutable. The library freezes its own envelopes, paths, option values, presence maps and positionals.

## Commands and services

Register ordinary commands and services together. Remove any preliminary argv scan, separate service registry and lifetime flags from bootstrap. Use `app.run(args)` for both. A bound builder must allow `undefined` in its result type for a service. `TerminalCommandOutput` already includes it.

```ts
import { createCommand, createTerminalApp, type ResourceScope } from 'icore';

type Worker = {
  completion: Promise<void>;
  close(): Promise<void>;
};

type Context = {
  shutdown: Promise<void>;
  status(): string;
  startWorker(interval: number): Promise<Worker>;
};

const command = createCommand.withTypes<{
  context: Context;
  result: string | undefined;
  metadata: undefined;
}>();

const status = command.define({
  path: ['jobs', 'status'],
  options: {},
  handle: ({ context }) => context.status()
});

const watch = command.define({
  path: ['jobs', 'watch'],
  options: { interval: { type: 'number', min: 1, default: 10 } },
  prepare: ({ options }) => ({ interval: options.interval })
}, {
  async serve({ context, payload }, scope) {
    const worker = await context.startWorker(payload.interval);

    scope.defer(() => worker.close());
    await Promise.race([context.shutdown, worker.completion]);
  }
});

export function createJobsApp(acquire: (scope: ResourceScope) => Promise<Context>) {
  return createTerminalApp({
    commands: command.registry([status, watch]),
    createContext: (_prepared, scope) => acquire(scope)
  });
}
```

The application supplies `context.shutdown` and decides how to handle process signals and cancellation. Keep `serve` pending until shutdown or worker completion. It must return a promise resolving to `undefined`. Returning a transport handle or output fails in the execute phase. Services skip format selection, rendering and output.

The context scope accepts registrations only during acquisition. The service receives its own scope for the lifetime of `serve`. Register each release as soon as its resource exists. On completion or failure, service releases run in reverse order before context releases. A factory that allocates a resource and fails before returning it must clean up that partial allocation.

## Execution and failures

- Configure the registry, presentation, output and error policy when calling `createTerminalApp()`. Create another app to use different dependencies. The app freezes its own public interface and leaves application-owned objects under your control.
- Replace `app.run(args, context)` with `app.run(args)`. Move acquisition into `createContext(prepared, scope)`. Register cleanup immediately after each successful acquisition. If initialization can fail after allocating a resource, register cleanup before initializing it.
- If execution pauses after validation, call `app.prepare(args)` and replace `app.runPrepared(prepared, context)` with `app.runPrepared(prepared)`. The app calls `createContext` when execution resumes. Shortcuts are dispatched by `app.run`. Copies and preparations from another registry fail before acquisition.
- Return a string, a presentation result, an async iterable of strings or no output from `handle`. The app awaits delivery and closes resources in reverse order. The application owns interactive output.
- Error policies can distinguish `prepare`, `acquire`, `execute`, `render`, `write`, `cleanup` and `external`. Shortcut render and write errors carry `shortcut`. If a primary failure and cleanup both fail, the policy receives the original phase and an `AggregateError` with the primary failure first. The default policy returns 1. A failing stderr writer rejects the reporting operation.
- For a custom host, use `commands.prepare(args)` and `commands.run(prepared, context)`. Narrow mixed contexts with `isPreparedCommandName`. The low-level form is `runPreparedCommand(commands.registry, prepared, context)`. The host must await output, handle stream failures and close its context. All runners await `serve` and its cleanup before returning.
- A Node writable must acknowledge each chunk. When it returns false, the writer also waits for backpressure to clear. For custom sinks use a promise for asynchronous acceptance. Await each write before starting the next one or exiting the process.

## Upgrading from 4.0 to 4.1

[Grouped flags and repeatable options](../readme.md#grouped-flags-and-repeatable-options) are opt-in. Existing command lines keep their syntax. Run your TypeScript checks after upgrading, even if you keep the same schemas.

| If your code uses | What to check |
| --- | --- |
| Wrappers around `parseArgv` or `parseOptionsSubsetDetailed` | Use `Record<string, RawOptionValue>` for raw options and `rest`. A value can be a read-only array of strings or booleans. Validate `rest` with the schema for the remaining options. |
| `StringOption` or `NumberOption` defaults | Check `option.multiple` before reading `option.default`. A repeatable default is a read-only array when present. |
| Explicit `DefinedCommand` annotations | Preserve the inferred descriptor with `const checked = command satisfies DefinedCommand`. A bare `DefinedCommand` annotation loses the handler's context type, so TypeScript rejects execution through that reference. |
| Exhaustive error handling | Handle `details.expected === 'nonempty array'` for empty explicit lists and `'array'` when a repeatable option has a scalar default. |
