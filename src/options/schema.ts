/**
 * Модуль описывает опции команд, объединяет схемы и выводит типы значений и признаков их передачи.
 *
 * Разбор командной строки, проверка значений и выбор команды выполняются в других модулях.
 */

type OptionBase<TType extends string, TValue> = {
  /** Тип значения после разбора. */
  type: TType;
  /** Короткое имя из одной латинской буквы. */
  alias?: string;
  /** Требует явной передачи опции, если нет значения по умолчанию. */
  required?: boolean;
  default?: TValue;
};

/**
 * Значение до проверки по схеме. Опция со значением даёт строку, флаг даёт true, а отрицательная
 * форма известной логической опции даёт false.
 */
export type RawOptionValue = string | boolean;

/**
 * У строковой опции список choices, заданный через as const, сужает тип результата до перечисленных
 * строк.
 */
export type StringOption<TChoices extends readonly string[] = readonly string[]> =
  OptionBase<'string', TChoices[number] | string> & {
    /** Допустимые строки с учётом регистра. */
    choices?: TChoices;
  };

/** Логическая опция допускает флаг и его отрицание, если схема не ограничивает синтаксис. */
export type BooleanOption = OptionBase<'boolean', boolean> & {
  /** Разрешает только присутствие флага без явного значения и отрицания. */
  syntax?: 'flag';
};

/**
 * Числовая опция с включительными границами. В командной строке допустима десятичная запись без
 * экспоненты, знака плюс и лишних начальных нулей. Можно потребовать целое значение.
 */
export type NumberOption<TChoices extends readonly number[] = readonly number[]> =
  OptionBase<'number', TChoices[number] | number> & {
    /** Допустимые числовые значения. */
    choices?: TChoices;
    /** Требует безопасное целое число без ненулевой дробной части в исходной записи. */
    integer?: boolean;
    /** Нижняя граница включительно. */
    min?: number;
    /** Верхняя граница включительно. */
    max?: number;
  };

/** Поддерживаемые варианты объявления опции. */
export type OptionDefinition =
  | StringOption
  | BooleanOption
  | NumberOption;

/** Ключи схемы совпадают с полными именами опций без префикса --. */
export type OptionsSchema = Record<string, OptionDefinition>;

type Simplify<TValue> = {
  [TName in keyof TValue]: TValue[TName];
} & {};

type MergeOptionsSchemaPair<
  TLeft extends OptionsSchema,
  TRight extends OptionsSchema
> = Simplify<Omit<TLeft, keyof TRight> & TRight>;

type MergeOptionsSchemasWithResult<
  TSchemas extends readonly OptionsSchema[],
  TResult extends OptionsSchema
> = TSchemas extends readonly [
  infer THead extends OptionsSchema,
  ...infer TRest extends readonly OptionsSchema[]
]
  ? MergeOptionsSchemasWithResult<
    TRest,
    MergeOptionsSchemaPair<TResult, THead>
  >
  : TResult;

/** Тип объединённой схемы учитывает порядок аргументов mergeOptionsSchema. */
export type MergeOptionsSchemas<TSchemas extends readonly OptionsSchema[]> =
  MergeOptionsSchemasWithResult<TSchemas, Record<never, never>>;

type StringOptionValue<TOption> =
  TOption extends { choices: readonly (infer TChoice extends string)[] }
    ? TChoice
    : string;

type NumberOptionValue<TOption> =
  TOption extends { choices: readonly (infer TChoice extends number)[] }
    ? TChoice
    : number;

type OptionValue<TOption> =
  TOption extends { type: 'string' }
    ? StringOptionValue<TOption>
    : TOption extends { type: 'boolean' }
      ? boolean
      : TOption extends { type: 'number' }
        ? NumberOptionValue<TOption>
        : never;

type OptionIsAlwaysPresent<TOption> = TOption extends { required: true }
  ? true
  : TOption extends { default: unknown }
    ? true
    : false;

/**
 * Обязательные опции и опции со значением по умолчанию всегда определены. Остальные могут иметь
 * значение undefined.
 */
export type InferOptions<TSchema extends OptionsSchema> = {
  [TName in keyof TSchema]: OptionIsAlwaysPresent<TSchema[TName]> extends true
    ? OptionValue<TSchema[TName]>
    : OptionValue<TSchema[TName]> | undefined;
};

/**
 * Для явно переданной опции признак равен true, даже если её значение совпадает со значением по
 * умолчанию.
 */
export type InferProvidedOptions<TSchema extends OptionsSchema> = {
  [TName in keyof TSchema]: boolean;
};

/**
 * Объединяет схемы с сохранением литеральных типов. При совпадении имён используется последнее
 * объявление целиком.
 */
export function mergeOptionsSchema<
  const TSchema extends OptionsSchema,
  const TSchemas extends readonly OptionsSchema[]
>(
  schema: TSchema,
  ...schemas: TSchemas
): MergeOptionsSchemas<readonly [TSchema, ...TSchemas]> {
  const merged = Object.assign(
    Object.create(null) as OptionsSchema,
    schema
  );

  for (const nextSchema of schemas) {
    Object.assign(merged, nextSchema);
  }

  return { ...merged } as MergeOptionsSchemas<readonly [TSchema, ...TSchemas]>;
}
