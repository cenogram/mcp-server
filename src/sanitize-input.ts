// Whole text on one line. Format characters (zero-width, bidi overrides) are dropped, not spaced:
// they hide or reorder text and never carry meaning, so a caller value cannot add lines or disguise a name.
export function oneLine(text: string): string {
  return text.replace(/\p{Cf}/gu, "").replace(/[\s\p{Cc}]+/gu, " ").trim();
}

// Collapses whitespace and control chars first so a caller value cannot add lines to any reply.
export function sanitizeInput(s: string, maxLen = 50): string {
  return oneLine(s).replace(/[<>]/g, "").slice(0, maxLen);
}

// Room for a long place name; a cap only so an echoed value cannot flood the reply.
export const ECHO_MAX_CHARS = 200;
