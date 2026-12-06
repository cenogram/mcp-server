// Runtime shape spec tied to a TS type: `satisfies Spec<T>` turns any drift between spec and T into a tsc error.
// `decimal`: a NUMERIC column that arrives as a decimal string while T says number (consumers coerce with Number()).

type Present<V> = Exclude<V, undefined>;
type KindOf<V> = V extends null ? "null"
  : V extends string ? "string"
  : V extends number ? "number"
  : V extends boolean ? "boolean"
  : V extends readonly unknown[] ? "array"
  : V extends object ? "object"
  : never;
type Literals<V> = Extract<V, string | number>;
type IsWide<L> = string extends L ? true : number extends L ? true : false;
type ObjectOf<V> = Exclude<Extract<V, object>, readonly unknown[]>;
type ArrayOf<V> = Extract<V, readonly unknown[]>;

// A literal union lists exactly its members; a wide string/number lists none.
type ValuesPart<V> = [Literals<V>] extends [never] ? { values?: never }
  : IsWide<Literals<V>> extends true ? { values?: never }
  : { values: { [L in Literals<V>]: true } };
type DecimalPart<V> = "number" extends KindOf<V>
  ? ("string" extends KindOf<V> ? { decimal?: never } : { decimal?: true })
  : { decimal?: never };
type ObjectPart<V> = [ObjectOf<V>] extends [never] ? { object?: never } : { object: Spec<ObjectOf<V>> };
type ItemsPart<V> = [ArrayOf<V>] extends [never] ? { items?: never } : { items: FieldSpec<ArrayOf<V>[number]> };

type IsUnknown<V> = unknown extends V ? true : false;

/** Kinds are an object, not a list: `satisfies` then rejects a missing AND an extra kind. An `unknown` field
 *  takes `{ kinds: { unknown: true } }`: any value passes, only a missing key is flagged (KindOf<unknown> is never). */
export type FieldSpec<V> = IsUnknown<V> extends true ? { kinds: { unknown: true } }
  : { kinds: { [K in KindOf<V>]: true } } & ValuesPart<V> & DecimalPart<V> & ObjectPart<V> & ItemsPart<V>;
type OptionalPart<T, K extends keyof T> = Record<never, never> extends Pick<T, K> ? { optional: true } : { optional?: never };
export type Spec<T> = { [K in keyof T]-?: FieldSpec<Present<T[K]>> & OptionalPart<T, K> };

interface RuntimeNode {
  kinds: Record<string, true>;
  values?: Record<string, true>;
  decimal?: true;
  optional?: true;
  object?: Record<string, RuntimeNode>;
  items?: RuntimeNode;
}

const DECIMAL = /^-?\d+(\.\d+)?$/;
const has = (rec: object, key: string): boolean => Object.prototype.hasOwnProperty.call(rec, key);

function kindOfValue(v: unknown): string {
  if (v === undefined) return "undefined";
  if (v === null) return "null";
  return Array.isArray(v) ? "array" : typeof v;
}

function check(node: RuntimeNode, value: unknown, path: string, out: Set<string>): void {
  const kind = kindOfValue(value);
  // undefined = key absent: JSON has no undefined, so an undefined property is a missing one.
  if (kind === "undefined") {
    if (!node.optional) out.add(`${path}: missing`);
    return;
  }
  if (has(node.kinds, "unknown")) return;
  if (node.decimal && kind === "string") {
    if (!DECIMAL.test(value as string)) out.add(`${path}: ${JSON.stringify(value)} is not a decimal string`);
    return;
  }
  if (node.decimal && kind === "number") {
    out.add(`${path}: number, the spec says the wire carries a decimal string`);
    return;
  }
  if (!has(node.kinds, kind)) {
    out.add(`${path}: ${kind} is not one of ${Object.keys(node.kinds).join("|")}`);
    return;
  }
  if (node.values && (kind === "string" || kind === "number") && !has(node.values, String(value))) {
    out.add(`${path}: ${JSON.stringify(value)} is not one of ${Object.keys(node.values).join("|")}`);
  }
  if (kind === "object" && node.object) {
    for (const [key, child] of Object.entries(node.object)) check(child, (value as Record<string, unknown>)[key], `${path}.${key}`, out);
  }
  if (kind === "array" && node.items) {
    for (const el of value as unknown[]) check(node.items, el, `${path}[]`, out);
  }
}

/** Violations of `value` against the spec (extra keys in the value are fine); empty = conforms. Paths merge array indexes into `[]`. */
export function checkSpec(spec: object, value: unknown, path = "$"): string[] {
  const out = new Set<string>();
  check({ kinds: { object: true }, object: spec as Record<string, RuntimeNode> }, value, path, out);
  return [...out].sort();
}
