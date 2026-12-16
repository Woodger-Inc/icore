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

Start with the five calls below to follow the [Quick Start](#quick-start) from the declaration of `hello` to its exit code.

| Call | What it does |
| --- | --- |
| [`const command = createCommand()`](#createcommand) | Creates the builder you use to declare commands. |
| [`const hello = command.define(definition)`](#commanddefinedefinition) | Describes what `hello` accepts and what it does. |
| [`const commands = command.registry([hello])`](#commandregistrydefinitions) | Collects the commands the user can invoke. |
| [`const app = createTerminalApp({ commands })`](#createterminalappoptions) | Connects the registry to the terminal. |
| [`await app.run(args)`](#apprunargs) | Parses the arguments, calls the handler, writes the result and returns an exit code. |

- **Configure a command** · [Options](#option-schemas) · [Grouped flags and repeatable options](#grouped-flags-and-repeatable-options) · [Help and version](#help-and-version)
- **Run application code** · [Prepare input](#commanddefinespec-behavior) · [Open and close resources](#resource-management) · [Run a service](#serveinput-scope)
- **Control terminal output** · [Presentation](#presentation) · [Output](#output) · [Errors](#errors)
- **Use individual parts** · [Run commands directly](#direct-execution) · [Standalone functions](#standalone-functions) · [Parse arguments](#argument-parsing) · [TypeScript types](#typescript-types)

### Command definition

#### `createCommand()`

Returns a `Command` builder. If your commands share dependencies, see [`createCommand.withTypes`](#resource-management).

The snippets from here through [`app.run`](#apprunargs) form one ES module, a simplified version of the `hello` CLI.

```ts
import { createCommand, createTerminalApp } from 'icore';

const command = createCommand();
```

#### `command.define(definition)`

Declares one command. The `definition` object needs a path, an option schema and exactly one handler. Use `handle` for a command that returns a result or [`serve`](#serveinput-scope) for a service that waits for shutdown.

```ts
const hello = command.define({
  path: ['hello'],
  options: { name: { type: 'string', default: 'world' } },
  handle({ options }) {
    return `Hello, ${options.name}!\n`;
  }
});
```

**Returns** a `DefinedCommand`. Pass this object directly to `command.registry`. A copy made with object spread loses the link to the handler.

| Field | Example | Meaning |
| --- | --- | --- |
| `path` | `['users', 'show']` | Required. Each word in `users show` is a separate string. Words cannot contain whitespace or start with `-`. |
| `options` | `{ name: { type: 'string' } }` | Required. Declares [accepted options](#option-schemas). Use `{}` for none. |
| `aliases` | `[['user'], ['u', 'show']]` | Optional alternative paths for the same command. |
| `allowExtraPositionals` | `true` | Accepts extra words after the path. Defaults to `false`. |
| `allowGroupedFlags` | `true` | Accepts [groups such as `-abc`](#grouped-flags-and-repeatable-options). Defaults to `false`. |
| `metadata` | `{ file: 'package.json' }` | Optional data for [context creation](#resource-management). A typed builder can require it. |

#### `handle(input)`

Receives validated input. Return text, a [presentation result](#presentation), an async iterable of strings or nothing. The terminal awaits promises and writes text exactly as returned. Include `\n` when you want a line break.

The `name` option above has a default. Use `input.provided` when it matters whether the user typed the value.

| Invocation | `input.options.name` | `input.provided.name` | Output |
| --- | --- | --- | --- |
| `hello` | `'world'` | `false` | `Hello, world!` |
| `hello --name world` | `'world'` | `true` | `Hello, world!` |
| `hello --name Alice` | `'Alice'` | `true` | `Hello, Alice!` |

- `input.positionals` contains words left after the path and options.
- `input.payload` holds the value returned by [`prepare`](#commanddefinespec-behavior), if supplied.
- `input.context` holds the dependencies supplied by [`createContext`](#resource-management) or a [direct caller](#direct-execution).

#### `serve(input, scope)`

Use `async serve` instead of `handle` for a long-running service. It receives the same input and a [cleanup scope](#scopedefercleanup). Keep its `Promise<void>` pending until shutdown. The service controls its output and process signals.

### Command registry

#### `command.registry(definitions)`

Accepts an array of commands and services. Returns a `Commands` object for [`createTerminalApp`](#createterminalappoptions). Each path and alias must be unique.

```ts
const commands = command.registry([hello]);
```

- `commands.definitions` lists the original commands in registration order.
- `commands.names` lists canonical names, here `['hello']`. Path words are joined by spaces. Aliases are excluded.

The registry selects the longest matching path. If you register both `users` and `users show`, a missing option on `users show` produces an error for that command. See [command resolution](https://woodger.org/icore/reference/command-resolution).

### Terminal application

#### `createTerminalApp(options)`

Creates a `TerminalApp`. The only required field for `hello` is `commands`. Add callbacks and adapters as needed.

```ts
const app = createTerminalApp({
  commands,
  shortcuts: {
    help: () => 'Usage: hello [--name NAME]\n',
    version: () => '1.0.0\n'
  }
});
```

| Field | When to set it | Default |
| --- | --- | --- |
| `commands` | Always pass the registry. | Required |
| `createContext(prepared, scope)` | Supply [dependencies](#resource-management) to the handler. | Required if the shared context cannot be `undefined` |
| `shortcuts` | Respond to [help and version](#help-and-version) requests. | Disabled |
| `presentation` | Supply a [presentation](#presentation) object. | `createPresentation()` |
| `resolveFormat(prepared)` | Choose a format for a presentation result. | A supported `options.format`, otherwise `'table'` |
| `output` | Redirect [stdout or stderr](#output). | `createOutput()` |
| `errorPolicy` | Customize [diagnostics and exit codes](#errors). | Error message on stderr and exit code `1` |

The app exposes `app.commands`, `app.presentation` and `app.output` as read-only properties.

#### `app.run(args)`

- `args` (read-only string array) starts with the command path or a shortcut. In Node.js, pass `process.argv.slice(2)` once in your entry point.
- **Returns** a `Promise<number>`. Success produces `0`. On failure, the terminal finishes cleanup, writes a diagnostic and returns the configured error code. A failed diagnostic write rejects the promise.

```ts
process.exitCode = await app.run(['hello', '--name', 'Alice']);
```

The terminal writes `Hello, Alice!` followed by a newline. The promise resolves to `0`.

#### Help and version

Each enabled shortcut reserves its long and short names. Its callback returns text or a promise of text. The terminal skips `prepare`, `createContext` and the command handler.

- `shortcuts.help({ path, command })` handles `--help` and `-h`. The path preserves the alias the user typed. Root and group help receive `command: undefined`.
- `shortcuts.version()` handles `--version` and `-v`.

A conflicting command option fails at startup. Requesting both shortcuts in one invocation is an error. See the [terminal app example](https://woodger.org/icore/examples/terminal-app).

### Option schemas

Each key in `definition.options` names a long option. For example, `limit: { type: 'number', alias: 'n' }` accepts both `--limit 10` and `-n 10`. The handler reads the number `10` from `input.options.limit`.

| Field | Meaning | Default |
| --- | --- | --- |
| `type` | `'string'`, `'number'` or `'boolean'` | Required |
| `alias` | One unique, case-sensitive ASCII letter without `-` | None |
| `required` | Reject omission unless a default is available | `false` |
| `default` | Value to validate and use when omitted | `undefined` |
| `multiple` | Collect a read-only array of strings or numbers | `false` |

#### `StringOption`

`{ type: 'string', choices: ['red', 'blue'] }` accepts `red` or `blue`. Omit `choices` to accept any nonblank string. Whitespace is preserved and matching is case-sensitive.

#### `NumberOption`

`{ type: 'number', integer: true, min: 1, max: 100 }` accepts integers from `1` through `100`.

- By default, finite decimal numbers can include a leading minus and a fractional part. A leading plus, redundant leading zeros and exponents are invalid.
- `integer: true` requires a safe integer with no nonzero fractional digits.
- `min` and `max` set inclusive bounds. `choices` restricts the value to a list of numbers.

#### `BooleanOption`

With `color: { type: 'boolean' }`, `--color` means `true`, `--no-color` means `false` and omission gives `undefined`. Set `syntax: 'flag'` to allow only the positive form. Explicit values such as `--color=false` are invalid.

#### `mergeOptionsSchema(schema, ...schemas)`

Combines [option schemas](https://woodger.org/icore/reference/option-schemas) into a new object. The last definition of each name replaces the entire earlier definition. For example, `mergeOptionsSchema(options, presentationFormatOptions)` adds [`--format`](#presentation) to a command.

#### Grouped flags and repeatable options

Set `allowGroupedFlags` on the command. Set `multiple` on each string or number option that can occur more than once.

```ts
import { createCommand, createTerminalApp } from 'icore';

const command = createCommand();
const list = command.define({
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

const app = createTerminalApp({ commands: command.registry([list]) });
process.exitCode = await app.run(process.argv.slice(2));
```

For `list -abc -t red --tag=blue -t red --id 7` the handler receives these values.

| Arguments | Handler input |
| --- | --- |
| `-abc` | `all`, `brief` and `color` are `true`. |
| `-t red --tag=blue -t red` | `tag` is `['red', 'blue', 'red']`. Order and duplicates are preserved. |
| `--id 7` | `id` is `[7]`, even for one occurrence. |

Every letter in a group must name a boolean flag. Repeating a flag or single-value option raises `DUPLICATE_ARGUMENT`. A value-taking option consumes its next token, so `--tag -abc` supplies one tag named `-abc`.

Each occurrence contributes one value. Commas stay in the value. An explicit list replaces the whole default array. With no arguments, `list` gets `tag: []` and `id: undefined`.

### Preparing input

#### `command.define(spec, behavior)`

Use this form to turn CLI values into application input **before opening resources**. If `prepare` throws, the terminal skips `createContext` and the handler.

- `spec` contains the [command fields](#commanddefinedefinition) and `prepare({ options, provided, positionals })`. The terminal awaits the result of `prepare` and passes it to the handler as `input.payload`.
- `behavior` contains `handle` or `serve`. Both receive the prepared payload alongside the original validated options.

```ts
import { createCommand, createTerminalApp } from 'icore';

const command = createCommand();
const greet = command.define({
  path: ['greet'],
  options: { name: { type: 'string', multiple: true, required: true } },
  prepare({ options }) {
    return options.name.join(' and ');
  }
}, {
  handle({ payload }) {
    return `Hello, ${payload}!\n`;
  }
});

const app = createTerminalApp({ commands: command.registry([greet]) });
await app.run(['greet', '--name', 'Alice', '--name', 'Bob']); // Hello, Alice and Bob!
```

Here `options.name` is `['Alice', 'Bob']` and `payload` is the string `'Alice and Bob'`. Both forms of `command.define` return a `DefinedCommand`.

If the payload determines which resources to open, add `resolveMetadata(payload, metadata)` to `behavior`. It returns the metadata for `createContext`. TypeScript infers the payload type for both `resolveMetadata` and the handler regardless of declaration order. See the [command lifecycle](https://woodger.org/icore/reference/command-lifecycle).

### Resource management

#### `createCommand.withTypes<Bindings>(options?)`

Use a typed builder when commands share dependencies. Its `registry` and `run` methods accept only commands created by that builder. Pass `{ metadataRequired: true }` to require metadata on every command and after metadata resolution.

In the `size` command below, `metadata` names a file, `createContext` opens it and `handle` receives the open file as `context`.

#### `createContext(prepared, scope)`

This callback belongs to `createTerminalApp`. Read the validated arguments and metadata from `prepared`. Return the dependencies for the handler, directly or in a promise.

#### `scope.defer(cleanup)`

Registers a callback on the current `ResourceScope`. Call it as soon as a resource is available, while `createContext` or `serve` is running. A cleanup may be synchronous or return a `Promise<void>`.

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

### Presentation

#### `createPresentation()`

Returns a `Presentation` object. Use it to support several output formats with one handler. The handler chooses which fields to show. The terminal converts them to the format selected by the user.

```ts
import {
  createCommand,
  createPresentation,
  createTerminalApp,
  presentationFormatOptions
} from 'icore';

const command = createCommand();
const presentation = createPresentation();
const users = command.define({
  path: ['users'],
  options: presentationFormatOptions,
  handle() {
    return presentation.records([{ id: 42, name: 'Alice' }]);
  }
});

const app = createTerminalApp({ commands: command.registry([users]), presentation });
await app.run(['users', '--format', 'csv']);
```

```text
id,name
42,Alice
```

Each method below creates a `PresentationResult`. Use `isPresentationResult(value)` to check an unknown value.

| Method | Input | Returns |
| --- | --- | --- |
| `presentation.empty()` | None | `EmptyPresentationView` |
| `presentation.text(value)` | `string` | `TextPresentationView` |
| `presentation.record(value)` | `PresentationRecord` (named fields) or `null` | `RecordPresentationView` |
| `presentation.records(values)` | `readonly PresentationRecord[]` | `RecordsPresentationView` |
| `presentation.table(rows)` | `readonly TextTableRow[]` with string cells | `TablePresentationView` |
| `presentation.csv(rows)` | `readonly CsvRow[]` with `CsvCell` values (string, number or boolean) | `CsvPresentationView` |

#### `presentation.render(result, format?)`

Call this method to get a string without writing to stdout. The standalone function `renderPresentationResult(result, format?)` does the same. The default format is `'table'`. Text passes through unchanged and an empty view always produces an empty string.

`presentation.formats` and `presentationFormats` list the supported `PresentationFormat` values (`'json'`, `'table'` and `'csv'`). Use `isPresentationFormat(value)` to check a value. Merge `presentationFormatOptions` into a command schema to add `--format` with a default of `'table'`.

| `presentation.renderers` method | Standalone function | String returned |
| --- | --- | --- |
| `json.render(value)` | `renderJson(value)` | JSON with two-space indentation and a trailing newline. |
| `table.render(rows)` | `renderTextTable(rows)` | Text rows with aligned columns. |
| `csv.render(rows)` | `renderCsv(rows)` | Escaped CSV with a trailing newline for nonempty input. |
| `csv.renderRow(row)` | `renderCsvRow(row)` | One escaped row without a trailing newline. |

See the [presentation reference](https://woodger.org/icore/reference/presentation-primitives) and the [output example](https://woodger.org/icore/examples/presentation-output).

### Output

#### `createOutput(options?)`

Returns an `Output` for writing directly to streams. In a terminal command, return the result from `handle` and let `app.run` write it once.

```ts
import { createOutput } from 'icore';

const output = createOutput();

await output.write('Alice\n');
await output.error('Skipped one invalid record.\n');
```

Both `OutputOptions` fields accept a `BackpressureTextSink`. Await each write before starting the next. Writers preserve the supplied text, including line breaks.

| Option | Default | Method | Equivalent `TextWriter` call |
| --- | --- | --- | --- |
| `stdout` | `process.stdout` | `output.write(chunk)` | `output.stdout.write(chunk)` |
| `stderr` | `process.stderr` | `output.error(chunk)` | `output.stderr.write(chunk)` |

#### `createBackpressureTextWriter(sink)`

Returns a `TextWriter` with a `write(chunk: string)` method. For Node.js writable streams, it waits for the write callback and, when needed, the `drain` event. For a custom sink, it awaits a returned promise or waits for `drain` when `write` returns `false` and the sink supports `once`.

`createStdoutWriter(stdout?)` and `createStderrWriter(stderr?)` create individual writers that default to the corresponding process streams. See [output writers](https://woodger.org/icore/reference/output-writers) for custom sinks.

### Errors

`app.run` handles command failures through the [error policy](#terminalerrorpolicy). When you call a parser or a command directly, catch errors in your own code.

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

### Direct execution

Use `app.run(args)` for a CLI. For a test or a [custom host](https://woodger.org/icore/examples/custom-command-flow), you may want to inspect the selected command or use its result directly.

| Call | Who creates and releases the context? | What do you get back? |
| --- | --- | --- |
| `app.run(args)` | Terminal | Exit code after output and cleanup |
| `app.runPrepared(prepared)` | Terminal | Same exit code behavior, using input you already prepared |
| `commands.runFromArgs(args, context)` | Caller | Handler result |
| `commands.run(prepared, context)` | Caller | Handler result without parsing again |
| `command.run(hello, args, context)` | Caller | Result of a single command without registering it first |

#### `commands.prepare(args)`

Parses and validates the arguments, then runs `prepare` and `resolveMetadata` if present. Returns a `Promise<PreparedCommand>` without creating context or calling the handler.

#### `commands.run(prepared, context)`

Runs a command you already prepared. Pass the original object back to the same registry. Supply `undefined` when the command needs no dependencies.

To try this with the [`hello` registry](#commandregistrydefinitions), import only `createCommand` and replace `createTerminalApp` and `app.run` with these lines.

```ts
const prepared = await commands.prepare(['hello', '--name', 'Alice']);
const text = await commands.run(prepared, undefined);

console.log(prepared.name); // hello
console.log(text.trim()); // Hello, Alice!
```

Direct runners return a promise of the handler result and reject on failure. Your code handles output and releases the context. The runner still awaits `serve` and releases service resources.

#### Inspecting a command

Use `commands.resolve(positionals)` for previously parsed positional arguments or `commands.resolveFromArgs(args)` for a full argument list. Both return a `ResolvedCommand` without validating option values or invoking hooks.

For `users show` invoked through the alias `user`, `name` is `'users show'`, `path` is `['users', 'show']` and `matchedPath` is `['user']`. The result also includes the `command` and remaining `positionals`. Preparation adds `options`, `provided`, `payload` and `metadata`.

- `isCommandName(commands.registry, value)` checks a canonical name.
- `isPreparedCommandName(prepared, name)` narrows the prepared command by canonical name, even for an alias. Until narrowed, the supplied context must satisfy every possible handler.

#### Terminal methods for prepared commands

| Method | Behavior |
| --- | --- |
| `app.prepare(args)` | Returns a `Promise<PreparedCommand>`. Rejects invalid input and shortcuts. Use `app.run` for help and version. |
| `app.runPrepared(prepared)` | Creates context, executes, writes output and cleans up. Returns a `Promise<number>`. |
| `app.writePreparedOutput(prepared, output)` | Writes an existing result. Returns a `Promise<void>` and rejects with the original error. |
| `app.tryWritePreparedOutput(prepared, output)` | Returns a `Promise<TerminalOutputAttempt>` with `{ ok: true }` or `{ ok: false, phase, error }`. The phase is `render` or `write`. |
| `app.reportError(error, context?)` | Writes a diagnostic and returns a `Promise<number>`. The default phase is `external`. |

Both output methods bypass the error policy. Some output may already have reached stdout when a write fails. See [two-phase execution](https://woodger.org/icore/reference/two-phase-primitives).

#### Standalone functions

You can also import the three builder functions directly from `icore`. For example, `defineCommand(definition)` does the same work as `command.define(definition)`.

For the methods on `commands`, pass `commands.registry` as the first argument to the standalone function. You can also create this `CommandRegistry` with `defineCommandRegistry(definitions)`. Its `commands` and `commandNames` fields list descriptors and canonical names.

| Method | Standalone function |
| --- | --- |
| `command.define(definition)` | `defineCommand(definition)` |
| `command.define(spec, behavior)` | `defineCommand(spec, behavior)` |
| `command.registry(definitions)` | `createCommands(definitions)` |
| `command.run(hello, args, context)` | `runCommand(hello, args, context)` |
| `commands.resolve(positionals)` | `resolveCommand(registry, positionals)` |
| `commands.resolveFromArgs(args)` | `resolveCommandFromArgs(registry, args)` |
| `commands.prepare(args)` | `prepareCommandFromArgs(registry, args)` |
| `commands.run(prepared, context)` | `runPreparedCommand(registry, prepared, context)` |
| `commands.runFromArgs(args, context)` | `runCommandFromRegistry(registry, args, context)` |

### Argument parsing

`parseArgv` separates option tokens from positional arguments. `parseOptions` converts the tokens to validated values. Use these functions to [parse arguments](https://woodger.org/icore/reference/cli-argument-syntax) outside a command. `app.run` already performs both steps.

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

console.log(raw.options['limit']); // "10" before validation
console.log(options.limit, provided.limit, raw.positionals[0]); // 10 true -file
```

### TypeScript types

TypeScript infers the types in the examples. Import these types from `icore` when you need an explicit annotation. See the [package entry point](./src/index.ts) for all exports.

| What you want to describe | Types |
| --- | --- |
| A command declaration | `CommandDefinition` for one argument, `CommandSpec` and `CommandBehavior` for two |
| Shared application types | `CommandTypeBindings` supplies `context`, `result` and `metadata` to a `BoundCommand` builder. Include `undefined` in `result` for services. Use `BoundCommandDefinition` for exported declarations. |
| A route | `CommandPath` lists path words. `CommandName<C>` is the canonical name. `CommandAcceptedPath<C>` includes aliases. `PreparedRoute<C>` describes one member of the `PreparedCommand` union. |
| Callback input | `PreparedCommandInput` for `prepare`. `CommandInput` adds `payload` and `context` for `handle` and `serve`. |
| Types from a command `C` | `CommandContext<C>`, `CommandPayload<C>` and the awaited `CommandResult<C>`. `SharedCommandContext<C>` satisfies all handlers in a union. |
| Options | An `OptionsSchema` maps names to `OptionDefinition` values. `InferOptions` and `InferProvidedOptions` give the values and presence flags. `MergeOptionsSchemas` combines schema types. Use `as const` to preserve literal choices. |
| Terminal configuration | `TerminalAppOptions` describes the app settings, including `TerminalShortcuts`. |
| Handler output | `TerminalCommandOutput` covers strings, `AsyncIterable<string>`, `PresentationResult` and `undefined`. `isTerminalCommandOutput(value)` checks the shape. The writer checks each streamed chunk. |
| Presentation | `PresentationViewFactory` creates a `PresentationView` distinguished by `type`. `PresentationRenderers` describes the available renderers. |

## Standards

[ICORE 1](https://github.com/Woodger-Inc/icore/blob/main/docs/icore-1.md) is a working draft for Node.js CLI applications. It describes the boundary between the CLI adapter and application use cases, command selection, resource lifetimes and observable terminal behavior. Conformance depends on how the application uses the library.

Annex A compares the profile with selected conventions from two standards.

- The [POSIX Utility Syntax Guidelines](https://pubs.opengroup.org/onlinepubs/9799919799/basedefs/V1_chap12.html#tag_12_02) cover the `--` delimiter and short option groups. In `icore`, groups require explicit enablement and can contain only boolean flags.
- The [GNU Coding Standards](https://www.gnu.org/prep/standards/standards.pdf#page=16) describe long options and the `--help` and `--version` conventions. Applications enable these shortcuts and supply the text.

## License

Licensed under the [MIT License](LICENSE).
