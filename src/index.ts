/**
 * The package entrypoint exposes the supported command mechanics API.
 *
 * Allowed here:
 * - re-exporting public argv parser contracts;
 * - re-exporting public option schema contracts;
 * - re-exporting public command registry contracts;
 * - re-exporting public presentation and semantic output contracts;
 * - re-exporting public terminal app composition contracts;
 *
 * This file must not contain parser, validator, or command execution logic.
 */

export { parseArgv, type ParsedArgv } from './argv/parser';
export type { BoundCommandDefinition } from './command/definition';
export {
  createCommand,
  createCommands,
  defineCommand,
  defineCommandRegistry,
  isCommandName,
  isPreparedCommandName,
  prepareCommandFromArgs,
  resolveCommand,
  resolveCommandFromArgs,
  runCommand,
  runPreparedCommand,
  runCommandFromRegistry,
  type BoundCommand,
  type Command,
  type CommandAcceptedPath,
  type CommandContext,
  type CommandDefinition,
  type DefinedCommand,
  type SharedCommandContext,
  type CommandInput,
  type CommandName,
  type CommandPath,
  type CommandPayload,
  type CommandRegistry,
  type CommandResult,
  type CommandTypeBindings,
  type Commands,
  type PreparedCommand,
  type PreparedRoute,
  type PreparedCommandInput,
  type ResolvedCommand
} from './command/mechanics';
export { CliUsageError, isUsageError } from './errors/cli-usage-error';
export {
  IcoreError,
  isIcoreError,
  type AnyIcoreError,
  type IcoreErrorCategory,
  type IcoreErrorCode,
  type IcoreErrorDetails,
  type IcoreErrorDetailsMap
} from './errors/icore-error';
export {
  parseOptions,
  parseOptionsDetailed,
  parseOptionsSubsetDetailed,
  type ParseOptionsResult,
  type ParseOptionsSubsetResult
} from './options/parser';
export {
  mergeOptionsSchema,
  type BooleanOption,
  type InferOptions,
  type InferProvidedOptions,
  type MergeOptionsSchemas,
  type NumberOption,
  type OptionDefinition,
  type OptionsSchema,
  type RawOptionValue,
  type StringOption
} from './options/schema';
export {
  createPresentation,
  type Presentation,
  type PresentationRenderers
} from './presentation/facade';
export {
  isPresentationFormat,
  presentationFormatOptions,
  presentationFormats,
  type PresentationFormat
} from './presentation/format-options';
export { renderCsv, renderCsvRow } from './presentation/renderers/csv';
export { renderJson } from './presentation/renderers/json';
export { renderTextTable } from './presentation/renderers/table';
export { isPresentationResult, renderPresentationResult } from './presentation/result-renderer';
export {
  type CsvCell,
  type CsvRow,
  type CsvPresentationView,
  type EmptyPresentationView,
  type PresentationRecord,
  type PresentationResult,
  type PresentationView,
  type PresentationViewFactory,
  type RecordPresentationView,
  type RecordsPresentationView,
  type TablePresentationView,
  type TextPresentationView,
  type TextTableRow
} from './presentation/view';
export { createOutput, type Output, type OutputOptions } from './output/facade';
export { createStderrWriter, createStdoutWriter } from './output/node-writer';
export {
  createBackpressureTextWriter,
  type BackpressureTextSink,
  type TextWriter
} from './output/text-writer';
export type { ResourceScope } from './terminal/lifecycle';
export type { TerminalShortcuts } from './terminal/shortcuts';
export {
  createTerminalApp,
  isTerminalCommandOutput,
  type TerminalApp,
  type TerminalAppOptions,
  type TerminalCommandOutput,
  type TerminalOutputAttempt,
  type TerminalErrorContext,
  type TerminalErrorPhase,
  type TerminalErrorPolicy
} from './terminal/app';
