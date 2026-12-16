import { strict as assert } from 'node:assert';
import { describe, test } from 'node:test';
import { IcoreError } from '../errors/icore-error';
import {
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
  type CommandAcceptedPath,
  type CommandName,
  type CommandContext,
  type CommandPath,
  type CommandPayload,
  type CommandResult,
  type PreparedCommand,
  type PreparedCommandInput
} from './mechanics';

describe('createCommand', () => {
  test('creates a semantic command mechanics facade', async () => {
    const command = createCommand();
    const getAccounts = command.define({
      path: ['users', 'get-accounts'],
      options: {
        format: {
          type: 'string',
          choices: ['json', 'table'],
          default: 'table'
        }
      } as const,
      handle({ options, context }: {
        options: {
          format: 'json' | 'table';
        };
        context: {
          accountId: string;
        };
      }) {
        return `${context.accountId}:${options.format}`;
      }
    });
    const commands = command.registry([
      getAccounts
    ] as const);
    const prepared = await commands.prepare([
      'users',
      'get-accounts',
      '--format=json'
    ]);

    assert.deepStrictEqual(commands.names, ['users get-accounts']);
    assert.strictEqual(prepared.name, 'users get-accounts');
    assert.strictEqual(
      await commands.run(prepared, {
        accountId: 'account-id'
      }),
      'account-id:json'
    );
    assert.strictEqual(
      await command.run(getAccounts, [
        'users',
        'get-accounts'
      ], {
        accountId: 'fallback-id'
      }),
      'fallback-id:table'
    );
  });

  test('runs commands created by a pre-bound builder', async () => {
    const command = createCommand.withTypes<{
      context: {
        prefix: string;
      };
      result: string;
      metadata: {
        description: string;
      };
    }>({ metadataRequired: true });
    const greet = command.define({
      path: ['greet'],
      options: {
        name: {
          type: 'string',
          required: true
        }
      },
      metadata: {
        description: 'Greet a user'
      },
      prepare({ options }) {
        return {
          normalizedName: options.name.trim()
        };
      }
    }, {
      handle({ context, payload }) {
        return `${context.prefix}, ${payload.normalizedName}`;
      }
    });

    assert.strictEqual(
      await command.run(greet, [
        'greet',
        '--name',
        ' Alice '
      ], {
        prefix: 'Hello'
      }),
      'Hello, Alice'
    );
  });

  test('keeps metadata optional unless the bound builder requires it', () => {
    const command = createCommand.withTypes<{
      context: undefined;
      result: string;
      metadata: {
        description: string;
      };
    }>();
    const versionCommand = command.define({
      path: ['version'],
      options: {},
      handle() {
        return '1.0.0';
      }
    });

    assert.strictEqual(versionCommand.metadata, undefined);
  });
});

function assertBoundCommandInferenceContract(): void {
  type CliCommandContext = {
    accountId: string;
  };
  type CliCommandResult =
    | {
      type: 'empty';
    }
    | {
      type: 'text';
      output: string;
    };
  type CliCommandMetadata = {
    description: string;
  };
  type CliCommandTypes = {
    context: CliCommandContext;
    result: CliCommandResult;
    metadata: CliCommandMetadata;
    metadataRequired: true;
  };

  const command: BoundCommand<CliCommandTypes> =
    createCommand.withTypes<CliCommandTypes>({ metadataRequired: true });
  const getAccounts = command.define({
    path: ['account', 'list'],
    aliases: [
      ['users', 'get-accounts']
    ],
    options: {
      format: {
        type: 'string',
        choices: ['json', 'table'],
        default: 'table'
      }
    },
    metadata: {
      description: 'List accounts'
    },
    prepare({ options }) {
      return {
        requestedFormat: options.format,
        state: 'prepared' as const
      };
    }
  }, {
    handle({ context, options, payload }) {
      const format: 'json' | 'table' = options.format;
      const state: 'prepared' = payload.state;

      return {
        type: 'text',
        output: [
          context.accountId,
          format,
          payload.requestedFormat,
          state
        ].join(':')
      };
    }
  });
  const canonicalPath: typeof getAccounts.path = ['account', 'list'];
  const acceptedAlias: CommandAcceptedPath<typeof getAccounts> = [
    'users',
    'get-accounts'
  ];
  const payload: CommandPayload<typeof getAccounts> = {
    requestedFormat: 'table',
    state: 'prepared'
  };
  const result: CommandResult<typeof getAccounts> = {
    type: 'text',
    output: 'accounts'
  };
  const context: CommandContext<typeof getAccounts> = {
    accountId: 'account-id'
  };
  const description: string = getAccounts.metadata.description;
  const acceptConcreteResult = (
    concreteResult: CommandResult<typeof getAccounts>
  ): CommandResult<typeof getAccounts> => concreteResult;

  acceptConcreteResult({
    // @ts-expect-error This handler returns only the text variant.
    type: 'empty'
  });

  void canonicalPath;
  void acceptedAlias;
  void payload;
  void result;
  void context;
  void description;
}

function assertBoundCommandConstraints(): void {
  const command = createCommand.withTypes<{
    context: undefined;
    result: string;
    metadata: {
      description: string;
    };
  }>({ metadataRequired: true });

  // @ts-expect-error This builder requires metadata.
  command.define({
    path: ['missing-metadata'],
    options: {},
    handle() {
      return 'missing metadata';
    }
  });
  command.define({
    path: ['invalid-result'],
    options: {},
    metadata: {
      description: 'Invalid result'
    },
    // @ts-expect-error The builder restricts the handler's result type.
    handle() {
      return 42;
    }
  });
}

void assertBoundCommandInferenceContract;
void assertBoundCommandConstraints;

describe('createCommands', () => {
  test('keeps the registered paths, aliases and option schema immutable', async () => {
    const path: ['jobs'] = ['jobs'];
    const aliases: [['ls']] = [['ls']];
    const options = { format: { type: 'string' as const, choices: ['table', 'csv'] } };
    const list = defineCommand({ path, aliases, options, handle() {} });
    const definitions = [list];
    const commands = createCommands(definitions);
    const prepared = await commands.prepare(['ls']);

    assert.equal(Reflect.set(commands.definitions, 'length', 0), false);
    assert.equal(Reflect.set(commands.registry.commands, 'length', 0), false);
    assert.equal(Reflect.set(list.path, 0, 'other'), false);
    assert.ok(list.aliases);
    assert.equal(Reflect.set(list.aliases[0], 0, 'other'), false);
    assert.equal(Reflect.set(list.options.format, 'type', 'number'), false);
    assert.equal(Reflect.set(list.options.format.choices, 0, 'other'), false);
    assert.deepEqual(prepared.matchedPath, ['ls']);

    function checkReadonlyTypes(): void {
      // @ts-expect-error A mutable input array still produces a read-only registry.
      commands.definitions.push(list);
      // @ts-expect-error The low-level registry exposes the same read-only list.
      commands.registry.commands.pop();
      // @ts-expect-error The run method cannot be replaced after registration.
      commands.run = createCommands(definitions).run;
      // @ts-expect-error The canonical path is fixed at definition time.
      list.path[0] = 'jobs';
      // @ts-expect-error The alias list is fixed at definition time.
      list.aliases?.pop();
      if (list.aliases) {
        // @ts-expect-error Each alias path is also read-only.
        list.aliases[0][0] = 'ls';
      }
      // @ts-expect-error The descriptor prevents replacing an option definition.
      list.options.format = options.format;
      // @ts-expect-error Option fields are read-only.
      list.options.format.type = 'string';
      // @ts-expect-error The descriptor owns a read-only copy of the choices.
      list.options.format.choices.push('json');
      // @ts-expect-error The matched path is a read-only registry path.
      prepared.matchedPath[0] = 'ls';
    }

    void checkReadonlyTypes;
  });

  test('creates a command mechanics facade', async () => {
    const command = defineCommand({
      path: ['users', 'get-accounts'],
      options: {
        format: {
          type: 'string',
          choices: ['json', 'table'],
          default: 'table'
        }
      } as const,
      handle({ options, context }: {
        options: {
          format: 'json' | 'table';
        };
        context: {
          accountId: string;
        };
      }) {
        return `${context.accountId}:${options.format}`;
      }
    });
    const commands = createCommands([
      command
    ] as const);
    const prepared = await commands.prepare([
      'users',
      'get-accounts',
      '--format=json'
    ]);

    assert.deepStrictEqual(commands.names, ['users get-accounts']);
    assert.strictEqual(commands.resolve(['users', 'get-accounts']).command, command);
    assert.strictEqual(commands.resolveFromArgs(['users', 'get-accounts']).command, command);
    assert.strictEqual(prepared.name, 'users get-accounts');
    assert.strictEqual(
      await commands.run(prepared, {
        accountId: 'account-id'
      }),
      'account-id:json'
    );
    assert.strictEqual(
      await commands.runFromArgs([
        'users',
        'get-accounts'
      ], {
        accountId: 'fallback-id'
      }),
      'fallback-id:table'
    );
  });
});

