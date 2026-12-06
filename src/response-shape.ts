// Guards on API response bodies: a body missing what a reader needs fails with one readable error, not a TypeError.
// The error is a plain fault (not an expected API answer), so it still reaches error reporting.

export type ShapeKind = "object" | "string" | "array" | "number";

export class ApiShapeError extends Error {
  constructor(what: string, options?: { cause?: unknown }) {
    super(`Unexpected response from the Cenogram API (${what}). Try again shortly.`, options);
    this.name = "ApiShapeError";
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

// Null numbers are valid (suppressed data), so callers list only containers, identifying strings and always-present counts.
export function requireShape(root: unknown, fields: ReadonlyArray<readonly [path: string, kind: ShapeKind]>): void {
  for (const [path, kind] of fields) {
    let v: unknown = root;
    for (const key of path.split(".")) v = isRecord(v) ? v[key] : undefined;
    const ok = kind === "string" ? typeof v === "string"
      : kind === "array" ? Array.isArray(v)
      : kind === "number" ? typeof v === "number"
      : isRecord(v);
    if (!ok) throw new ApiShapeError(`missing ${path}`);
  }
}

/** The whole body is a list (locations, districts, price rows). */
export function requireList(root: unknown, what: string): void {
  if (!Array.isArray(root)) throw new ApiShapeError(`expected a list of ${what}`);
}
