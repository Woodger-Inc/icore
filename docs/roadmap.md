# Roadmap

This document records directional decisions that are useful for contributors but are not release changes. Release history belongs in `CHANGELOG.md`.

## Terminal error reporting

- Terminal error rendering and exit-code selection use the reusable policy contract defined in [`src/terminal/app.ts`](https://github.com/Woodger-Inc/icore/blob/main/src/terminal/app.ts).
- Built-in terminal execution and application code that creates and closes its own resources use that policy through `TerminalApp.reportError(...)`.
- Command phases distinguish preparation, acquisition, execution, rendering, writing and cleanup. The original phase survives cleanup failures. Shortcut errors carry the shortcut name. Application code outside the terminal app can report external failures.
- Help text remains application policy; `icore` only provides the extension point used to render it.
- `IcoreError` categories distinguish command-line usage failures from invalid command and option definitions.
- Application-owned semantic validation uses `CliUsageError`; `isUsageError(...)` recognizes it together with usage-category `IcoreError` instances without moving validation rules or exit-code policy into `icore`.
- `IcoreErrorDetailsMap` is the public source of truth for structured details; semantic variants use explicit discriminators instead of unrelated optional fields.
- `isIcoreError(...)` is the public type guard for an error code and its matching details type.
- `isIcoreError(...)` and `isUsageError(...)` recognize compatible branded errors from duplicate package copies through own properties keyed by their respective shared `Symbol.for(...)` symbols.
- Serialized errors crossing JSON, IPC, or worker boundaries require a separate application protocol; in-process error guards do not reconstruct them.

## Interactive terminal output and progress

- Terminal handlers return output to the app. For independent writes, await `createOutput()` operations. The application owns interactive lines, progress rendering, behavior outside a terminal and process signals.
- Applications supply resource factories and cleanup callbacks. The terminal acquires context after preparation, keeps it alive through output and closes resources in reverse registration order.
- Commands and long-running services share one registry and dispatch path. A service owns its shutdown wait and registers transport cleanup separately from context acquisition. The application defines signal policy.
- A separate `icore-terminal` package is not planned until at least two applications need the same stable interactive API.

## Alternate Command Names

- Command definitions own one main `path` and may declare alternative `aliases`.
- `name` and `path` identify the main command; `matchedPath` records the main or alternate path used for one lookup.
- Main and alternate paths share collision validation and longest-path resolution.
- The complete path comes first. Only its schema and configured shortcuts participate in tokenization. The selected route owns all subsequent validation failures.
- Commands are declared once. The registry owns prepared invocations and validates their identity before execution. A typed payload requires a producer. Invocation metadata can depend on that payload.

## Output Formats

- `record(...)` and `records(...)` are intended when JSON, table, and CSV use the same top-level fields.
- When formats need different fields or formatting, the application supplies the data for each format and selects the matching direct renderer.
- A multi-format presentation result is not planned for now. Reconsider it only if the same requirement appears independently in another application.

## Not planned

- Declarative positional schemas and `string-list` positional parsing are not planned for now. Keep list normalization, comma splitting, dedupe, and domain-specific validation in the application. Reconsider only if the same positional mechanics appear in more than one application.