describe('defineCommandRegistry', () => {
  test('checks flag grouping and repetition before dispatch', () => {
    const route = { path: ['list'] as const, handle() {} };
    const options = { all: { type: 'boolean', multiple: true } } as const;

    // @ts-expect-error String values must not silently change the command syntax.
    const grouped = defineCommand({ ...route, options: {}, allowGroupedFlags: 'true' });
    // @ts-expect-error A JavaScript caller can supply an invalid repeatable flag.
    const repeated = defineCommand({ ...route, options });

    assert.throws(() => defineCommandRegistry([grouped]), /allowGroupedFlags/);
    assert.throws(() => defineCommandRegistry([repeated]), /Boolean option '--all'/);
  });

  test('defines command names and checks registered names', () => {
    const command = defineCommand({
      path: ['users', 'get-accounts'],
      options: {},
      handle() {
        return 'accounts';
      }
    });
    const commandRegistry = defineCommandRegistry([
      defineCommand({
        path: ['users'],
        options: {},
        handle() {
          return 'users';
        }
      }),
      command
    ] as const);
    const commandName: CommandName<typeof command> = 'users get-accounts';

    assert.deepStrictEqual(commandRegistry.commandNames, [
      'users',
      'users get-accounts'
    ]);
    assert.strictEqual(commandName, 'users get-accounts');
    assert.strictEqual(isCommandName(commandRegistry, 'users get-accounts'), true);
    assert.strictEqual(isCommandName(commandRegistry, 'unknown'), false);
  });

  test('keeps aliases out of canonical command names and definitions', () => {
    const command = defineCommand({
      path: ['account', 'list'],
      aliases: [
        ['users', 'get-accounts'],
        ['accounts']
      ],
      options: {},
      handle() {
        return 'accounts';
      }
    });
    const commands = createCommands([
      command
    ] as const);
    const aliasPath: CommandAcceptedPath<typeof command> = [
      'users',
      'get-accounts'
    ];

    assert.deepStrictEqual(commands.names, [
      'account list'
    ]);
    assert.deepStrictEqual(commands.registry.commandNames, [
      'account list'
    ]);
    assert.deepStrictEqual(commands.definitions, [
      command
    ]);
    assert.strictEqual(
      isCommandName(commands.registry, 'users get-accounts'),
      false
    );
    assert.deepStrictEqual(aliasPath, [
      'users',
      'get-accounts'
    ]);
  });

  test('rejects collisions between canonical and alias paths', () => {
    const defineTestCommand = (
      path: CommandPath,
      aliases: readonly CommandPath[] = []
    ) => defineCommand({
      path,
      aliases,
      options: {},
      handle() {
        return 'ok';
      }
    });
    const duplicatePath: CommandPath = ['users', 'get-accounts'];
    const scenarios = [
      {
        definitions: [
          defineTestCommand(['account', 'list'], [duplicatePath]),
          defineTestCommand(duplicatePath)
        ],
        duplicateName: 'users get-accounts'
      },
      {
        definitions: [
          defineTestCommand(['account', 'list'], [duplicatePath]),
          defineTestCommand(['portfolio', 'list'], [duplicatePath])
        ],
        duplicateName: 'users get-accounts'
      },
      {
        definitions: [
          defineTestCommand(['account', 'list'], [
            ['account', 'list']
          ])
        ],
        duplicateName: 'account list'
      }
    ];

    for (const { definitions, duplicateName } of scenarios) {
      assert.throws(
        () => defineCommandRegistry(definitions),
        (error) => {
          assert.ok(error instanceof IcoreError);
          assert.strictEqual(error.code, 'DUPLICATE_COMMAND');
          assert.strictEqual(
            error.message,
            `Unexpected duplicate command '${duplicateName}'`
          );

          return true;
        }
      );
    }
  });

  test('throws machine-readable duplicate command errors', () => {
    const command = defineCommand({
      path: ['users', 'get-accounts'],
      options: {},
      handle() {
        return 'accounts';
      }
    });

    assert.throws(
      () => defineCommandRegistry([
        command,
        command
      ] as const),
      (error) => {
        assert.ok(error instanceof IcoreError);
        assert.strictEqual(error.code, 'DUPLICATE_COMMAND');
        assert.strictEqual(error.message, 'Unexpected duplicate command \'users get-accounts\'');
        assert.deepStrictEqual(error.details, {
          command: 'users get-accounts'
        });

        return true;
      }
    );
  });
});

describe('resolveCommand', () => {
  test('resolves the most specific matching command from positionals', () => {
    const specificCommand = defineCommand({
      path: ['users', 'get-accounts'],
      options: {},
      allowExtraPositionals: true,
      handle() {
        return 'accounts';
      }
    });
    const commandRegistry = defineCommandRegistry([
      defineCommand({
        path: ['users'],
        options: {},
        allowExtraPositionals: true,
        handle() {
          return 'users';
        }
      }),
      specificCommand
    ] as const);

    const resolved = resolveCommand(commandRegistry, [
      'users',
      'get-accounts',
      'extra'
    ]);

    assert.strictEqual(resolved.name, 'users get-accounts');
    assert.strictEqual(resolved.command, specificCommand);
    assert.deepStrictEqual(resolved.path, ['users', 'get-accounts']);
    assert.strictEqual(resolved.matchedPath, resolved.path);
    assert.deepStrictEqual(resolved.positionals, ['extra']);
  });

  test('resolves aliases with canonical identity and matched paths', () => {
    const command = defineCommand({
      path: ['account', 'list'],
      aliases: [
        ['users', 'get-accounts'],
        ['accounts']
      ],
      options: {},
      allowExtraPositionals: true,
      handle() {
        return 'accounts';
      }
    });
    const commandRegistry = defineCommandRegistry([
      command
    ] as const);
    const canonical = resolveCommand(commandRegistry, [
      'account',
      'list'
    ]);
    const aliased = resolveCommand(commandRegistry, [
      'users',
      'get-accounts',
      'extra'
    ]);
    const matchedPath: CommandAcceptedPath<typeof command> = aliased.matchedPath;

    assert.strictEqual(canonical.name, 'account list');
    assert.strictEqual(canonical.path, command.path);
    assert.strictEqual(canonical.matchedPath, canonical.path);
    assert.strictEqual(aliased.name, 'account list');
    assert.strictEqual(aliased.path, command.path);
    assert.strictEqual(aliased.matchedPath, command.aliases?.[0]);
    assert.deepStrictEqual(aliased.positionals, ['extra']);
    assert.deepStrictEqual(matchedPath, [
      'users',
      'get-accounts'
    ]);
  });

  test('uses longest-path resolution across canonical and alias paths', () => {
    const genericCommand = defineCommand({
      path: ['users'],
      options: {},
      allowExtraPositionals: true,
      handle() {
        return 'users';
      }
    });
    const aliasedCommand = defineCommand({
      path: ['account', 'list'],
      aliases: [
        ['users', 'get-accounts']
      ],
      options: {},
      allowExtraPositionals: true,
      handle() {
        return 'accounts';
      }
    });
    const commandRegistry = defineCommandRegistry([
      genericCommand,
      aliasedCommand
    ] as const);
    const resolved = resolveCommand(commandRegistry, [
      'users',
      'get-accounts',
      'extra'
    ]);
    const fromArgs = resolveCommandFromArgs(commandRegistry, [
      'users',
      'get-accounts',
      '--',
      'extra'
    ]);

    assert.strictEqual(resolved.command, aliasedCommand);
    assert.deepStrictEqual(fromArgs, resolved);
    assert.strictEqual(resolved.name, 'account list');
    assert.deepStrictEqual(resolved.matchedPath, [
      'users',
      'get-accounts'
    ]);
    assert.deepStrictEqual(resolved.positionals, ['extra']);
  });
});

