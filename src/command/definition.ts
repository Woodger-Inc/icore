/**
 * Модуль объявления команд связывает путь и схему опций с функциями приложения.
 *
 * Дескриптор хранит неизменяемую копию объявления. Обработчики доступны только внутри пакета. Выбор
 * команды и порядок вызова обработчиков определяет реестр.
 */

import type {
  InferOptions,
  InferProvidedOptions,
  OptionDefinition,
  OptionsSchema
} from '../options/schema';

/** Непустая последовательность слов без пробелов и начального дефиса. */
export type CommandPath = readonly [string, ...string[]];

/** Проверенные опции, признаки их явного задания и аргументы после пути команды. */
export type PreparedCommandInput<TSchema extends OptionsSchema> = {
  readonly options: Readonly<InferOptions<TSchema>>;
  readonly provided: Readonly<InferProvidedOptions<TSchema>>;
  readonly positionals: readonly string[];
};

// Типы контекста и результата подготовки выводятся независимо, даже когда обработчик явно задаёт
// тип только одного из полей.
export type CommandInput<
  TSchema extends OptionsSchema,
  TContext,
  TPayload = void
> = PreparedCommandInput<TSchema> & {
  readonly context: TContext;
} & {
  readonly payload: TPayload;
};

type Preparation<TSchema extends OptionsSchema, TPayload> =
  (input: PreparedCommandInput<TSchema>) => TPayload | Promise<TPayload>;

// Сначала выводим тип результата prepare, затем проверяем обязательность этой функции.
type RequirePreparation<TSchema extends OptionsSchema, TPayload> =
  [TPayload] extends [void] ? unknown : { prepare: Preparation<TSchema, TPayload> };

type Metadata<T, TRequired extends boolean> = TRequired extends true
  ? { readonly metadata: T }
  : { readonly metadata?: T };

type Description<
  TSchema extends OptionsSchema,
  TPath extends CommandPath,
  TAliases extends readonly CommandPath[]
> = {
  readonly path: TPath;
  readonly aliases?: TAliases;
  readonly options: TSchema;
  readonly allowExtraPositionals?: boolean;
};

/**
 * Аргумент define(). Данные для обработчика и выбора метаданных может подготовить только prepare.
 */
export type CommandDefinition<
  TSchema extends OptionsSchema,
  TContext,
  TResult,
  TPath extends CommandPath = CommandPath,
  TMetadata = unknown,
  TPayload = void,
  TAliases extends readonly CommandPath[] = readonly CommandPath[],
  TRequired extends boolean = false
> = Description<TSchema, TPath, TAliases> & Metadata<TMetadata, TRequired> & {
  /** Проверяет прикладные ограничения до создания контекста. */
  prepare?: Preparation<TSchema, TPayload>;
  /** Уточняет метаданные по результату подготовки до открытия ресурсов. */
  resolveMetadata?: (
    payload: NoInfer<TPayload>,
    metadata: Metadata<TMetadata, TRequired>['metadata']
  ) => TMetadata | Promise<TMetadata>;
  /** Выполняет команду с готовыми данными и контекстом приложения. */
  handle: (input: CommandInput<NoInfer<TSchema>, TContext, TPayload>) => TResult | Promise<TResult>;
} & RequirePreparation<NoInfer<TSchema>, NoInfer<TPayload>>;

// При копировании через spread или отображаемый тип закрытое поле теряется.
declare class CommandIdentity {
  private readonly defined: void;
}

declare const commandTypes: unique symbol;

/** Пути копируются вместе с их сегментами, даже если входные массивы изменяемы. */
type SnapshotPaths<T extends readonly CommandPath[]> = {
  readonly [Index in keyof T]: Readonly<T[Index]>;
};

/** Из вложенных значений схемы отдельную копию получает только список choices. */
type SnapshotOption<T> = T extends OptionDefinition ? {
  readonly [Key in keyof T]: Key extends 'choices' ? Readonly<T[Key]> : T[Key];
} : never;

type SnapshotSchema<T extends OptionsSchema> = {
  readonly [Name in keyof T]: SnapshotOption<T[Name]>;
};

/** Неизменяемый дескриптор команды сохраняет выведенные типы и скрывает обработчики. */
export type DefinedCommand<
  TSchema extends OptionsSchema = OptionsSchema,
  TContext = unknown,
  TResult = unknown,
  TPath extends CommandPath = CommandPath,
  TMetadata = unknown,
  TPayload = unknown,
  TAliases extends readonly CommandPath[] = readonly CommandPath[],
  TRequired extends boolean = false
> = CommandIdentity & Description<
  SnapshotSchema<TSchema>,
  Readonly<TPath>,
  SnapshotPaths<TAliases>
> & Metadata<TMetadata, TRequired> & {
  readonly [commandTypes]: {
    context: TContext;
    result: TResult;
    payload: TPayload;
    aliases: SnapshotPaths<TAliases>;
  };
};

/** Контекст приложения, необходимый обработчику выбранной команды. */
export type CommandContext<C extends DefinedCommand> = C[typeof commandTypes]['context'];
/** Тип результата после завершения асинхронного обработчика. */
export type CommandResult<C extends DefinedCommand> = Awaited<C[typeof commandTypes]['result']>;
/** Данные, которые prepare передаёт обработчику. */
export type CommandPayload<C extends DefinedCommand> = C[typeof commandTypes]['payload'];

/** До уточнения имени команды контекст должен подходить каждому возможному обработчику. */
export type SharedCommandContext<C extends DefinedCommand> =
  (C extends DefinedCommand ? (context: CommandContext<C>) => void : never) extends
    (context: infer TContext) => void ? TContext : never;

