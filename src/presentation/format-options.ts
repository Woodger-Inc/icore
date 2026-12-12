/**
 * Defines the supported output formats, the shared --format option schema and its type guard.
 *
 * Other modules render results and run commands.
 */

import type { OptionsSchema } from '../options/schema';

/** The format type inferred from the shared list. */
export type PresentationFormat = typeof presentationFormats[number];

/** Formats supported by the built-in renderers. */
export const presentationFormats = ['json', 'table', 'csv'] as const;

/** Shared schema for --format. The default is a text table. */
export const presentationFormatOptions = {
  format: {
    type: 'string',
    choices: presentationFormats,
    default: 'table'
  }
} as const satisfies OptionsSchema;

/** Checks a string against the shared list of supported formats. */
export function isPresentationFormat(value: unknown): value is PresentationFormat {
  return typeof value === 'string'
    && presentationFormats.includes(value as PresentationFormat);
}