describe('resolveCommandFromArgs', () => {
  test('distinguishes a flag interrupting an alias from a flag after an unknown group', () => {
    const list = defineCommand({
      path: ['list'],
      aliases: [['users', 'accounts', 'list']],
      options: {},
      handle() {}
    });
    const commands = createCommands([list]);

    assert.throws(() => commands.resolveFromArgs(['users', 'accounts', '--raw', 'list']), {
      code: 'UNEXPECTED_ARGUMENT',
      details: { reason: 'option-before-command', argument: '--raw' }
    });
    assert.throws(() => commands.resolveFromArgs(['users', 'missing', '--raw']), {
      code: 'UNKNOWN_COMMAND',
      details: {
        reason: 'unresolved',
        command: 'users missing',
        positionals: ['users', 'missing']
      }
    });
  });

  test('resolves commands from raw args using command option schemas', () => {
    const command = defineCommand({
      path: ['users', 'get-accounts'],
      options: {
        verbose: {
          type: 'boolean'
        }
      },
      allowExtraPositionals: true,
      handle() {
        return 'accounts';
      }
    });
    const commandRegistry = defineCommandRegistry([
      command
    ] as const);

    const resolved = resolveCommandFromArgs(commandRegistry, [
      'users',
      'get-accounts',
      '--verbose',
      'extra'
    ]);

    assert.strictEqual(resolved.name, 'users get-accounts');
    assert.strictEqual(resolved.command, command);
    assert.strictEqual(resolved.matchedPath, resolved.path);
    assert.deepStrictEqual(resolved.positionals, ['extra']);
  });

  test('resolves aliases from raw args', () => {
    const command = defineCommand({
      path: ['account', 'list'],
      aliases: [
        ['users', 'get-accounts']
      ],
      options: {
        format: {
          type: 'string'
        }
      },
      handle() {
        return 'accounts';
      }
    });
    const commandRegistry = defineCommandRegistry([
      command
    ] as const);
    const resolved = resolveCommandFromArgs(commandRegistry, [
      'users',
      'get-accounts',
      '--format=json'
    ]);

    assert.strictEqual(resolved.command, command);
    assert.strictEqual(resolved.name, 'account list');
    assert.strictEqual(resolved.path, command.path);
    assert.strictEqual(resolved.matchedPath, command.aliases?.[0]);
  });

  test('resolves a flag when a positional names another command', async () => {
    const help = defineCommand({
      path: ['help'],
      options: { verbose: { type: 'boolean' } },
      allowExtraPositionals: true,
      handle({ options, positionals }) {
        return { verbose: options.verbose, positionals };
      }
    });
    const status = defineCommand({
      path: ['status'],
      aliases: [['system', 'status']],
      options: {},
      handle() {}
    });

    for (const definitions of [[help, status], [status, help]] as const) {
      const commands = createCommands(definitions);

      for (const target of [['status'], ['system', 'status']]) {
        const args = ['help', '--verbose', ...target];

        assert.strictEqual(commands.resolveFromArgs(args).command, help);
        assert.deepStrictEqual(await commands.runFromArgs(args, undefined), {
          verbose: true,
          positionals: target
        });
      }
    }
  });

  test('rejects unknown leading options on resolution and preparation', async () => {
    const status = defineCommand({ path: ['status'], options: {}, handle() {} });
    const commands = createCommands([status]);
    const args = ['--config', 'local', 'status'];

    assert.throws(() => commands.resolveFromArgs(args), /Unexpected argument '--config'/);
    await assert.rejects(commands.prepare(args), (error) => {
      assert.ok(IcoreError.is(error, 'UNEXPECTED_ARGUMENT'));
      assert.strictEqual(error.details.argument, '--config');

      return true;
    });
  });

  test('keeps the longest path when command schemas produce the same positionals', async () => {
    const jobs = defineCommand({
      path: ['jobs'],
      options: { config: { type: 'string' } },
      allowExtraPositionals: true,
      handle() {}
    });
    const list = defineCommand({
      path: ['jobs', 'list'],
      options: { label: { type: 'string' } },
      handle() {}
    });
    const commands = createCommands([jobs, list]);

    for (const suffix of [[], ['--label', '--label']]) {
      const args = ['jobs', 'list', '--config', 'local', ...suffix];

      assert.strictEqual(commands.resolveFromArgs(args).command, list);
      await assert.rejects(commands.prepare(args), /Unexpected argument '--config'/);
    }
  });

  test('only parses raw arguments against the selected schema', () => {
    const other = defineCommand({
      path: ['other'],
      aliases: [['unused']],
      options: { label: { type: 'boolean' } },
      handle() {}
    });
    const search = defineCommand({
      path: ['search'],
      aliases: [['find']],
      options: { label: { type: 'string', required: true } },
      handle({ options }) {
        return options.label;
      }
    });

    for (const definitions of [[other, search], [search, other]] as const) {
      const registry = defineCommandRegistry(definitions);

      assert.strictEqual(
        resolveCommandFromArgs(registry, ['search', '--label', '--label']).command,
        search
      );
      assert.strictEqual(
        resolveCommandFromArgs(registry, ['find', '--label', '--label']).command,
        search
      );
    }
  });
});

describe('runCommandFromRegistry', () => {
  test('runs resolved command from registry', async () => {
    const commandRegistry = defineCommandRegistry([
      defineCommand({
        path: ['users', 'get-accounts'],
        options: {
          format: {
            type: 'string',
            choices: ['json', 'table'],
            default: 'table'
          },
          verbose: {
            type: 'boolean'
          }
        },
        allowExtraPositionals: true,
        handle({ options, positionals, context }: {
          options: {
            format: 'json' | 'table';
            verbose: boolean | undefined;
          };
          positionals: readonly string[];
          context: { accountId: string };
        }) {
          return [
            context.accountId,
            options.format,
            String(options.verbose),
            positionals.join(',')
          ].join(':');
        }
      })
    ] as const);

    assert.strictEqual(
      await runCommandFromRegistry(commandRegistry, [
        'users',
        'get-accounts',
        '--verbose',
        '--format',
        'json',
        'extra'
      ], {
        accountId: 'account-id'
      }),
      'account-id:json:true:extra'
    );
  });

  test('rejects unknown commands during registry execution', async () => {
    const commandRegistry = defineCommandRegistry([
      defineCommand({
        path: ['users'],
        options: {},
        handle() {
          return 'users';
        }
      })
    ] as const);

    await assert.rejects(
      () => runCommandFromRegistry(commandRegistry, ['unknown'], undefined),
      /Unknown command: unknown/
    );
  });
});