type CommandPathName<TPath extends readonly string[]> =
  number extends TPath['length']
    ? string
    : TPath extends readonly [infer THead extends string]
      ? THead
      : TPath extends readonly [
        infer THead extends string,
        ...infer TRest extends readonly string[]
      ]
        ? `${THead} ${CommandPathName<TRest>}`
        : never;

/** Имя из слов основного пути, разделённых пробелами. */
export type CommandName<C extends DefinedCommand> = CommandPathName<C['path']>;
/** Основной и альтернативные пути, допустимые при вызове команды. */
export type CommandAcceptedPath<C extends DefinedCommand> =
  C['path'] | C[typeof commandTypes]['aliases'][number];

/** Общие типы команд одного приложения. Обязательность метаданных задаёт withTypes(). */
export type CommandTypeBindings = {
  context: unknown;
  result: unknown;
  metadata: unknown;
  metadataRequired?: boolean;
};

declare const boundTypes: unique symbol;

/** Закрытая метка связывает дескриптор с типами его конструктора. */
export type BoundDefinition<T extends CommandTypeBindings> = DefinedCommand & {
  readonly [boundTypes]: (bindings: T) => T;
};

/** Именованный тип позволяет приложению экспортировать команду в собственных декларациях. */
export type BoundCommandDefinition<
  T extends CommandTypeBindings,
  S extends OptionsSchema,
  R extends T['result'],
  P extends CommandPath,
  Payload,
  A extends readonly CommandPath[]
> = DefinedCommand<
  S,
  T['context'],
  R,
  P,
  T['metadata'],
  Payload,
  A,
  T['metadataRequired'] extends true ? true : false
> & Pick<BoundDefinition<T>, typeof boundTypes>;

/** При выводе типа результата сохраняется конкретный вариант, возвращаемый командой. */
export type BoundDefineCommand<T extends CommandTypeBindings> = <
  const S extends OptionsSchema,
  const P extends CommandPath,
  R extends T['result'],
  Payload = void,
  const A extends readonly CommandPath[] = readonly []
>(
  definition: CommandDefinition<
    S,
    T['context'],
    R,
    P,
    T['metadata'],
    Payload,
    A,
    T['metadataRequired'] extends true ? true : false
  >
) => BoundCommandDefinition<T, S, R, P, NoInfer<Payload>, A>;

type Hooks = {
  prepare?: (input: PreparedCommandInput<OptionsSchema>) => unknown;
  resolveMetadata?: (payload: unknown, metadata: unknown) => unknown;
  handle: (input: CommandInput<OptionsSchema, unknown, unknown>) => unknown;
};

const hooks = new WeakMap<DefinedCommand, Hooks>();

/** Возвращает обработчики только для исходного дескриптора. У копии нет записи в таблице. */
export function commandHooks(command: DefinedCommand): Hooks {
  const implementation = hooks.get(command);

  if (!implementation) {
    throw new TypeError('Expected a command created by define()');
  }

  return implementation;
}

/**
 * Проверяет копию пути. При копировании через Array.from пропуски превращаются в явные значения
 * undefined, которые нельзя принять за сегменты пути.
 */
function copyPath(path: unknown): CommandPath {
  if (!Array.isArray(path)) {
    throw new TypeError('Expected an array of command words');
  }

  const words = Array.from<unknown>(path);

  if (
    words.length === 0
    || words.some((word) =>
      typeof word !== 'string' || !word || /\s/.test(word) || word.startsWith('-')
    )
  ) {
    throw new TypeError('Expected nonempty command words without whitespace or leading dashes');
  }

  return Object.freeze(words) as CommandPath;
}

/** Копирует и замораживает схему, каждую опцию и список допустимых значений. */
function copySchema(options: OptionsSchema): OptionsSchema {
  return Object.freeze(Object.fromEntries(Object.entries(options).map(([name, option]) => {
    const choices = 'choices' in option && option.choices !== undefined
      ? { choices: Object.freeze([...option.choices]) }
      : {};

    return [name, Object.freeze({ ...option, ...choices })];
  }))) as OptionsSchema;
}

/**
 * Проверяет обработчик и пути, затем создаёт дескриптор для регистрации. Метаданные принадлежат
 * приложению и сохраняются по ссылке.
 */
export function defineCommand<
  const S extends OptionsSchema,
  const P extends CommandPath,
  Context = undefined,
  Result = unknown,
  M = unknown,
  Payload = void,
  const A extends readonly CommandPath[] = readonly []
>(
  definition: CommandDefinition<S, Context, Result, P, M, Payload, A>
): DefinedCommand<S, NoInfer<Context>, Result, P, M, NoInfer<Payload>, A> {
  const { path, aliases, options, prepare, handle, resolveMetadata, ...description } = definition;

  if (typeof handle !== 'function') {
    throw new TypeError('Expected a command handler');
  }

  if (aliases !== undefined && !Array.isArray(aliases)) {
    throw new TypeError('Expected an array of command aliases');
  }

  const descriptor = Object.freeze({
    ...description,
    path: copyPath(path),
    ...(aliases === undefined ? {} : { aliases: Object.freeze(Array.from(aliases, copyPath)) }),
    options: copySchema(options)
  }) as unknown as DefinedCommand<S, Context, Result, P, M, Payload, A>;

  // Точные типы обработчиков стираются только в закрытой таблице. Ключом служит сам дескриптор.
  hooks.set(descriptor, { prepare, handle, resolveMetadata } as unknown as Hooks);

  return descriptor;
}
