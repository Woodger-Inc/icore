/**
 * Detects help and version flags in parsed arguments and checks for conflicts with command schemas.
 *
 * The application supplies the text and the terminal writes it. These shortcuts skip command
 * preparation and resource acquisition.
 */

import { validateArgvSchema } from '../argv/parser';
import type { DefinedCommand, Invocation } from '../command/mechanics';
import { CliUsageError } from '../errors/cli-usage-error';
import { parseOptionsSubsetDetailed } from '../options/parser';
import type { OptionsSchema } from '../options/schema';

/** Enabling a handler reserves both the long and short names of its flag. */
export type TerminalShortcuts<C extends DefinedCommand> = {
  /** Root and group requests have no command. Help preserves the alias path when supplied. */
  help?(target: { path: readonly string[]; command: C | undefined }): string | Promise<string>;
  /** Returns ready-to-write version text independently of any command. */
  version?(): string | Promise<string>;
};

export type Shortcut = {
  name: 'help' | 'version';
  /** Produces the text at output time, after flag validation. */
  render(): string | Promise<string>;
};

/** Reserves enabled flag names and rejects conflicts during app creation. */
export function shortcutOptions<C extends DefinedCommand>(
  commands: readonly C[],
  shortcuts: TerminalShortcuts<C>
): OptionsSchema {
  const schema: OptionsSchema = {};

  if (shortcuts.help) {
    schema['help'] = { type: 'boolean', syntax: 'flag', alias: 'h' };
  }

  if (shortcuts.version) {
    schema['version'] = { type: 'boolean', syntax: 'flag', alias: 'v' };
  }

  for (const command of commands) {
    for (const name of Object.keys(schema)) {
      if (Object.hasOwn(command.options, name) || Object.hasOwn(command.options, `no-${name}`)) {
        throw new TypeError(`Command option conflicts with shortcut '--${name}'`);
      }
    }

    validateArgvSchema({ ...command.options, ...schema }, command);
  }

  return schema;
}

/**
 * Selects a single shortcut and rejects unknown options. Without a shortcut, the selected command
 * continues argument validation.
 */
export function selectShortcut<C extends DefinedCommand>(
  invocation: Invocation<C>,
  schema: OptionsSchema,
  shortcuts: TerminalShortcuts<C>
): Shortcut | undefined {
  const { options, rest } = parseOptionsSubsetDetailed(schema, invocation.options);
  const help = options['help'] === true;
  const version = options['version'] === true;

  if (!help && !version) {
    return;
  }

  if (help && version) {
    throw new CliUsageError('Choose either \'--help\' or \'--version\'');
  }

  const target = invocation.resolved;

  for (const name of Object.keys(rest)) {
    if (!target || !Object.hasOwn(target.command.options, name)) {
      throw new CliUsageError(`Unexpected argument '--${name}'`);
    }
  }

  if (help && shortcuts.help) {
    const render = shortcuts.help;

    return {
      name: 'help',
      /** Passes the path the caller used to the help handler, including aliases. */
      render: () => render({
        path: target?.matchedPath ?? invocation.positionals,
        command: target?.command
      })
    };
  }

  if (version && shortcuts.version) {
    return { name: 'version', render: shortcuts.version };
  }

  throw new TypeError('Missing shortcut renderer');
}