describe('prepareCommandFromArgs', () => {
  test('prepares dash-prefixed values independently of other command schemas', async () => {
    const other = defineCommand({
      path: ['other'],
      options: { label: { type: 'boolean' } },
      handle() {}
    });
    const search = defineCommand({
      path: ['search'],
      options: { label: { type: 'string', required: true } },
      handle({ options }) {
        return options.label;
      }
    });

    for (const definitions of [[other, search], [search, other]] as const) {
      const commands = createCommands(definitions);

      for (const args of [
        ['search', '--label', '--label'],
        ['search', '--label=--label']
      ]) {
        const prepared = await commands.prepare(args);

        assert.strictEqual(prepared.name, 'search');
        assert.strictEqual(prepared.options.label, '--label');
        assert.strictEqual(await commands.run(prepared, undefined), '--label');
      }
    }
  });

  test('preserves the selected command parsing error after other schemas fail', async () => {
    const commands = createCommands([
      defineCommand({
        path: ['other'],
        options: { label: { type: 'boolean' } },
        handle() {}
      }),
      defineCommand({
        path: ['search'],
        options: {
          label: { type: 'string' },
          verbose: { type: 'boolean' }
        },
        handle() {}
      })
    ] as const);

    await assert.rejects(
      commands.prepare(['search', '--label', '--label', '--verbose', '--verbose']),
      (error) => {
        assert.ok(error instanceof IcoreError);
        assert.strictEqual(error.code, 'DUPLICATE_ARGUMENT');
        assert.strictEqual(error.message, 'Unexpected duplicate argument \'--verbose\'');

        return true;
      }
    );
  });

  test('rejects invalid definitions when registering commands', () => {
    const register = () => createCommands([
      defineCommand({
        path: ['other'],
        options: { label: { type: 'boolean', alias: 'invalid' } },
        handle() {}
      }),
      defineCommand({
        path: ['search'],
        options: {},
        handle() {}
      })
    ] as const);

    assert.throws(register, (error) => {
      assert.ok(error instanceof IcoreError);
      assert.strictEqual(error.code, 'INVALID_OPTION_ALIAS');

      return true;
    });
  });

  test('rejects unknown options after command path during prepare', async () => {
    let handled = false;
    const commandRegistry = defineCommandRegistry([
      defineCommand({
        path: ['users'],
        options: {},
        handle() {
          handled = true;
          return 'ok';
        }
      })
    ] as const);

    await assert.rejects(
      () => prepareCommandFromArgs(commandRegistry, ['users', '--unknown']),
      /Unexpected argument '--unknown'/
    );
    assert.strictEqual(handled, false);
  });

  test('rejects before-command options during preparation', async () => {
    const commandRegistry = defineCommandRegistry([
      defineCommand({
        path: ['users'],
        options: {},
        handle() {
          return 'ok';
        }
      })
    ] as const);

    await assert.rejects(
      () => prepareCommandFromArgs(commandRegistry, ['--unknown', 'users']),
      /Unexpected argument '--unknown'/
    );
  });

  test('rejects long options before command path', async () => {
    let handled = false;
    const commandRegistry = defineCommandRegistry([
      defineCommand({
        path: ['users'],
        options: {
          verbose: {
            type: 'boolean'
          }
        },
        handle() {
          handled = true;
          return 'ok';
        }
      })
    ] as const);

    for (const args of [
      ['--unknown', 'users'],
      ['--verbose', 'users']
    ]) {
      await assert.rejects(
        () => prepareCommandFromArgs(commandRegistry, args),
        (error) => {
          assert.ok(error instanceof IcoreError);
          assert.strictEqual(error.code, 'UNEXPECTED_ARGUMENT');
          assert.strictEqual(error.message, `Unexpected argument '${args[0] ?? ''}'`);
          assert.deepStrictEqual(error.details, {
            reason: 'option-before-command',
            argument: args[0]
          });

          return true;
        }
      );
    }

    assert.strictEqual(handled, false);
  });

  test('rejects short options before command path', async () => {
    const commandRegistry = defineCommandRegistry([
      defineCommand({
        path: ['users'],
        options: {},
        handle() {
          return 'ok';
        }
      })
    ] as const);

    await assert.rejects(
      () => prepareCommandFromArgs(commandRegistry, ['-x', 'users']),
      (error) => {
        assert.ok(error instanceof IcoreError);
        assert.strictEqual(error.code, 'UNEXPECTED_ARGUMENT');
        assert.strictEqual(error.message, 'Unexpected argument \'-x\'');
        assert.deepStrictEqual(error.details, {
          reason: 'option-before-command',
          argument: '-x'
        });

        return true;
      }
    );
  });

  test('rejects options between registry command path segments', async () => {
    const commandRegistry = defineCommandRegistry([
      defineCommand({
        path: ['users', 'current'],
        options: {
          format: {
            type: 'string',
            choices: ['json', 'table']
          }
        },
        handle() {
          return 'ok';
        }
      })
    ] as const);

    await assert.rejects(
      () => prepareCommandFromArgs(commandRegistry, [
        'users',
        '--format',
        'json',
        'current'
      ]),
      (error) => {
        assert.ok(error instanceof IcoreError);
        assert.strictEqual(error.code, 'UNEXPECTED_ARGUMENT');
        assert.strictEqual(error.message, 'Unexpected argument \'--format\'');
        assert.deepStrictEqual(error.details, {
          reason: 'option-before-command',
          argument: '--format'
        });

        return true;
      }
    );
  });

  test('accepts options after command path', async () => {
    const commandRegistry = defineCommandRegistry([
      defineCommand({
        path: ['users'],
        options: {
          verbose: {
            type: 'boolean'
          }
        },
        handle() {
          return 'ok';
        }
      })
    ] as const);

    const prepared = await prepareCommandFromArgs(commandRegistry, [
      'users',
      '--verbose'
    ]);

    assert.deepStrictEqual(prepared.options, {
      verbose: true
    });
    assert.strictEqual(prepared.matchedPath, prepared.path);
  });

  test('supports alias paths without accepting option-first syntax', async () => {
    const command = defineCommand({
      path: ['account', 'list'],
      aliases: [
        ['users', 'get-accounts']
      ],
      options: {
        format: {
          type: 'string'
        }
      },
      handle() {
        return 'ok';
      }
    });
    const commandRegistry = defineCommandRegistry([
      command
    ] as const);
    const prepared = await prepareCommandFromArgs(commandRegistry, [
      'users',
      'get-accounts',
      '--format=json'
    ]);

    assert.strictEqual(prepared.name, 'account list');
    assert.strictEqual(prepared.path, command.path);
    assert.strictEqual(prepared.matchedPath, command.aliases?.[0]);

    await assert.rejects(
      () => prepareCommandFromArgs(commandRegistry, [
        '--format=json',
        'users',
        'get-accounts'
      ]),
      /Unexpected argument '--format=json'/
    );
  });

  test('prepares aliases and runs canonical hooks once', async () => {
    let prepareCalls = 0;
    let handleCalls = 0;
    const command = defineCommand({
      path: ['account', 'list'],
      aliases: [
        ['users', 'get-accounts']
      ],
      options: {
        format: {
          type: 'string',
          required: true
        }
      },
      prepare({ options }) {
        prepareCalls += 1;

        return {
          format: options.format
        };
      }
    }, {
      handle({ payload }) {
        handleCalls += 1;

        return payload.format;
      }
    });
    const commandRegistry = defineCommandRegistry([
      command
    ] as const);
    const prepared = await prepareCommandFromArgs(commandRegistry, [
      'users',
      'get-accounts',
      '--format=json'
    ]);

    assert.strictEqual(prepared.name, 'account list');
    assert.strictEqual(prepared.path, command.path);
    assert.strictEqual(prepared.matchedPath, command.aliases?.[0]);
    assert.strictEqual(prepareCalls, 1);
    assert.strictEqual(handleCalls, 0);
    assert.strictEqual(
      await runPreparedCommand(commandRegistry, prepared, undefined),
      'json'
    );
    assert.strictEqual(prepareCalls, 1);
    assert.strictEqual(handleCalls, 1);
  });

  test('rejects missing required options during prepare', async () => {
    let handled = false;
    const commandRegistry = defineCommandRegistry([
      defineCommand({
        path: ['users'],
        options: {
          token: {
            type: 'string',
            required: true
          }
        },
        handle() {
          handled = true;
          return 'ok';
        }
      })
    ] as const);

    await assert.rejects(
      () => prepareCommandFromArgs(commandRegistry, ['users']),
      /Expected required argument '--token'/
    );
    assert.strictEqual(handled, false);
  });

  test('rejects invalid choices during prepare', async () => {
    let handled = false;
    const commandRegistry = defineCommandRegistry([
      defineCommand({
        path: ['users'],
        options: {
          format: {
            type: 'string',
            choices: ['json']
          }
        },
        handle() {
          handled = true;
          return 'ok';
        }
      })
    ] as const);

    await assert.rejects(
      () => prepareCommandFromArgs(commandRegistry, ['users', '--format', 'xml']),
      /Expected '--format' as one of: json/
    );
    assert.strictEqual(handled, false);
  });

  test('rejects invalid numbers during prepare', async () => {
    let handled = false;
    const commandRegistry = defineCommandRegistry([
      defineCommand({
        path: ['users'],
        options: {
          count: {
            type: 'number',
            integer: true
          }
        },
        handle() {
          handled = true;
          return 'ok';
        }
      })
    ] as const);

    await assert.rejects(
      () => prepareCommandFromArgs(commandRegistry, ['users', '--count', 'many']),
      /Expected '--count' as number/
    );
    assert.strictEqual(handled, false);
  });

  test('rejects unexpected positionals during prepare', async () => {
    let handled = false;
    const commandRegistry = defineCommandRegistry([
      defineCommand({
        path: ['users'],
        options: {},
        handle() {
          handled = true;
          return 'ok';
        }
      })
    ] as const);

    await assert.rejects(
      () => prepareCommandFromArgs(commandRegistry, ['users', 'extra']),
      /Unexpected positional argument for 'users': extra/
    );
    assert.strictEqual(handled, false);
  });

  test('reports canonical and matched paths for unexpected alias positionals', async () => {
    const command = defineCommand({
      path: ['account', 'list'],
      aliases: [
        ['users', 'get-accounts']
      ],
      options: {},
      handle() {
        return 'ok';
      }
    });
    const commandRegistry = defineCommandRegistry([
      command
    ] as const);

    await assert.rejects(
      () => prepareCommandFromArgs(commandRegistry, [
        'users',
        'get-accounts',
        'extra'
      ]),
      (error) => {
        assert.ok(error instanceof IcoreError);
        assert.strictEqual(error.code, 'UNEXPECTED_POSITIONAL');
        assert.strictEqual(
          error.message,
          'Unexpected positional argument for \'users get-accounts\': extra'
        );
        assert.deepStrictEqual(error.details, {
          command: 'account list',
          positional: 'extra',
          positionals: ['extra'],
          matchedPath: ['users', 'get-accounts']
        });

        return true;
      }
    );
  });

  test('rejects prepare hook errors before calling handlers', async () => {
    let handled = false;
    const commandRegistry = defineCommandRegistry([
      defineCommand({
        path: ['users'],
        options: {},
        prepare() {
          throw new Error('prepare failed');
        }
      }, {
        handle() {
          handled = true;
          return 'ok';
        }
      })
    ] as const);

    await assert.rejects(
      () => prepareCommandFromArgs(commandRegistry, ['users']),
      /prepare failed/
    );
    assert.strictEqual(handled, false);
  });

  test('returns command metadata before command context is created', async () => {
    const command = defineCommand({
      path: ['users'],
      metadata: {
        resource: 'database'
      } as const,
      options: {},
      handle() {
        return 'ok';
      }
    });
    const commandRegistry = defineCommandRegistry([
      command
    ] as const);

    const prepared: PreparedCommand<typeof command> = await prepareCommandFromArgs(
      commandRegistry,
      ['users']
    );

    assert.strictEqual(prepared.command.metadata?.resource, 'database');
  });

  test('returns typed prepare payload before command context is created', async () => {
    const options = {
      name: {
        type: 'string',
        required: true
      }
    } as const;
    const command = defineCommand({
      path: ['users'],
      options,
      prepare({ options: parsedOptions }) {
        return {
          normalizedName: parsedOptions.name.trim().toLowerCase()
        };
      }
    }, {
      handle({ payload, context }: {
        payload: { normalizedName: string };
        context: { prefix: string };
      }) {
        return `${context.prefix}:${payload.normalizedName}`;
      }
    });
    const commandRegistry = defineCommandRegistry([
      command
    ] as const);

    const prepared: PreparedCommand<typeof command> = await prepareCommandFromArgs(
      commandRegistry,
      [
        'users',
        '--name',
        ' Alice '
      ]
    );
    const normalizedName: string = prepared.payload.normalizedName;

    assert.strictEqual(normalizedName, 'alice');
    assert.strictEqual(
      await runPreparedCommand(commandRegistry, prepared, {
        prefix: 'user'
      }),
      'user:alice'
    );
  });

  test('narrows prepared payload by command name in registry unions', async () => {
    const accountCommand = defineCommand({
      path: ['accounts'],
      options: {},
      prepare() {
        return {
          accountId: 'account-id'
        };
      }
    }, {
      handle({ payload, context }: {
        payload: { accountId: string };
        context: { prefix: string };
      }) {
        return `${context.prefix}:${payload.accountId}`;
      }
    });
    const projectCommand = defineCommand({
      path: ['projects'],
      options: {},
      prepare() {
        return {
          projectId: 'project-id'
        };
      }
    }, {
      handle({ payload }: { payload: { projectId: string } }) {
        return payload.projectId;
      }
    });
    const commandRegistry = defineCommandRegistry([
      accountCommand,
      projectCommand
    ] as const);

    const prepared = await prepareCommandFromArgs(commandRegistry, ['accounts']);

    if (!isPreparedCommandName(prepared, 'accounts')) {
      assert.fail('Expected accounts command');
    }

    const payload: CommandPayload<typeof accountCommand> = prepared.payload;
    const context: CommandContext<typeof accountCommand> = {
      prefix: 'account'
    };
    const result: CommandResult<typeof accountCommand> = await runPreparedCommand(
      commandRegistry,
      prepared,
      context
    );

    assert.strictEqual(payload.accountId, 'account-id');
    assert.strictEqual(result, 'account:account-id');
  });
});

