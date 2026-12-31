import { describe, it, expect, vi, afterEach } from "vitest";
import { deedRecordLayerEnabled } from "../free-tools.js";

describe("deedRecordLayerEnabled", () => {
  const prev = process.env.DEED_RECORD_MCP;
  afterEach(() => {
    if (prev === undefined) delete process.env.DEED_RECORD_MCP;
    else process.env.DEED_RECORD_MCP = prev;
    vi.restoreAllMocks();
  });

  it("is on when the variable is not set", () => {
    delete process.env.DEED_RECORD_MCP;
    expect(deedRecordLayerEnabled()).toBe(true);
  });

  it.each([["on", true], ["accounts", true], ["off", false]])("%s -> %s, without a warning", (value, expected) => {
    const warn = vi.spyOn(console, "error").mockImplementation(() => {});
    process.env.DEED_RECORD_MCP = value;
    expect(deedRecordLayerEnabled()).toBe(expected);
    expect(warn).not.toHaveBeenCalled();
  });

  it.each(["onn", "true", "1", ""])("an unknown value %j is off and warns on stderr", (value) => {
    const warn = vi.spyOn(console, "error").mockImplementation(() => {});
    process.env.DEED_RECORD_MCP = value;
    expect(deedRecordLayerEnabled()).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]![0])).toContain("DEED_RECORD_MCP");
  });
});
