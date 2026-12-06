// Aliases and a hidden name for transport-level tests; they use real tools so no production entry is needed.
import { HIDDEN_TOOLS, TOOL_ALIASES } from "../../tool-aliases.js";

/** Forces a valid `parent`, whatever the caller sent. */
export const ALIAS_FORCING_PARENT = "legacy_locations";
export const FORCED_PARENT = "14";
/** Forces an invalid `parent`, so the target's own validation fails without any upstream call. */
export const ALIAS_FORCING_INVALID = "legacy_locations_invalid";

/** A real tool with a no-upstream answer for empty arguments (its own pre-flight error), hidden by the fixture. */
export const HIDDEN_TEST_TOOL = "get_demographics";
export const HIDDEN_TEST_TOOL_REPLY = "Provide a location (city/county name) or teryt";

export function registerTestAliases(): void {
  HIDDEN_TOOLS.add(HIDDEN_TEST_TOOL);
  TOOL_ALIASES.set(ALIAS_FORCING_PARENT, {
    name: "list_locations",
    mapArgs: (args) => ({ ...args, parent: FORCED_PARENT }),
  });
  TOOL_ALIASES.set(ALIAS_FORCING_INVALID, {
    name: "list_locations",
    mapArgs: (args) => ({ ...args, parent: 42 }),
  });
}

export function unregisterTestAliases(): void {
  HIDDEN_TOOLS.delete(HIDDEN_TEST_TOOL);
  TOOL_ALIASES.delete(ALIAS_FORCING_PARENT);
  TOOL_ALIASES.delete(ALIAS_FORCING_INVALID);
}