describe('runPreparedCommand', () => {
  test('runs prepared commands with parsed input and command context', async () => {
    const options = {
      name: {
        type: 'string',
        required: true
      }
    } as const;
    let handled = false;
    const command = defineCommand({
      path: ['users'],
      options,
      allowExtraPositionals: true,
      prepare(input: PreparedCommandInput<typeof options>) {
        assert.strictEqual(input.options.name, 'Alice');
        assert.strictEqual(input.provided.name, true);
        assert.deepStrictEqual(input.positionals, ['extra']);
      }
    }, {
      handle({ options: parsedOptions, provided, positionals, context }: {
        options: { name: string };
        provided: { name: boolean };
        positionals: readonly string[];
        context: { accountId: string };
      }) {
        handled = true;

        return [
          context.accountId,
          parsedOptions.name,
          String(provided.name),
          positionals.join(',')
        ].join(':');
      }
    });
    const commandRegistry = defineCommandRegistry([
      command
    ] as const);

    const prepared = await prepareCommandFromArgs(commandRegistry, [
      'users',
      '--name',
      'Alice',
      'extra'
    ]);

    assert.strictEqual(handled, false);
    assert.strictEqual(
      await runPreparedCommand(commandRegistry, prepared, {
        accountId: 'account-id'
      }),
      'account-id:Alice:true:extra'
    );
    assert.strictEqual(handled, true);
  });

  test(
    'keeps unknown short options as positionals when extra positionals are allowed',
    async () => {
      const commandRegistry = defineCommandRegistry([
        defineCommand({
          path: ['users'],
          options: {},
          allowExtraPositionals: true,
          handle({ positionals }) {
            return positionals.join(',');
          }
        })
      ] as const);

      const prepared = await prepareCommandFromArgs(commandRegistry, [
        'users',
        '-x'
      ]);

      assert.deepStrictEqual(prepared.positionals, ['-x']);
      assert.strictEqual(await runPreparedCommand(commandRegistry, prepared, undefined), '-x');
    }
  );

  test('runs prepared commands from registries with mixed context types', async () => {
    const accountCommand = defineCommand({
      path: ['accounts'],
      options: {},
      handle({ context }: { context: { accountId: string } }) {
        return `account:${context.accountId}`;
      }
    });
    const projectCommand = defineCommand({
      path: ['projects'],
      options: {},
      handle({ context }: { context: { projectId: string } }) {
        return `project:${context.projectId}`;
      }
    });
    const commandRegistry = defineCommandRegistry([
      accountCommand,
      projectCommand
    ] as const);

    const prepared = await prepareCommandFromArgs(commandRegistry, ['accounts']);

    assert.strictEqual(prepared.command, accountCommand);

    if (prepared.name === 'accounts') {
      assert.strictEqual(
        await runPreparedCommand(commandRegistry, prepared, {
          accountId: 'account-id'
        }),
        'account:account-id'
      );
    }
    else {
      assert.fail('Expected accounts command');
    }
  });

  test(
    'runs narrowed prepared commands through the facade with their own context and result',
    async () => {
      const account = defineCommand({
        path: ['accounts'],
        options: {},
        handle({ context }: { context: { accountId: string } }) {
          return context.accountId;
        }
      });
      const project = defineCommand({
        path: ['projects'],
        options: {},
        handle({ context }: { context: { projectId: number } }) {
          return context.projectId;
        }
      });
      const commands = createCommands([account, project] as const);
      const prepared = await commands.prepare(['accounts']);

      if (!isPreparedCommandName(prepared, 'accounts')) {
        assert.fail('Expected accounts command');
      }

      const result: string = await commands.run(prepared, { accountId: 'account-id' });

      assert.strictEqual(result, 'account-id');

      function assertContextContract(selected: PreparedCommand<typeof account>): void {
        // @ts-expect-error The accounts command cannot use a project context.
        void commands.run(selected, { projectId: 42 });
      }

      void assertContextContract;
    }
  );

});

