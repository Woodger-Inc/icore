# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Historical entries before this file was introduced were reconstructed from npm publish metadata and local git history. Older entries are intentionally conservative.

Version boundaries from `1.0.12` through `1.0.19` were checked against npm `gitHead` metadata and local git history.

## [Unreleased]

## [4.1.2] - 2026-12-16

This patch updates the documentation. The runtime, public TypeScript declarations and dependencies are unchanged from 4.1.1.

### Added

- Added an [API reference](readme.md#api-reference) to the README. It follows a command from definition to execution and shows how to prepare input, manage resources and run commands directly.

### Changed

- Aligned [ICORE 1, Working Draft 0.1](https://github.com/Woodger-Inc/icore/blob/4.1.2/docs/icore-1.md) with the Woodger Inc. template for organizational standards. Added a linked table of contents and cross-references between clauses, figures and tables.

### Fixed

- Gave [Table B.2](https://github.com/Woodger-Inc/icore/blob/4.1.2/docs/icore-1.md#table-b-2) its own number and title. Figure 2 and clause B.1 now link directly to the table.

## [4.1.1] - 2026-12-16

This release updates the documentation and npm package contents. The runtime and public TypeScript declarations are unchanged.

### Added

- Added [ICORE 1, Working Draft 0.1](https://github.com/Woodger-Inc/icore/blob/4.1.1/docs/icore-1.md) to the repository. It proposes requirements for CLI architecture, invocation and execution, with diagrams and conformance examples.

### Changed

- Excluded `docs/` from the npm package and removed the `directories.doc` entry. The README links to the roadmap on GitHub.
- Retired the 4.x migration guide from the current documentation. The 4.0.0 and 4.1.0 entries below link to the guides for those releases.

## [4.1.0] - 2026-12-16

**TypeScript compatibility warning.** This minor release includes breaking changes to public types. Both CLI features are opt-in, but existing TypeScript code may need changes even when the features are disabled. See the [4.1 migration notes](https://github.com/Woodger-Inc/icore/blob/4.1.0/docs/migration-4.md#upgrading-from-40-to-41).

### Added

- Enable grouped short boolean flags with `allowGroupedFlags: true` on a command or service. Standalone callers can pass this setting in the third argument to `parseArgv`.
- Collect repeated string and number options with `multiple: true`. Short and long forms share a read-only array. Each value is validated in input order.

### Changed

- `RawOptionValue` now includes `readonly (string | boolean)[]`. Defaults for `StringOption` and `NumberOption` can be arrays. See [grouped flags and repeatable options](readme.md#grouped-flags-and-repeatable-options).
- Error handlers that switch on `details.expected` should handle `'nonempty array'` for `INVALID_OPTION_TYPE` and `'array'` for `INVALID_OPTION_DEFAULT`.
- Centralized command routing and derived terminal error phases from the command lifecycle.
- Updated the repository URL to [Woodger-Inc/icore](https://github.com/Woodger-Inc/icore).
- Updated FWA to 2.2.0 and Oxlint to 1.98.0.

### Fixed

- TypeScript now rejects calls that lose a handler's required context by widening its descriptor to `DefinedCommand`.

## [4.0.0] - 2026-12-12

See the [migration guide](https://github.com/Woodger-Inc/icore/blob/4.0.0/docs/migration-4.md) for the new declaration and execution contracts.

### Removed

- Removed the `CommandResolutionOptions` type and the `strict` flag. All commands now require the full path before options.
- Removed the context argument from `app.run` and `app.runPrepared`. Supply a `createContext` factory when constructing the terminal app.

### Changed

- Type declarations now use `NoInfer` and require TypeScript 5.4 or later.
- Select the longest command path before parsing options. Validation failures stay with that path.
- Register opaque command descriptors. Bound registries and direct runners accept only descriptors from their builder. Pass `metadataRequired` to the builder at runtime.
- Bind terminal dependencies at construction. The public app interface, registry lists, paths, aliases and option schemas are read-only in TypeScript and at runtime.
- Use `define(spec, behavior)` for prepared commands. The first argument produces the payload and the second consumes it. Definitions without preparation keep the single-argument form.
- Require the payload producer and validate the issuing registry on every prepared execution. The low-level `runPreparedCommand` takes the registry first.
- Terminal handlers return supported output only. Mixed command registries require a common context until narrowed.
- Enforce safe integers and reject decimal fractions that would round to integers. Invalid integer input retains its original text in structured details.
- Updated the development toolchain to `@types/node` 26.6.12, FWA 2.1.6, and Oxlint 1.97.0.

### Added

- Infer the prepared payload for `resolveMetadata` and the handler in either declaration order.
- Register long-running services with `serve(input, scope)` alongside ordinary commands. All runners await service completion and release service resources before context dependencies.
- Dispatch configured help and version shortcuts in the same parse as command options.
- Register cleanup through `scope.defer()`. Report acquisition and cleanup failures with their own phases and preserve the primary failure during cleanup.

### Fixed

- Await Node writable callbacks as well as backpressure and reject writes to failed streams.
- Check code-specific error details at construction and in error guards, including errors from another package copy.
- Reject missing path and alias segments at definition time so that an incomplete route cannot shadow a shorter command.

## [3.0.2] - 2026-12-02

### Changed

- Moved the bundled CLI examples to the project website and linked the README to the command reference and development policies.
- Documented how to narrow a prepared command when handlers in the same registry require different context types.
- Updated the development toolchain to `@types/node` 26.6.11, Oxlint 1.96.0, and `oxlint-tsgolint` 7.0.2009.

### Fixed

- Fixed non-strict command resolution when a leading flag caused a positional argument to be mistaken for another command.

## [3.0.1] - 2026-10-22

### Added

- Added `IcoreError.is(...)` and `CliUsageError.isUsageError(...)` as static error guards while preserving the existing standalone guards.
- Added `TerminalApp.tryWritePreparedOutput(...)` and `TerminalOutputAttempt` to retain original output errors with their `render` or `write` phase for reporting after application-owned cleanup.

### Fixed

- Allowed terminal apps with an empty command registry to report errors with caller-provided prepared command contexts without type assertions.

## [3.0.0] - 2026-10-18

### Removed

- Removed the deprecated terminal output and progress compatibility APIs. Applications now own interactive terminal output and progress lifecycle directly.

### Changed

- Reorganized published Consumer examples under `docs/examples` and added table, JSON, and CSV output examples.
- Updated the development toolchain to `@types/node` 26.6.5, FWA 2.1.5, Oxlint 1.88.0, and `oxlint-tsgolint` 7.0.2004.

## [2.2.4] - 2026-10-02

### Changed

- Updated the development toolchain to Oxlint 1.86.0, `oxlint-tsgolint` 7.0.2003, and `@types/node` 26.6.4.

### Fixed

- Continued non-strict command resolution after usage parsing failures in unrelated schemas while preserving selected-command and definition errors.
- Correlated prepared-command facade context and result types with the selected command, rejecting incompatible contexts after narrowing.
- Rejected writes to already destroyed or ended Node streams instead of waiting indefinitely for drain.
- Rendered missing own record fields as empty table and CSV cells instead of reading inherited properties.
- Rendered large text tables without exceeding the JavaScript function argument limit.
- Rejected non-string async output chunks during writing, consistently for built-in and caller-owned terminal flows.
- Corrected consumer lifecycle examples for aggregate errors, cleanup failures, and writable-stream lifecycle hooks.

## [2.2.3] - 2026-08-12

### Changed

- Updated the development toolchain to Oxlint 1.78.0 and FWA 2.1.4.
- Replaced category-driven Oxlint presets with an explicit, project-audited error-level rule set and narrow compatibility exceptions.

## [2.2.2] - 2026-08-07

### Changed

- Replaced Biome with Oxlint for development linting, retaining native equivalents of the explicitly configured checks and adding a curated type-aware pass for asynchronous control flow and exhaustive switches while leaving type checking to TypeScript.
- Standardized development and CI dependency installation on npm, replaced `yarn.lock` with `package-lock.json`, and made alternative package managers unsupported.

### Fixed

- Reported options interrupting a matching multi-segment registry command path as `UNEXPECTED_ARGUMENT` in strict mode, consistently with direct command execution.
- Corrected the npm package description to refer to application logic.

## [2.2.1] - 2026-08-01

### Changed

- Updated the project documentation.

## [2.2.0] - 2026-07-30

### Added

- Explicitly supported an empty command registry for bootstrap-only `TerminalApp` presentation, output, and error reporting before the full command registry is loaded.

### Changed

- Replaced ESLint with Biome for development linting while preserving the previous error-level checks where Biome defaults to warning or info.
- Updated the development toolchain to TypeScript 7.0.2 and FWA 2.1.0. The test runner no longer depends on the project's TypeScript compiler API.
- Committed `yarn.lock` for reproducible development and CI installs while keeping it excluded from the published npm package.
- Refined the npm description and keywords around typed CLI command mechanics.
- Moved published Consumer examples under `docs/examples/`, added package documentation metadata, and kept contributor policies out of the npm package.

## [2.1.0] - 2026-07-28

### Changed

- Added a production lifecycle example where a pre-bound command result combines terminal output with an application-owned long-running command handle.
- Exposed only the package root through the package `exports` map. Internal module paths are no longer importable.

### Removed

- Removed transitional recognition of unbranded `2.0.x` error instances. Cross-copy error guards now require stable runtime brands.

## [2.0.5] - 2026-07-25

### Added

- Added `createCommand.withTypes<...>()` for fixing application-level command context, result, and metadata types while retaining per-command schema, path, alias, payload, and result inference.
- Added opt-in required command metadata through the bound builder's `metadataRequired: true` type binding.

### Changed

- Reorganized the primary documentation route around a production CLI lifecycle with global shortcuts, preparation, metadata-driven resources, execution, output, cleanup, and shared error reporting.
- Replaced the global help/version example's manual alias normalization and option filtering with schema aliases and `parseOptionsSubsetDetailed(...)`.
- Clarified metadata-driven help, presentation projection choices, and the non-serializing boundary of backpressure-aware output writers.
- Refined npm package metadata around dependency-free typed command routing, option parsing, and terminal output mechanics.

## [2.0.4] - 2026-07-25

### Fixed

- Recognized compatible `IcoreError` and `CliUsageError` instances created by another physical package copy, including validated unbranded `2.0.x` errors.

## [2.0.3] - 2026-07-25

### Added

- Added first-class command path aliases with canonical command identity and literal `matchedPath` values on resolved and prepared commands.
- Added collision validation and longest-path resolution across canonical and alias paths without duplicating command definitions.

### Changed

- `ResolvedCommand` and `PreparedCommand` now require `matchedPath`; callers constructing these public values directly must provide the path used for resolution.

### Deprecated

- Deprecated `createTerminalOutput`, its interactive line contracts, and the terminal progress contracts. They remain available as `2.x` compatibility exports, but new consumers should use `createOutput()` and own interactive output and progress rendering in the application. The deprecated exports will be removed in the next major release.

### Fixed

- Rejected options placed between segments of a multi-segment command path when direct `runCommand(...)` execution uses strict mode.
- Parsed each canonical command definition at most once per non-strict resolution, regardless of its number of aliases.

## [2.0.2] - 2026-07-24

### Added

- Added `CliUsageError` for application-owned semantic CLI validation and `isUsageError(...)` for recognizing it together with usage-category `IcoreError` instances.
- Added `isTerminalCommandOutput(...)` as the runtime guard corresponding to `TerminalCommandOutput` for caller-owned command lifecycles.
- Added `createTerminalOutput()` with shared ordered stdout, independent stderr, atomic interactive line operations, barrier flushing, and sticky failures.
- Added generic `createTerminalProgress()` with throttled redraws, derived percentage and ETA snapshots, replaceable rendering, width truncation, and asynchronous idempotent close.
- Added deterministic terminal count and duration formatters for progress and final reports.

## [2.0.1] - 2026-07-16

### Fixed

- Built package output automatically before npm and Yarn packing.
- Preserved option names that overlap properties inherited from `Object.prototype`.
- Rejected malformed nested records, table rows, and CSV rows in presentation result guards.
- Quoted CSV cells containing carriage returns.
- Rejected backpressured writes when EventEmitter-compatible sinks error or close before `drain`.
- Rejected top-level values without a JSON representation instead of emitting invalid JSON text.

## [2.0.0] - 2026-07-14

### Added

- Added reusable terminal error rendering and exit-code policy with prepare, execute, render, write, and external phase context.
- Added `TerminalApp.reportError(...)` for caller-owned lifecycle flows that need the same stderr and exit-code behavior as `run(...)` and `runPrepared(...)`.
- Added `IcoreError.category` to distinguish usage failures from invalid command and option definitions.
- Added the public `IcoreErrorDetailsMap`, generic `IcoreErrorDetails<TCode>`, and distributed `AnyIcoreError` contracts for code-specific error details.
- Added `isIcoreError(...)` overloads for narrowing any `IcoreError` or one exact error code while preserving its details type.

### Changed

- Clarified that extra positionals after a matched command path are rejected during prepare unless the command declares `allowExtraPositionals: true`.
- Changed `TerminalApp.run(...)` and `TerminalApp.runPrepared(...)` to share the configured terminal error policy while preserving the default error text and exit code.
- **Breaking:** changed the `IcoreError` constructor to require code-specific `details`; direct callers must now provide the third argument.
- Added explicit variant discriminators to `UNKNOWN_COMMAND`, `UNEXPECTED_ARGUMENT`, `EXPECTED_REQUIRED_ARGUMENT`, and `INVALID_OPTION_DEFAULT` details.

## [1.0.19]

### Added

- Added `TerminalApp.writePreparedOutput(...)` for rendering and writing already obtained terminal output.
- Added `docs/roadmap.md` for directional project decisions that are not release history.

### Changed

- Changed `createTerminalApp` typing to allow custom command results when consumers run prepared commands themselves.
- Documented the caller-owned flow for command execution results that may be lifecycle handles before terminal output is written.
- Documented that terminal string output is written exactly as provided.

## [1.0.18]

### Added

- Added `TerminalApp.runPrepared(...)` for running prepared commands through terminal rendering and output.

### Changed

- Documented the `app.prepare(...)` and `app.runPrepared(...)` flow for applications that create and clean up runtime context themselves.

## [1.0.17]

### Changed

- Relaxed `createTerminalApp` typing so command registries with commands without `prepare()` hooks and with void payloads compile without adapter casts.

## [1.0.16]

### Added

- Added `createTerminalApp()` as the top-level terminal application composition API.
- Added command mechanics facade: `createCommand()`.
- Added semantic presentation facade: `createPresentation()`.
- Added semantic output facade: `createOutput()` with `output.write(...)` and `output.error(...)`.
- Added terminal-ready command output support: text, async text streams, presentation results, and empty output.
- Added presentation primitives and renderers:
  - `renderJson`
  - `renderCsv`
  - `renderCsvRow`
  - `renderTextTable`
  - `renderPresentationResult`
  - `isPresentationResult`
- Added reusable output writer primitives:
  - `createStdoutWriter`
  - `createStderrWriter`
  - `createBackpressureTextWriter`
- Added typed option subset parsing with `parseOptionsSubsetDetailed`.
- Added examples for terminal app, command flow, option schemas, presentation, output, and lower-level mechanics.

### Changed

- Documentation was reorganized around `command`, `presentation`, and `output`.
- Examples were grouped by usage level: Terminal Application, Layer Toolkit, Primitive Mechanics.
- Public README now positions `icore` as terminal application mechanics, not only argv parsing.
- Source files were reorganized by framework area: argv, command, options, presentation, output, and terminal app.
- Updated tests to run with `fwa --prune`.
- Restored `CHANGELOG.md` to published package contents.

### Removed

- Removed the redundant CLI barrel module.
- Removed the legacy `git-flow.md` document.
- Removed the `prepare` package script.

## [1.0.15]

### Added

- Added `isPreparedCommandName` for narrowing prepared command unions by command name.

### Changed

- Temporarily excluded `CHANGELOG.md` from published package contents.

## [1.0.14]

### Changed

- Preserved prepared command payload correlation when narrowing registry unions.
- Reformatted `CHANGELOG.md` according to Keep a Changelog.

## [1.0.13]

### Added

- Added machine-readable `IcoreError` codes and details.
- Added strict command resolution mode with `strict: true`.
- Added strict mode support to direct `runCommand(...)` calls.
- Added typed prepared command payloads.
- Added `CHANGELOG.md`.

### Changed

- Boolean option handling was tightened to flag syntax only.

## [1.0.12]

### Changed

- Replaced the preliminary `flagOnly` boolean option setting with typed `syntax: 'flag'`.

## [1.0.11] - 2026-07-02

### Added

- Added preliminary flag-only boolean option support.

## [1.0.10] - 2026-07-02

### Added

- Added two-phase command execution.
- Added `PreparedCommandInput`.
- Added `PreparedCommand`.
- Added `prepareCommandFromArgs`.
- Added `runPreparedCommand`.
- Added command `metadata`.
- Added command `prepare` hook.
- Added focused tests for prepare-time validation and handler safety.

### Changed

- Changed `runCommand` and `runCommandFromRegistry` to use the prepare-and-run flow internally.

## [1.0.9] - 2026-07-02

### Changed

- Refined npm package metadata.
- Updated repository metadata for npm.
- Simplified published package contents.

## [1.0.8] - 2026-07-02

### Changed

- Updated package author metadata.
- Normalized README heading structure.

## [1.0.7] - 2026-07-02

### Changed

- Renamed README examples from `upper` to `uppercase`.
- Cleaned duplicated command test coverage without changing public behavior.

## [1.0.6] - 2026-07-02

### Added

- Added explicit long boolean values such as `--flag=true` and `--flag=false`.
- Added schema-known boolean negation such as `--no-flag`.
- Added short option aliases such as `-f` and `-n value`.
- Added alias validation and duplicate detection between short and long option forms.
- Documented supported option syntax.

## [1.0.5] - 2026-07-01

### Changed

- Rebuilt README as the main public documentation entry point.

### Removed

- Removed separate generated reference docs from the published documentation flow.

## [1.0.4] - 2026-07-01

### Changed

- Reorganized README and documentation references.

## [1.0.3] - 2026-07-01

### Added

- Added README table of contents.

### Changed

- Polished README formatting and emphasis.

## [1.0.2] - 2026-06-30

### Added

- Added module boundary comments to production source files.

### Changed

- Clarified CLI scope and supported syntax in README.
- Updated package description and keywords.

## [1.0.1] - 2026-06-30

### Changed

- Published documentation updates after the first stable release.
- No dedicated version commit is present in local git history for this patch.

## [1.0.0] - 2026-06-30

### Added

- First stable release of the new `icore` CLI mechanics package.
- Added declarative option parsing and validation.
- Added schema-aware argv parsing.
- Added option presence metadata through `parseOptionsDetailed`.
- Added option schema composition through `mergeOptionsSchema`.
- Added command registry routing.
- Added typed command handler input.
- Added CommonJS package entry points and TypeScript declarations.

### Changed

- Lowered the runtime Node.js engine to `>=16.9.0`.

## [1.0.0-alpha] - 2026-06-28

### Added

- Started the new CLI mechanics codebase after pruning the legacy package code.
- Added the initial TypeScript build, test, and lint setup for the new package.

## [0.1.38] - 2019-06-12

### Added

- Added legacy tests and documentation.

### Changed

- Final legacy web-framework line release.
- Updated the legacy package description.

### Removed

- Trimmed legacy runtime dependencies.

## [0.0.37 and earlier]

### Added

- Original legacy npm package line published between 2017 and 2019.
- Legacy history is preserved for package provenance.

### Changed

- Detailed changelog entries were not maintained for these releases.

[Unreleased]: https://github.com/Woodger-Inc/icore/commits/develop
[4.1.2]: https://www.npmjs.com/package/icore/v/4.1.2
[4.1.1]: https://www.npmjs.com/package/icore/v/4.1.1
[4.1.0]: https://www.npmjs.com/package/icore/v/4.1.0
[4.0.0]: https://www.npmjs.com/package/icore/v/4.0.0
[3.0.2]: https://www.npmjs.com/package/icore/v/3.0.2
[3.0.1]: https://www.npmjs.com/package/icore/v/3.0.1
[3.0.0]: https://www.npmjs.com/package/icore/v/3.0.0
[2.2.4]: https://www.npmjs.com/package/icore/v/2.2.4
[2.2.3]: https://www.npmjs.com/package/icore/v/2.2.3
[2.2.2]: https://www.npmjs.com/package/icore/v/2.2.2
[2.2.1]: https://www.npmjs.com/package/icore/v/2.2.1
[2.2.0]: https://www.npmjs.com/package/icore/v/2.2.0
[2.1.0]: https://www.npmjs.com/package/icore/v/2.1.0
[2.0.5]: https://www.npmjs.com/package/icore/v/2.0.5
[2.0.4]: https://www.npmjs.com/package/icore/v/2.0.4
[2.0.3]: https://www.npmjs.com/package/icore/v/2.0.3
[2.0.2]: https://www.npmjs.com/package/icore/v/2.0.2
[2.0.1]: https://www.npmjs.com/package/icore/v/2.0.1
[2.0.0]: https://www.npmjs.com/package/icore/v/2.0.0
[1.0.19]: https://www.npmjs.com/package/icore/v/1.0.19
[1.0.18]: https://www.npmjs.com/package/icore/v/1.0.18
[1.0.17]: https://www.npmjs.com/package/icore/v/1.0.17
[1.0.16]: https://www.npmjs.com/package/icore/v/1.0.16
[1.0.15]: https://www.npmjs.com/package/icore/v/1.0.15
[1.0.14]: https://www.npmjs.com/package/icore/v/1.0.14
[1.0.13]: https://www.npmjs.com/package/icore/v/1.0.13
[1.0.12]: https://www.npmjs.com/package/icore/v/1.0.12
[1.0.11]: https://www.npmjs.com/package/icore/v/1.0.11
[1.0.10]: https://www.npmjs.com/package/icore/v/1.0.10
[1.0.9]: https://www.npmjs.com/package/icore/v/1.0.9
[1.0.8]: https://www.npmjs.com/package/icore/v/1.0.8
[1.0.7]: https://www.npmjs.com/package/icore/v/1.0.7
[1.0.6]: https://www.npmjs.com/package/icore/v/1.0.6
[1.0.5]: https://www.npmjs.com/package/icore/v/1.0.5
[1.0.4]: https://www.npmjs.com/package/icore/v/1.0.4
[1.0.3]: https://www.npmjs.com/package/icore/v/1.0.3
[1.0.2]: https://www.npmjs.com/package/icore/v/1.0.2
[1.0.1]: https://www.npmjs.com/package/icore/v/1.0.1
[1.0.0]: https://www.npmjs.com/package/icore/v/1.0.0
[1.0.0-alpha]: https://www.npmjs.com/package/icore/v/1.0.0-alpha
[0.1.38]: https://www.npmjs.com/package/icore/v/0.1.38
[0.0.37 and earlier]: https://www.npmjs.com/package/icore?activeTab=versions
