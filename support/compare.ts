export interface Difference {
  path: string;
  before: unknown;
  after: unknown;
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Compares two JSON values. A missing field, a changed value or another number of elements is a
 * difference. A field that only exists afterwards is listed in `added`: a new version may add fields.
 */
export function compare(before: unknown, after: unknown, path = ''): { differences: Difference[]; added: string[] } {
  if (isObject(before) && isObject(after)) {
    const parts = Object.keys(before).map((key) =>
      key in after
        ? compare(before[key], after[key], `${path}.${key}`)
        : { differences: [{ path: `${path}.${key}`, before: before[key], after: '(missing)' }], added: [] });
    return {
      differences: parts.flatMap((p) => p.differences),
      added: [...Object.keys(after).filter((key) => !(key in before)).map((key) => `${path}.${key}`), ...parts.flatMap((p) => p.added)],
    };
  }
  if (Array.isArray(before) && Array.isArray(after) && before.length === after.length) {
    const parts = before.map((value, i) => compare(value, after[i], `${path}[${i}]`));
    return { differences: parts.flatMap((p) => p.differences), added: parts.flatMap((p) => p.added) };
  }
  return { differences: JSON.stringify(before) === JSON.stringify(after) ? [] : [{ path, before, after }], added: [] };
}