describe('mechanics', () => {
  test('throws machine-readable unknown command errors', async () => {
    const commandRegistry = defineCommandRegistry([
      defineCommand({
        path: ['users'],
        options: {},
        handle() {
          return 'users';
        }
      })
    ] as const);
    const assertUnknownCommandError = (error: unknown): boolean => {
      assert.ok(error instanceof IcoreError);
      assert.strictEqual(error.code, 'UNKNOWN_COMMAND');
      assert.strictEqual(error.message, 'Unknown command: unknown');
      assert.deepStrictEqual(error.details, {
        reason: 'unresolved',
        command: 'unknown',
        positionals: ['unknown']
      });

      return true;
    };

    assert.throws(
      () => resolveCommand(commandRegistry, ['unknown']),
      assertUnknownCommandError
    );

    await assert.rejects(
      () => prepareCommandFromArgs(commandRegistry, ['unknown']),
      assertUnknownCommandError
    );
  });

  test('calls prepare hooks before handlers in direct execution', async () => {
    const calls: string[] = [];
    const command = defineCommand({
      path: ['users'],
      options: {},
      prepare() {
        calls.push('prepare');
      }
    }, {
      handle({ context }: { context: { accountId: string } }) {
        calls.push('handle');

        return context.accountId;
      }
    });

    assert.strictEqual(
      await runCommand(command, ['users'], {
        accountId: 'account-id'
      }),
      'account-id'
    );
    assert.deepStrictEqual(calls, [
      'prepare',
      'handle'
    ]);
  });

  test('passes the same payload through direct and registry execution', async () => {
    const command = defineCommand({
      path: ['users'],
      options: {},
      prepare() {
        return {
          value: 'prepared'
        };
      }
    }, {
      handle({ payload }) {
        return payload.value;
      }
    });
    const commandRegistry = defineCommandRegistry([
      command
    ] as const);

    assert.strictEqual(
      await runCommand(command, ['users'], undefined),
      'prepared'
    );
    assert.strictEqual(
      await runCommandFromRegistry(commandRegistry, ['users'], undefined),
      'prepared'
    );
  });

  test('calls prepare hooks before handlers in registry execution', async () => {
    const calls: string[] = [];
    const commandRegistry = defineCommandRegistry([
      defineCommand({
        path: ['users'],
        options: {},
        prepare() {
          calls.push('prepare');
        }
      }, {
        handle({ context }: { context: { accountId: string } }) {
          calls.push('handle');

          return context.accountId;
        }
      })
    ] as const);

    assert.strictEqual(
      await runCommandFromRegistry(commandRegistry, ['users'], {
        accountId: 'account-id'
      }),
      'account-id'
    );
    assert.deepStrictEqual(calls, [
      'prepare',
      'handle'
    ]);
  });

  test('rejects options before the path in registry execution', async () => {
    let handled = false;
    const commandRegistry = defineCommandRegistry([
      defineCommand({
        path: ['users'],
        options: {},
        handle() {
          handled = true;
          return 'ok';
        }
      })
    ] as const);

    await assert.rejects(
      () => runCommandFromRegistry(commandRegistry, ['--unknown', 'users'], undefined),
      /Unexpected argument '--unknown'/
    );
    assert.strictEqual(handled, false);
  });
});

