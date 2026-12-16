# icore

[![npm version](https://img.shields.io/npm/v/icore.svg?logo=npm&logoColor=white&color=CB3837)](https://www.npmjs.com/package/icore)
[![Node.js version](https://img.shields.io/node/v/icore.svg?logo=nodedotjs&logoColor=white&color=339933)](https://www.npmjs.com/package/icore)
[![TypeScript types](https://img.shields.io/npm/types/icore.svg?logo=typescript&logoColor=white&color=3178C6)](https://www.npmjs.com/package/icore)
[![License](https://img.shields.io/npm/l/icore.svg?color=007EC6)](LICENSE)

`icore` is a TypeScript library for building command-line interfaces in [Node.js®](https://nodejs.org/) applications.

Keep command-line parsing and terminal I/O at the application boundary. Define commands that call your use cases, then connect them to application services in the bootstrap code. The terminal manages routing, validation, output and cleanup.

[Quick Start](#quick-start) · [API Reference](#api-reference) · [Documentation](https://woodger.org/icore) · [Standards](#standards)

## Installation

The bundled type declarations use [`NoInfer`](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-5-4.html#the-noinfer-utility-type) and require TypeScript 5.4 or later.

```sh
npm install icore
```

## Quick Start

Save this example as `src/cli.ts` in a TypeScript project that compiles to `dist/`.

```ts
import { createCommand, createTerminalApp } from 'icore';

const command = createCommand();

const hello = command.define({
  path: ['hello'],
  options: {
    name: { type: 'string', default: 'world' },
    uppercase: { type: 'boolean' }
  },
  handle({ options }) {
    const greeting = `Hello, ${options.name}!`;

    return `${options.uppercase ? greeting.toUpperCase() : greeting}\n`;
  }
});

const app = createTerminalApp({
  commands: command.registry([hello]),
  shortcuts: {
    help: () => 'Usage: hello [--name NAME] [--uppercase]\n'
  }
});

async function main(args: readonly string[]): Promise<void> {
  process.exitCode = await app.run(args);
}

void main(process.argv.slice(2));
```

Build the application and run it from the project root.

```console
$ node dist/cli.js hello
Hello, world!

$ node dist/cli.js hello --name Alice --uppercase
HELLO, ALICE!

$ node dist/cli.js --help
Usage: hello [--name NAME] [--uppercase]
```

## Command lifecycle

Pass the original arguments to `app.run(args)` with the full command path first, as in `users get --id 42`. The registry selects the longest matching path or alias, then parses options once using that command's schema. If validation fails, the registry never falls back to a shorter path.

```mermaid
flowchart LR
    prepare["Validate input<br/>and prepare the command"] --> context["Acquire context"]
    context -->|handle| output["Write any output"]
    context -->|serve| service["Wait for shutdown"]
    output --> cleanup["Run cleanups<br/>in reverse order"]
    service --> cleanup
```

Commands and long-running services share one registry. Enabled help and version shortcuts skip preparation, context creation and execution. The application supplies the shortcut text and owns interactive behavior and process signals.

## Documentation

- Read about [application boundaries](https://woodger.org/icore/reference/responsibilities) to decide which responsibilities belong to the CLI and which belong to application use cases.
- Browse [examples](https://woodger.org/icore/examples) for complete CLI workflows or consult the [reference](https://woodger.org/icore/reference) for individual operations.
- See the [changelog](CHANGELOG.md) for release history, the [roadmap](https://github.com/Woodger-Inc/icore/blob/main/docs/roadmap.md) for design decisions and the [development policies](https://woodger.org/development) for contributor guidelines.

## API Reference

Import functions, classes and types from `icore`. The signatures below omit generic parameters for readability. Examples with top-level `await` use ES modules. The [package entry point](./src/index.ts) lists all public exports.

| Section | Entry points | Further reading |
| --- | --- | --- |
| [Command definition](#command-definition) | `createCommand`, `defineCommand` | [Command lifecycle](https://woodger.org/icore/reference/command-lifecycle) |
| [Command registry](#command-registry) | `createCommands`, `defineCommandRegistry`, `runCommand` | [Command resolution](https://woodger.org/icore/reference/command-resolution) |
| [Terminal application](#terminal-application) | `createTerminalApp`, `app.run` | [Terminal app example](https://woodger.org/icore/examples/terminal-app) |
| [Option schemas](#option-schemas) | `StringOption`, `NumberOption`, `BooleanOption`, `mergeOptionsSchema` | [Option schemas](https://woodger.org/icore/reference/option-schemas) |
| [Resource management](#resource-management) | `createContext`, `scope.defer` | [Custom command flow](https://woodger.org/icore/examples/custom-command-flow) |
| [Argument parsing](#argument-parsing) | `parseArgv`, `parseOptions` | [CLI argument syntax](https://woodger.org/icore/reference/cli-argument-syntax) |
| [Presentation](#presentation) | `createPresentation`, `renderPresentationResult` | [Presentation primitives](https://woodger.org/icore/reference/presentation-primitives) |
| [Output](#output) | `createOutput`, `TextWriter` | [Output writers](https://woodger.org/icore/reference/output-writers) |
| [Errors](#errors) | `IcoreError`, `CliUsageError`, `TerminalErrorPolicy` | [Error codes and details](./src/errors) |

### Command definition

#### `createCommand()`

Returns a `Command` with three methods. `command.define`, `command.registry` and `command.run` expose the standalone functions `defineCommand`, `createCommands` and `runCommand`.

#### `createCommand.withTypes<Bindings>(options?)`

Returns a `BoundCommand` that shares application types across definitions. Its `registry` and `run` methods accept only descriptors created by that builder. Use `BoundCommandDefinition` when exporting a typed descriptor in a declaration file.

| `CommandTypeBindings` field | Meaning |
| --- | --- |
| `context` | Dependencies available to the handler. |
| `result` | Allowed handler result. Include `undefined` for services. |
| `metadata` | Application data used to acquire context for a command. |
| `metadataRequired` | Optional marker. Pass `{ metadataRequired: true }` to `withTypes` to require metadata at definition and after preparation. |

#### `command.define(definition)` and `command.define(spec, behavior)`

Both forms return an immutable `DefinedCommand`. Register the original descriptor. Copying its fields loses the identity that connects it to its handlers.

| Field | Type | Requirement or default |
| --- | --- | --- |
| `path` | `CommandPath` | Required. One or more words without whitespace or a leading `-`. |
| `aliases` | `readonly CommandPath[]` | No aliases. Each alias is a complete path. |
| `options` | `OptionsSchema` | Required. Use `{}` for a command without options. |
| `allowExtraPositionals` | `boolean` | `false`. Enable to accept positional arguments after the path. |
| `allowGroupedFlags` | `boolean` | `false`. Enable [short flag groups](#grouped-flags-and-repeatable-options) such as `-abc`. |
| `metadata` | Application-defined | Optional unless the builder requires it. |

For a direct command, add exactly one handler to the fields above to form a `CommandDefinition`.

- `handle(input)` returns a result or a promise. The [terminal](#terminal-application) delivers the result.
- `serve(input, scope)` returns a `Promise<void>` that stays pending until the service stops. The service manages its own output and shutdown.

For a prepared command, split the definition into two arguments.

1. `spec` (`CommandSpec`) contains the fields above and `prepare(input)`. Return the payload directly or in a promise.
2. `behavior` (`CommandBehavior`) contains one handler and an optional `resolveMetadata(payload, metadata)`. Both infer the payload from `prepare` regardless of their declaration order. The terminal awaits the resolved metadata before creating context.

```ts
import { createCommands, defineCommand } from 'icore';

const show = defineCommand({
  path: ['users', 'show'],
  aliases: [['user']],
  options: { id: { type: 'number', integer: true, min: 1, required: true } },
  prepare({ options }) {
    return { userId: options.id };
  }
}, {
  handle({ payload }) {
    return `User ${payload.userId}\n`;
  },
  resolveMetadata(payload) {
    return { key: `users/${payload.userId}` };
  }
});

const commands = createCommands([show]);
const prepared = await commands.prepare(['user', '--id', '42']);
const result = await commands.run(prepared, undefined);

process.stdout.write(result); // User 42
```

| Input field | Available to | Value |
| --- | --- | --- |
| `options` | `prepare`, `handle`, `serve` | Validated values, including defaults. |
| `provided` | `prepare`, `handle`, `serve` | One boolean per option, true only for explicit input. |
| `positionals` | `prepare`, `handle`, `serve` | Arguments remaining after the matched path and options. |
| `payload` | `handle`, `serve` | Awaited preparation result, or `undefined` for a direct command. |
| `context` | `handle`, `serve` | Dependencies supplied by the terminal or the caller. |

`PreparedCommandInput` describes the first three fields. `CommandInput` adds the last two. Use `CommandPayload<C>`, `CommandContext<C>` and `CommandResult<C>` to extract the payload, context and awaited result types from a descriptor.

### Command registry

#### `command.registry(definitions)`

`createCommands(definitions)` returns the same `Commands` interface. Pass a list of descriptors with unique paths and aliases. Read `commands.definitions` and `commands.names` in registration order.

`commands.registry` is the underlying `CommandRegistry` with read-only `commands` and `commandNames` fields. Use `defineCommandRegistry(definitions)` to create one directly for the standalone functions below.

| Method | Standalone function | Returns |
| --- | --- | --- |
| `commands.resolve(positionals)` | `resolveCommand(registry, positionals)` | `ResolvedCommand` from previously parsed positionals. |
| `commands.resolveFromArgs(args)` | `resolveCommandFromArgs(registry, args)` | `ResolvedCommand` after parsing arguments, before value validation and hooks. |
| `commands.prepare(args)` | `prepareCommandFromArgs(registry, args)` | `Promise<PreparedCommand>` after validation, preparation and metadata resolution. |
| `commands.run(prepared, context)` | `runPreparedCommand(registry, prepared, context)` | `Promise<CommandResult>` without parsing again. |
| `commands.runFromArgs(args, context)` | `runCommandFromRegistry(registry, args, context)` | `Promise<CommandResult>` after preparation and execution. |

A `ResolvedCommand` contains `command`, canonical `path`, space-separated `name`, actual `matchedPath` and remaining `positionals`. In the [example above](#command-definition), `name` is `'users show'` and `matchedPath` is `['user']`. `CommandName<C>` covers canonical names and `CommandAcceptedPath<C>` includes aliases.

A `PreparedRoute` adds `options`, `provided`, `payload` and `metadata`. `PreparedCommand` is the union of those routes. Pass the original prepared object back to the registry that issued it. Copies and objects from another registry are rejected.

- `isCommandName(registry, value)` checks a canonical name.
- `isPreparedCommandName(prepared, name)` narrows a prepared route by its canonical name, even when invoked through an alias. Until narrowed, `SharedCommandContext` must satisfy every possible handler.

#### `command.run(definition, args, context)`

`runCommand(definition, args, context)` runs a single descriptor and returns a `Promise<CommandResult>`. Include the command path in `args` and pass `undefined` when no context is needed.

All direct runners reject on failure. The caller supplies the context, delivers the result and releases the context. The runner still awaits `serve` and releases service resources. See [two-phase execution](https://woodger.org/icore/reference/two-phase-primitives) when the host needs to inspect a command before creating its context.

### Terminal application

#### `createTerminalApp(options)`

Returns a `TerminalApp` with read-only `commands`, `presentation` and `output` properties.

| `TerminalAppOptions` field | Type or return value | Requirement or default |
| --- | --- | --- |
| `commands` | `Commands` | Required. One registry for commands and services. |
| `createContext(prepared, scope)` | Shared context or a promise | Required when the handlers' shared context excludes `undefined`. |
| `shortcuts` | `TerminalShortcuts` | Disabled. Enable each shortcut by supplying its handler. |
| `presentation` | `Presentation` | `createPresentation()` |
| `output` | `Output` | `createOutput()` |
| `resolveFormat(prepared)` | `PresentationFormat` or `undefined` | Uses a recognized `prepared.options.format`, otherwise the renderer's default. |
| `errorPolicy` | `TerminalErrorPolicy` | Writes a diagnostic to stderr and returns exit code `1`. |

Each shortcut returns text or a promise of text. Enabling a shortcut reserves both flag names. A command schema that conflicts with a shortcut fails at app creation. Requesting help and version together is an error.

| Shortcut | Flags | Input |
| --- | --- | --- |
| `help({ path, command })` | `-h`, `--help` | The requested path, including any alias. `command` is `undefined` for root or group help. |
| `version()` | `-v`, `--version` | No arguments. |

#### `app.run(args)`

Accepts a `readonly string[]` starting with the command path or a shortcut. Returns a `Promise<number>` with exit code `0` on success or the code selected by the [error policy](#errors) after cleanup. A failed diagnostic write rejects the promise.

A `handle` result for the terminal must be text, an `AsyncIterable<string>`, a `PresentationResult` or no output (`undefined`). `isTerminalCommandOutput(value)` checks the shape of this `TerminalCommandOutput`. The writer checks streamed chunks as they arrive.

| Other methods | Returns | Behavior |
| --- | --- | --- |
| `app.prepare(args)` | `Promise<PreparedCommand>` | Validates and prepares without acquiring context. Rejects shortcuts and invalid input. |
| `app.runPrepared(prepared)` | `Promise<number>` | Acquires context, executes, delivers output and cleans up without parsing again. |
| `app.writePreparedOutput(prepared, output)` | `Promise<void>` | Delivers an existing result. Rejects with the original error. |
| `app.tryWritePreparedOutput(prepared, output)` | `Promise<TerminalOutputAttempt>` | Returns `{ ok: true }` or `{ ok: false, phase, error }`. The phase is `render` or `write`. |
| `app.reportError(error, context?)` | `Promise<number>` | Writes a diagnostic and returns the exit code. The default phase is `external`. |

Both output methods bypass the error policy and never rerun the handler. A write failure can occur after some text has reached stdout.

### Option schemas

An `OptionsSchema` maps long option names without the `--` prefix to an `OptionDefinition`. Use one of the three types below. A missing optional value is `undefined` unless the option declares a default.

| Field | Type | Requirement or default |
| --- | --- | --- |
| `type` | `'string'`, `'number'` or `'boolean'` | Required. Determines validation and the resulting value. |
| `alias` | `string` | Optional. One unique, case-sensitive ASCII letter without `-`. |
| `required` | `boolean` | `false`. When true, omission fails unless a default is available. |
| `default` | Option value | Optional. Validated when used. Use an array for repeatable options. |
| `multiple` | `boolean` | `false`. Only strings and numbers support `true`. |

#### `StringOption`

`type: 'string'` accepts nonblank text and preserves whitespace. Optional `choices: readonly string[]` restricts values to exact, case-sensitive matches.

#### `NumberOption`

`type: 'number'` accepts finite decimal numbers with an optional leading minus. Exponents, a leading plus and redundant leading zeros are invalid.

| Field | Type | Default |
| --- | --- | --- |
| `integer` | `boolean` | `false`. When true, requires a safe integer with no nonzero fractional digits. |
| `min`, `max` | `number` | No bounds. Both limits are inclusive. |
| `choices` | `readonly number[]` | No restriction to a list. |

#### `BooleanOption`

`type: 'boolean'` accepts `--color` for `true` and `--no-color` for `false`. Set `syntax: 'flag'` to allow only a positive flag. Explicit text such as `--color=false` is invalid.

#### `mergeOptionsSchema(schema, ...schemas)`

Returns a new schema. The last definition of a repeated name replaces the entire earlier definition. `MergeOptionsSchemas` computes the merged type. Use `InferOptions` for validated values and `InferProvidedOptions` for presence flags. Preserve literal `choices` with `as const` to narrow the value type.

#### Grouped flags and repeatable options

Enable grouped flags on a command or service. Mark each string or number option that can take more than one value with `multiple: true`.

```ts
import { createCommands, createTerminalApp, defineCommand } from 'icore';

const list = defineCommand({
  path: ['list'],
  allowGroupedFlags: true,
  options: {
    all: { type: 'boolean', alias: 'a' },
    brief: { type: 'boolean', alias: 'b' },
    color: { type: 'boolean', alias: 'c' },
    tag: { type: 'string', alias: 't', multiple: true, default: [] },
    id: { type: 'number', multiple: true, integer: true, min: 1 }
  },
  handle({ options }) {
    return `${JSON.stringify(options)}\n`;
  }
});

const app = createTerminalApp({ commands: createCommands([list]) });
process.exitCode = await app.run(process.argv.slice(2));
```

`list -abc -t red --tag=blue -t red --id 7` enables all three flags. The handler receives `tag` as `['red', 'blue', 'red']` and `id` as `[7]`.

- Grouping is off by default. With grouping enabled, each letter in `-abc` must name a boolean flag. An unknown alias or an option that takes a value invalidates the group. Repeating a flag or a single-value option raises `DUPLICATE_ARGUMENT`.
- A value-taking option consumes the next argument even when it looks like a group. For example, `--tag -abc` supplies the string `-abc`. The `--` delimiter ends option parsing.
- Each occurrence is validated separately. Read-only arrays preserve order and duplicates. A single occurrence produces a one-element array. Commas stay in the value.
- An omitted optional list is `undefined` unless it has a default. Use `default: []` for an empty list or `required: true` without a default to require input. Explicit values replace the default and set the corresponding `provided` flag.

### Resource management

#### `scope.defer(cleanup)`

The `defer` method of a `ResourceScope` accepts a `() => void | Promise<void>` callback and returns `void`. Register cleanup immediately after acquiring each resource, while the owning `createContext` or `serve` callback is still running.

```ts
import { open, type FileHandle } from 'node:fs/promises';
import { createCommand, createTerminalApp } from 'icore';

type Bindings = {
  context: FileHandle;
  result: string;
  metadata: { file: string };
};

const command = createCommand.withTypes<Bindings>({ metadataRequired: true });

const size = command.define({
  path: ['size'],
  options: {},
  metadata: { file: 'package.json' },
  async handle({ context }) {
    const stats = await context.stat();

    return `${stats.size}\n`;
  }
});

const app = createTerminalApp({
  commands: command.registry([size]),
  async createContext(prepared, scope) {
    const file = await open(prepared.metadata.file, 'r');
    scope.defer(() => file.close());

    return file;
  }
});

process.exitCode = await app.run(['size']);
```

The terminal keeps the file open through the final write. On success or failure, callbacks run once in reverse registration order, including after partial startup. Service resources close before context resources. If execution and cleanup both fail, the original failure comes first in the `AggregateError`.

### Argument parsing

#### `parseArgv(args, schema?, settings?)`

Takes a `readonly string[]`, an optional `OptionsSchema` and optional `ParseArgvOptions`. Returns `ParsedArgv` with `positionals: string[]` and `options: Record<string, RawOptionValue>`. Raw values are strings, booleans or read-only arrays of those tokens. A missing option value appears as `true` until validation rejects it.

- Use `--name value`, `--name=value` or a declared alias such as `-n value`. A value-taking option consumes the next token even if it starts with `-`, except for the `--` delimiter. Use `--name=--` to pass a literal `--`.
- A lone `-`, an unknown single-letter alias and attached values such as `-n10` remain positional. Everything after `--` is positional.
- `settings.allowGroupedFlags` defaults to `false`. Pass `{ allowGroupedFlags: true }` to parse [flag groups](#grouped-flags-and-repeatable-options) directly.

#### `parseOptions(schema, values)`

Pass the same schema and the raw `options` from `parseArgv` to one of the validators. When supplying raw input manually, use a scalar or a nonempty array for a repeatable option. Omit the key to indicate absence.

| Function | Returns | Unknown options |
| --- | --- | --- |
| `parseOptions(schema, values)` | `InferOptions` with validated values and defaults | Rejected |
| `parseOptionsDetailed(schema, values)` | `ParseOptionsResult` with `options` and `provided` | Rejected |
| `parseOptionsSubsetDetailed(schema, values)` | `ParseOptionsSubsetResult` with `options`, `provided` and raw `rest` | Preserved in `rest` |

```ts
import { parseArgv, parseOptionsDetailed } from 'icore';

const schema = {
  limit: { type: 'number', alias: 'n', integer: true, min: 1, default: 10 }
} as const;

const raw = parseArgv(['-n', '10', '--', '-file'], schema);
const { options, provided } = parseOptionsDetailed(schema, raw.options);

console.log(options.limit, provided.limit, raw.positionals[0]); // 10 true -file
```

### Presentation

#### `createPresentation()`

Returns a `Presentation`. Its `PresentationViewFactory` methods wrap application data in a `PresentationResult`. This is a `PresentationView` union distinguished by `type`. Use `isPresentationResult(value)` to check an unknown value.

| Method | Input | Returns |
| --- | --- | --- |
| `presentation.empty()` | None | `EmptyPresentationView` |
| `presentation.text(value)` | `string` | `TextPresentationView` |
| `presentation.record(value)` | `PresentationRecord` (named fields) or `null` | `RecordPresentationView` |
| `presentation.records(values)` | `readonly PresentationRecord[]` | `RecordsPresentationView` |
| `presentation.table(rows)` | `readonly TextTableRow[]` with string cells | `TablePresentationView` |
| `presentation.csv(rows)` | `readonly CsvRow[]` with `CsvCell` values (string, number or boolean) | `CsvPresentationView` |

#### `presentation.render(result, format?)`

`renderPresentationResult(result, format?)` returns the same string. The default format is `'table'`. Text passes through unchanged and an empty view always produces an empty string.

`presentation.formats` and `presentationFormats` list the supported `PresentationFormat` values (`'json'`, `'table'` and `'csv'`). Use `isPresentationFormat(value)` to check a value. Merge `presentationFormatOptions` into a command schema to add `--format` with a default of `'table'`.

| `presentation.renderers` method | Standalone function | String returned |
| --- | --- | --- |
| `json.render(value)` | `renderJson(value)` | JSON with two-space indentation and a trailing newline. |
| `table.render(rows)` | `renderTextTable(rows)` | Text rows with aligned columns. |
| `csv.render(rows)` | `renderCsv(rows)` | Escaped CSV with a trailing newline for nonempty input. |
| `csv.renderRow(row)` | `renderCsvRow(row)` | One escaped row without a trailing newline. |

Use `PresentationRenderers` for the renderer collection. See [presentation and output](https://woodger.org/icore/examples/presentation-output) for a complete example.

### Output

#### `createOutput(options?)`

Returns an `Output`. Both `OutputOptions` fields accept a `BackpressureTextSink`. Await each write before starting the next. Writers preserve the supplied text, including line breaks.

| Option | Default | Method | Equivalent `TextWriter` call |
| --- | --- | --- | --- |
| `stdout` | `process.stdout` | `output.write(chunk)` | `output.stdout.write(chunk)` |
| `stderr` | `process.stderr` | `output.error(chunk)` | `output.stderr.write(chunk)` |

```ts
import { createOutput, createPresentation } from 'icore';

const presentation = createPresentation();
const output = createOutput();
const users = presentation.records([{ id: 42, name: 'Alice' }]);

await output.write(presentation.render(users, 'csv'));
```

#### `createBackpressureTextWriter(sink)`

Returns a `TextWriter` with a `write(chunk: string)` method. For Node.js writable streams, it waits for the write callback and, when needed, the `drain` event. For a custom sink, it awaits a returned promise or waits for `drain` when `write` returns `false` and the sink supports `once`.

`createStdoutWriter(stdout?)` and `createStderrWriter(stderr?)` create individual writers that default to the corresponding process streams.

### Errors

#### `new IcoreError(code, message, details)`

Extends `Error`. Use the [error codes and details](./src/errors) to handle failures without parsing the human-readable `message`.

| Property | Type | Meaning |
| --- | --- | --- |
| `code` | `IcoreErrorCode` | Identifies the failure, for example `DUPLICATE_ARGUMENT`. |
| `category` | `IcoreErrorCategory` | `'usage'` for invalid input or `'definition'` for an invalid declaration. |
| `details` | `IcoreErrorDetails<Code>` | Structured fields for that code, defined by `IcoreErrorDetailsMap`. |

`isIcoreError(error)` and `IcoreError.is(error)` narrow an unknown error to `AnyIcoreError`. Pass a code as the second argument to narrow the details as well.

```ts
import { isIcoreError, parseArgv } from 'icore';

try {
  parseArgv(['--color', '--color'], { color: { type: 'boolean' } });
}
catch (error) {
  if (!isIcoreError(error, 'DUPLICATE_ARGUMENT')) {
    throw error;
  }

  console.error(error.details.argument); // --color
}
```

#### `new CliUsageError(message)`

Extends `Error`. Throw it when input violates an application rule. Both `isUsageError(error)` and `CliUsageError.isUsageError(error)` recognize this class and usage-category `IcoreError` instances.

#### `TerminalErrorPolicy`

| Optional method | Returns | Default |
| --- | --- | --- |
| `renderError(error, context)` | Complete diagnostic string, including any newlines | Error message followed by a newline. |
| `resolveExitCode(error, context)` | Numeric exit code after the diagnostic write | `1` |

`TerminalErrorContext` identifies the failing `phase` and carries the original `args`, `prepared` command or `shortcut` when available. The possible `TerminalErrorPhase` values are `prepare`, `acquire`, `execute`, `render`, `write`, `cleanup` and `external`.

## Standards

[ICORE 1](https://github.com/Woodger-Inc/icore/blob/main/docs/icore-1.md) is a working draft for Node.js CLI applications. It describes the boundary between the CLI adapter and application use cases, command selection, resource lifetimes and observable terminal behavior. Conformance depends on how the application uses the library.

Annex A compares the profile with selected conventions from two standards.

- The [POSIX Utility Syntax Guidelines](https://pubs.opengroup.org/onlinepubs/9799919799/basedefs/V1_chap12.html#tag_12_02) cover the `--` delimiter and short option groups. In `icore`, groups require explicit enablement and can contain only boolean flags.
- The [GNU Coding Standards](https://www.gnu.org/prep/standards/standards.pdf#page=16) describe long options and the `--help` and `--version` conventions. Applications enable these shortcuts and supply the text.

## License

Licensed under the [MIT License](LICENSE).
