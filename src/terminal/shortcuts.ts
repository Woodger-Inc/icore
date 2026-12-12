/**
 * Terminal shortcuts share the selected command's tokenizer. The application
 * provides text, while the terminal owns dispatch and output.
 */

import { validateAliases } from '../argv/parser';
import type { DefinedCommand, Invocation } from '../command/mechanics';
import { CliUsageError } from '../errors/cli-usage-error';
import { parseOptionsSubsetDetailed } from '../options/parser';
import type { OptionsSchema } from '../options/schema';

export type TerminalShortcuts<C extends DefinedCommand> = {
  /** Root or group help has no command. Aliases retain their matched path. */
  help?(target: { path: readonly string[]; command: C | undefined }): string | Promise<string>;
  version?(): string | Promise<string>;
};

export type Shortcut = {
  name: 'help' | 'version';
  render(): string | Promise<string>;
};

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
    validateAliases({ ...command.options, ...schema });
  }

  return schema;
}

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