describe('runCommand', () => {
  test('runs handler with parsed options and context', async () => {
    const command = defineCommand({
      path: ['users', 'get-accounts'],
      options: {
        format: {
          type: 'string',
          choices: ['json', 'table'],
          default: 'table'
        }
      },
      handle({ options, context }: {
        options: { format: 'json' | 'table' };
        context: { accountId: string };
      }) {
        return `${context.accountId}:${options.format}`;
      }
    });

    await assert.doesNotReject(async () => {
      assert.strictEqual(
        await runCommand(
          command,
          ['users', 'get-accounts', '--format', 'json'],
          { accountId: 'account-id' }
        ),
        'account-id:json'
      );
    });
  });

  test('runs direct commands through alias paths with named options', async () => {
    let handleCalls = 0;
    const command = defineCommand({
      path: ['account', 'list'],
      aliases: [
        ['users', 'get-accounts']
      ],
      options: {
        format: {
          type: 'string',
          required: true
        }
      },
      handle({ options }) {
        handleCalls += 1;

        return options.format;
      }
    });

    assert.strictEqual(
      await runCommand(
        command,
        ['users', 'get-accounts', '--format=json'],
        undefined
      ),
      'json'
    );
    assert.strictEqual(
      await runCommand(
        command,
        ['users', 'get-accounts', '--format=table'],
        undefined
      ),
      'table'
    );
    assert.strictEqual(handleCalls, 2);
  });

  test('rejects before-command options during direct execution', async () => {
    const command = defineCommand({
      path: ['users', 'get-accounts'],
      options: {},
      handle() {
        return 'ok';
      }
    });

    await assert.rejects(
      () => runCommand(command, ['--unknown', 'users', 'get-accounts'], undefined),
      /Unexpected argument '--unknown'/
    );
  });

  test('throws machine-readable command path mismatch errors', async () => {
    const command = defineCommand({
      path: ['users', 'get-accounts'],
      options: {},
      handle() {
        return 'ok';
      }
    });

    await assert.rejects(
      () => runCommand(command, ['users', 'unknown'], undefined),
      (error) => {
        assert.ok(error instanceof IcoreError);
        assert.strictEqual(error.code, 'UNKNOWN_COMMAND');
        assert.strictEqual(error.message, 'Expected command \'users get-accounts\'');
        assert.deepStrictEqual(error.details, {
          reason: 'path-mismatch',
          command: 'users get-accounts',
          path: ['users', 'get-accounts'],
          positionals: ['users', 'unknown']
        });

        return true;
      }
    );
  });

  test('rejects options before command path', async () => {
    let handled = false;
    const command = defineCommand({
      path: ['users', 'get-accounts'],
      options: {
        verbose: {
          type: 'boolean'
        }
      },
      handle() {
        handled = true;
        return 'ok';
      }
    });

    for (const args of [
      ['--unknown', 'users', 'get-accounts'],
      ['--verbose', 'users', 'get-accounts'],
      ['-x', 'users', 'get-accounts']
    ]) {
      await assert.rejects(
        () => runCommand(command, args, undefined),
        (error) => {
          assert.ok(error instanceof IcoreError);
          assert.strictEqual(error.code, 'UNEXPECTED_ARGUMENT');
          assert.strictEqual(error.message, `Unexpected argument '${args[0] ?? ''}'`);
          assert.deepStrictEqual(error.details, {
            reason: 'option-before-command',
            argument: args[0]
          });

          return true;
        }
      );
    }

    assert.strictEqual(handled, false);
  });

  test('accepts options after command path', async () => {
    const command = defineCommand({
      path: ['users', 'get-accounts'],
      options: {
        format: {
          type: 'string',
          choices: ['json', 'table'],
          default: 'table'
        }
      },
      handle({ options }) {
        return options.format;
      }
    });

    assert.strictEqual(
      await runCommand(
        command,
        ['users', 'get-accounts', '--format', 'json'],
        undefined
      ),
      'json'
    );
  });

  test('rejects options between command path segments', async () => {
    let handled = false;
    const command = defineCommand({
      path: ['users', 'current'],
      options: {
        format: {
          type: 'string',
          choices: ['json', 'table']
        }
      },
      handle() {
        handled = true;
        return 'ok';
      }
    });

    await assert.rejects(
      () => runCommand(
        command,
        ['users', '--format', 'json', 'current'],
        undefined
      ),
      (error) => {
        assert.ok(error instanceof IcoreError);
        assert.strictEqual(error.code, 'UNEXPECTED_ARGUMENT');
        assert.strictEqual(error.message, 'Unexpected argument \'--format\'');
        assert.deepStrictEqual(error.details, {
          reason: 'option-before-command',
          argument: '--format'
        });

        return true;
      }
    );

    assert.strictEqual(handled, false);
  });

  test('passes user-provided option metadata to handler', async () => {
    const command = defineCommand({
      path: ['users', 'get-accounts'],
      options: {
        format: {
          type: 'string',
          choices: ['json', 'table'],
          default: 'table'
        }
      },
      handle({ provided }) {
        return provided.format ? 'explicit' : 'default';
      }
    });

    assert.strictEqual(
      await runCommand(command, ['users', 'get-accounts'], undefined),
      'default'
    );
  });

  test('runs handler with short option aliases', async () => {
    const command = defineCommand({
      path: ['users', 'get-accounts'],
      options: {
        name: {
          type: 'string',
          alias: 'n'
        },
        count: {
          type: 'number',
          alias: 'c'
        },
        verbose: {
          type: 'boolean',
          alias: 'v'
        }
      },
      handle({ options }) {
        return [
          options.name,
          String(options.count),
          String(options.verbose)
        ].join(':');
      }
    });

    assert.strictEqual(
      await runCommand(
        command,
        [
          'users',
          'get-accounts',
          '-n',
          'User',
          '-c',
          '10',
          '-v'
        ],
        undefined
      ),
      'User:10:true'
    );
  });

  test('rejects duplicate options provided by short and long names', async () => {
    const command = defineCommand({
      path: ['users', 'get-accounts'],
      options: {
        verbose: {
          type: 'boolean',
          alias: 'v'
        }
      },
      handle() {
        return 'ok';
      }
    });

    await assert.rejects(
      () => runCommand(
        command,
        [
          'users',
          'get-accounts',
          '-v',
          '--verbose'
        ],
        undefined
      ),
      /Unexpected duplicate argument '--verbose'/
    );
  });

  test('runs handler with negated boolean options', async () => {
    const command = defineCommand({
      path: ['users', 'get-accounts'],
      options: {
        cache: {
          type: 'boolean',
          default: true
        }
      },
      handle({ options, provided }) {
        return `${String(options.cache)}:${String(provided.cache)}`;
      }
    });

    assert.strictEqual(
      await runCommand(
        command,
        ['users', 'get-accounts', '--no-cache'],
        undefined
      ),
      'false:true'
    );
  });

  test('rejects explicit and negated values for flag-only boolean options', async () => {
    const command = defineCommand({
      path: ['users', 'get-accounts'],
      options: {
        cache: {
          type: 'boolean',
          default: false,
          syntax: 'flag'
        }
      },
      handle({ options }) {
        return String(options.cache);
      }
    });

    assert.strictEqual(
      await runCommand(command, ['users', 'get-accounts', '--cache'], undefined),
      'true'
    );

    for (const arg of [
      '--cache=true',
      '--cache=false',
      '--no-cache'
    ]) {
      await assert.rejects(
        () => runCommand(command, ['users', 'get-accounts', arg], undefined),
        /Expected '--cache' as boolean flag/
      );
    }
  });

  test('rejects negated non-boolean and unknown options', async () => {
    const command = defineCommand({
      path: ['users', 'get-accounts'],
      options: {
        name: {
          type: 'string'
        },
        cache: {
          type: 'boolean'
        }
      },
      handle() {
        return 'ok';
      }
    });

    await assert.rejects(
      () => runCommand(command, ['users', 'get-accounts', '--no-name'], undefined),
      /Unexpected argument '--no-name'/
    );

    await assert.rejects(
      () => runCommand(command, ['users', 'get-accounts', '--no-unknown'], undefined),
      /Unexpected argument '--no-unknown'/
    );
  });

  test('rejects explicit values for negated boolean options', async () => {
    const command = defineCommand({
      path: ['users', 'get-accounts'],
      options: {
        cache: {
          type: 'boolean'
        }
      },
      handle() {
        return 'ok';
      }
    });

    for (const value of [
      'true',
      'false'
    ]) {
      await assert.rejects(
        () => runCommand(
          command,
          ['users', 'get-accounts', `--no-cache=${value}`],
          undefined
        ),
        /Unexpected argument '--no-cache'/
      );
    }
  });

  test('throws machine-readable unexpected positional errors', async () => {
    const command = defineCommand({
      path: ['users', 'get-accounts'],
      options: {},
      handle() {
        return 'ok';
      }
    });

    await assert.rejects(
      () => runCommand(command, ['users', 'get-accounts', 'extra'], undefined),
      (error) => {
        assert.ok(error instanceof IcoreError);
        assert.strictEqual(error.code, 'UNEXPECTED_POSITIONAL');
        assert.strictEqual(
          error.message,
          'Unexpected positional argument for \'users get-accounts\': extra'
        );
        assert.deepStrictEqual(error.details, {
          command: 'users get-accounts',
          positional: 'extra',
          positionals: ['extra']
        });

        return true;
      }
    );
  });
});

