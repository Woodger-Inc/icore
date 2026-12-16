# icore

[![npm version](https://img.shields.io/npm/v/icore.svg?logo=npm&logoColor=white&color=CB3837)](https://www.npmjs.com/package/icore)
[![Node.js version](https://img.shields.io/node/v/icore.svg?logo=nodedotjs&logoColor=white&color=339933)](https://www.npmjs.com/package/icore)
[![TypeScript types](https://img.shields.io/npm/types/icore.svg?logo=typescript&logoColor=white&color=3178C6)](https://www.npmjs.com/package/icore)
[![License](https://img.shields.io/npm/l/icore.svg?color=007EC6)](LICENSE)

`icore` is a TypeScript library for building command-line interfaces in [Node.js®](https://nodejs.org/) applications.

The library selects the command, validates input, prepares the invocation, acquires context, runs the handler, delivers output and releases resources. The application supplies the business rules, resource factories, cleanup operations, help text and interactive behavior.

Upgrading from 3.x? See the [4.0 migration guide](docs/migration-4.md).

## Installation

The bundled type declarations use [`NoInfer`](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-5-4.html#the-noinfer-utility-type) and require TypeScript 5.4 or later.

```sh
npm install icore
```

## Quick Start

Define commands, collect them in a registry and pass that registry to `createTerminalApp()`.

```ts
import { createCommand, createTerminalApp } from 'icore';

const command = createCommand();

const commands = command.registry([
  command.define({
    path: ['hello'],
    options: {
      name: {
        type: 'string',
        default: 'world'
      },
      uppercase: {
        type: 'boolean'
      }
    },
    handle({ options }) {
      const greeting = `Hello, ${options.name}!`;

      return `${options.uppercase ? greeting.toUpperCase() : greeting}\n`;
    }
  })
] as const);

const app = createTerminalApp({
  commands,
  shortcuts: {
    help: () => 'Usage: hello [--name NAME] [--uppercase]\n'
  }
});

async function main(args: readonly string[]): Promise<void> {
  process.exitCode = await app.run(args);
}

void main(process.argv.slice(2));
```

Build the application and try a greeting.

```console
$ node dist/cli.js hello
Hello, world!

$ node dist/cli.js hello --name Alice --uppercase
HELLO, ALICE!
```

The `options` object describes arguments accepted after `hello`. The `handle` function receives their parsed values.

Put the complete command path first, as in `users get --id 42`. The registry selects the longest matching path or alias before parsing options. A failure belongs to that path. `app.run(args)` returns a process exit code after the final write and cleanup.

```mermaid
flowchart LR
    prepare["Validate input<br/>and prepare the command"] --> context["Acquire context"]
    context -->|handle| output["Write any output"]
    context -->|serve| service["Wait for shutdown"]
    output --> cleanup["Run cleanups<br/>in reverse order"]
    service --> cleanup
```

## Command lifecycle

1. Use `createCommand.withTypes<Bindings>({ metadataRequired: true })` to bind the application context, result and metadata. Declare aliases in `define()` and register the returned descriptors with the same builder.
2. Pass the original argv to `app.run(args)`. Configure `shortcuts.help` and `shortcuts.version` on the app to handle these flags without opening resources. Shared execution options belong in the command schema.
3. Use `define({ path, options, handle })` for direct commands. For prepared input use `define(spec, behavior)`. Put `prepare` in the first argument. The second receives the inferred payload in both the handler and the optional `resolveMetadata(payload, metadata)`, in either declaration order.
4. Acquire application services in `createContext(prepared, scope)`. Register each cleanup with `scope.defer()` as soon as the resource is available.
5. Choose one handler. `handle` returns text, a presentation result, an async iterable of strings or no output. For a [long-running service](docs/migration-4.md#commands-and-services), `async serve(input, scope)` waits for shutdown and returns no value. Both use the same registry and `app.run(args)`.
6. The terminal keeps the context open through the final write or service completion, runs cleanups in reverse order and reports any failure through the error policy.

See the [complete example](docs/migration-4.md#managed-execution) for resource ownership and failure handling.

For a custom host, use `commands.prepare(args)` followed by `commands.run(prepared, context)` on the same registry. A mixed registry requires a context valid for every possible handler. Narrow the prepared command with `isPreparedCommandName` to supply a route-specific context. The host owns output and context cleanup. Direct runners still await `serve` and release its resources.

## Output

Use `createPresentation()` for JSON, table and CSV presentation results. The direct renderers `renderJson`, `renderTextTable` and `renderCsv` produce text. Await `createOutput()` writes when writing outside a handler. The application owns interactive progress, process signals and the content of each message.

## Errors

`IcoreError` describes invalid command lines and invalid command definitions. Use `isIcoreError(...)` to inspect one and `isUsageError(...)` to identify errors caused by user input. For application-specific input rules, throw `CliUsageError`. The current error types and codes are defined in [the error source files](https://github.com/Woodger-Inc/icore/tree/main/src/errors).

Release history is in [CHANGELOG.md](CHANGELOG.md). Design decisions are in [docs/roadmap.md](docs/roadmap.md).

See the [development policies](https://woodger.org/development) for contributor guidelines.

Licensed under the [MIT License](LICENSE).
