// The only tools that declare readOnlyHint false: a call may start a background computation.
export const NON_READ_ONLY_TOOLS: ReadonlySet<string> = new Set(["get_area_report"]);