describe('Commands', () => {
  test('applies flag grouping only on the selected route and its aliases', async () => {
    const options = {
      all: { type: 'boolean', alias: 'a' },
      brief: { type: 'boolean', alias: 'b' },
      color: { type: 'boolean', alias: 'c' },
      tag: { type: 'string', alias: 't', multiple: true }
    } as const;
    const parent = defineCommand({
      path: ['items'],
      options,
      allowExtraPositionals: true,
      handle({ positionals }) { return positionals; }
    });
    const list = defineCommand({
      path: ['items', 'list'],
      aliases: [['ls']],
      options,
      allowGroupedFlags: true,
      prepare({ options, provided }) {
        return { options, provided };
      }
    }, {
      handle({ payload }) { return payload; }
    });
    const commands = createCommands([parent, list]);
    const grouped = await commands.prepare(['ls', '-abc', '--tag=x', '-t', 'y']);
    const separate = await commands.prepare([
      'items', 'list', '-a', '-b', '-c', '-t', 'x', '-t', 'y'
    ]);

    assert.deepEqual(grouped.payload, separate.payload);
    assert.deepEqual(grouped.payload, {
      options: { all: true, brief: true, color: true, tag: ['x', 'y'] },
      provided: { all: true, brief: true, color: true, tag: true }
    });
    assert.deepEqual(await commands.runFromArgs(['items', '-abc'], undefined), ['-abc']);
    await assert.rejects(commands.prepare(['items', 'list', '-at']), {
      code: 'UNEXPECTED_ARGUMENT'
    });
    await assert.rejects(commands.prepare(['ls', '--tag=x', '-t']), {
      code: 'INVALID_OPTION_TYPE'
    });
  });

  test('never executes a parent when the selected child has a parsing error', async () => {
    const calls: string[] = [];
    const parent = defineCommand({
      path: ['jobs'],
      options: { verbose: { type: 'boolean' } },
      allowExtraPositionals: true,
      handle() {
        calls.push('parent');
      }
    });
    const child = defineCommand({
      path: ['jobs', 'list'],
      aliases: [['jobs', 'ls']],
      options: { verbose: { type: 'boolean', alias: 'v' } },
      handle() {
        calls.push('child');
      }
    });

    for (const definitions of [[parent, child], [child, parent]] as const) {
      const commands = createCommands(definitions);

      for (const verb of ['list', 'ls']) {
        const leading = ['--verbose', 'jobs', verb, '-v'];
        const duplicate = ['jobs', verb, '--verbose', '-v'];

        assert.throws(() => commands.resolveFromArgs(leading), /Unexpected argument '--verbose'/);
        await assert.rejects(commands.runFromArgs(leading, undefined), (error) =>
          IcoreError.is(error, 'UNEXPECTED_ARGUMENT')
            && error.details.reason === 'option-before-command');
        await assert.rejects(commands.runFromArgs(duplicate, undefined), (error) =>
          IcoreError.is(error, 'DUPLICATE_ARGUMENT'));
      }
    }

    assert.deepEqual(calls, []);
  });

  test('rejects foreign and copied preparations for the same definition', async () => {
    let handled = 0;
    const status = defineCommand({
      path: ['status'],
      options: { raw: { type: 'boolean' } },
      handle() {
        handled += 1;
      }
    });
    const a = createCommands([status]);
    const b = createCommands([status]);
    const prepared = await a.prepare(['status', '--raw']);

    assert.equal('handle' in prepared.command, false);
    assert.equal(Object.isFrozen(prepared), true);
    assert.equal(Object.isFrozen(prepared.options), true);
    assert.equal(Object.isFrozen(prepared.provided), true);
    assert.equal(Object.isFrozen(prepared.positionals), true);
    assert.equal(Object.isFrozen(prepared.command.path), true);
    assert.equal(Object.isFrozen(prepared.command.options.raw), true);
    await assert.rejects(b.run(prepared, undefined), /prepared by this registry/);
    await assert.rejects(
      runPreparedCommand(b.registry, prepared, undefined),
      /prepared by this registry/
    );
    // @ts-expect-error Copying a prepared command loses its registry identity.
    await assert.rejects(a.run({ ...prepared }, undefined), /prepared by this registry/);
    await assert.rejects(
      // @ts-expect-error Replacing the options cannot produce a prepared command.
      a.run({ ...prepared, options: { raw: false } }, undefined),
      /prepared by this registry/
    );
    assert.equal(handled, 0);
    await a.run(prepared, undefined);
    assert.equal(handled, 1);
  });

  test('binds definitions to a builder and snapshots route and schema inputs', async () => {
    type Types = { context: undefined; metadata: string; result: string };
    const a = createCommand.withTypes<Types>({ metadataRequired: true });
    const b = createCommand.withTypes<Types>({ metadataRequired: true });
    const path: [string] = ['status'];
    const options = { format: { type: 'string' as const, default: 'table' } };
    const status = a.define({
      path,
      options,
      metadata: 'status',
      handle(input) {
        return input.options.format;
      }
    });

    path[0] = 'other';
    options.format.default = 'json';
    const definitions = [status];
    const commands = a.registry(definitions);

    definitions.pop();
    assert.deepEqual(commands.names, ['status']);
    assert.equal(await commands.runFromArgs(['status'], undefined), 'table');
    assert.throws(() => b.registry([status]), /from this builder/);
    assert.throws(() => b.run(status, ['status'], undefined), /from this builder/);
    assert.throws(() => Reflect.apply(a.define, a, [
      { path: ['x'], options: {}, handle() {} }
    ]), /metadata/);
    assert.throws(() => Reflect.apply(createCommands, undefined, [
      [{ path: ['x'], options: {}, handle() {} }]
    ]), /created by define/);
  });

  test('resolves per-invocation metadata after preparation and before execution', async () => {
    type Types = {
      context: undefined;
      result: string;
      metadata: { resources: readonly ('db' | 'sdk')[] };
    };
    const builder = createCommand.withTypes<Types>({ metadataRequired: true });
    const jobs = builder.define({
      path: ['jobs'],
      options: { sync: { type: 'boolean' } },
      metadata: { resources: ['db'] },
      async prepare({ options }) {
        return { sync: options.sync === true };
      }
    }, {
      async resolveMetadata(payload, metadata) {
        return payload.sync ? { resources: ['db', 'sdk'] } : metadata;
      },
      handle({ payload }) {
        return payload.sync ? 'sync' : 'local';
      }
    });
    const registry = builder.registry([jobs]);
    const sync = await registry.prepare(['jobs', '--sync']);
    const local = await registry.prepare(['jobs']);

    assert.deepEqual(sync.metadata.resources, ['db', 'sdk']);
    assert.deepEqual(local.metadata.resources, ['db']);
    assert.deepEqual(jobs.metadata.resources, ['db']);
    assert.equal(await registry.run(sync, undefined), 'sync');
  });
});

function assertStrictDeclarationTypes(): void {
  type Types = { context: undefined; result: string; metadata: { owner: string } };
  const builder = createCommand.withTypes<Types>({ metadataRequired: true });
  const raw = { path: ['jobs'] as const, options: {}, handle() { return 42; } };
  const other = defineCommand(raw);
  const missing = {
    path: ['jobs'] as const,
    options: {},
    metadata: { owner: 'user' },
    handle({ payload }: { payload: { id: string } }) {
      return payload.id;
    }
  };

  // @ts-expect-error The registry accepts only descriptors from its own builder.
  builder.registry([raw]);
  // @ts-expect-error This command lacks the required result and metadata types.
  builder.registry([other]);
  // @ts-expect-error Direct execution enforces the same restrictions.
  void builder.run(other, ['jobs'], undefined);
  // @ts-expect-error Even an unbound registry requires a command descriptor.
  createCommands([raw]);
  // @ts-expect-error A new path requires a new definition.
  createCommands([{ ...other, path: ['alias'] as const }]);
  // @ts-expect-error A typed handler payload requires prepare.
  defineCommand(missing);
  // @ts-expect-error Bound commands also require prepare for typed payloads.
  builder.define(missing);

  builder.define({
    path: ['jobs'],
    options: {},
    metadata: { owner: 'jobs' },
    prepare: () => ({ count: 1 })
  }, {
    resolveMetadata(payload) {
      // @ts-expect-error The payload exposes only fields returned by prepare.
      void payload.other;
      return { owner: 'jobs' };
    },
    handle: () => 'ok'
  });
}

void assertStrictDeclarationTypes;
