/**
 * Serializes a prepared value as indented JSON with a trailing newline.
 *
 * The caller converts application-specific types before serialization.
 */

const jsonIndentationSpaces = 2;

/** Throws for an unsupported top-level value and propagates JSON serialization errors. */
export function renderJson(value: unknown): string {
  const json = JSON.stringify(value, null, jsonIndentationSpaces);

  if (json === undefined) {
    throw new TypeError('Expected a JSON-serializable value');
  }

  return `${json}\n`;
}
