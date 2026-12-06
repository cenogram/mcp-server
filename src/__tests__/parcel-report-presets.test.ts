import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

// End to end through the registered tool with only the HTTP layer stubbed: the URL the preset puts on
// the wire and the price the footer shows come from the real client, not from a mocked API function.
const { mockFetch } = vi.hoisted(() => ({ mockFetch: vi.fn() }));
vi.mock("undici", async (importOriginal) => ({ ...(await importOriginal<typeof import("undici")>()), fetch: mockFetch }));

const RAW_ID = "142907_2.0014.342/5";
const KEY = "142907_2.0014.342-5";
const AS_OF = "2026-10-30T00:00:00.000Z";

const MPZP_PLAN = {
  title: "Local plan Example Hills", resolution_number: "XLII/812/2019", resolution_date: "2019-05-28",
  status: "in_force", status_basis: "register_entry", effective_from: "2019-07-01", pct_of_parcel: 100,
  links: { resolution: null, drawing: null }, source: "national register", checked_at: "2026-10-30",
};

function envelope(preset: string, sections: Record<string, unknown>, billing: { charged: number; refunded: number; rule: string }) {
  return {
    parcel: { id: null, parcel_id: RAW_ID, parcel_key: KEY, area_m2: 1200, centroid: { lat: 50.1, lng: 19.9 } },
    coverage: "covered", as_of: AS_OF, preset, sections, billing, note: "A single-section dossier.",
  };
}

function upstream(body: unknown, cost: number) {
  return {
    ok: true, status: 200,
    headers: new Headers({ "X-Credits-Balance": "44", "X-Credits-Cost": String(cost) }),
    json: () => Promise.resolve(body),
  };
}

let client: Client;

beforeAll(async () => {
  const { createMcpServer } = await import("../index.js");
  const server = createMcpServer("test-api-key");
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  client = new Client({ name: "report-presets-client", version: "1.0.0" });
  await client.connect(clientTransport);
});

beforeEach(() => {
  mockFetch.mockReset();
});

async function callReport(preset: string): Promise<string> {
  const result = await client.callTool({ name: "get_parcel_report", arguments: { parcelId: RAW_ID, preset } });
  const block = (result.content as Array<{ type: string; text?: string }>).find((c) => c.type === "text");
  expect(result.isError, block?.text).toBeFalsy();
  return block?.text ?? "";
}

describe("get_parcel_report single-section presets, through the real client", () => {
  it("asks /report?preset=mpzp and prints a 4-token positive", async () => {
    const mpzp = { coverage: "in_plan", as_of: AS_OF, plans: [MPZP_PLAN], designations: [], truncated: false, note: null, in_force_pct_of_parcel: 100, partial_coverage: false };
    mockFetch.mockResolvedValueOnce(upstream(envelope("mpzp", { mpzp }, { charged: 4, refunded: 0, rule: "full" }), 4));

    const text = await callReport("mpzp");

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockFetch.mock.calls[0]![0]).toMatch(new RegExp(`/api/v1/parcels/${KEY}/report\\?preset=mpzp$`));
    expect(text).toContain("Local plan report (mpzp preset):");
    expect(text).toContain("- Local plan (MPZP): in_plan");
    expect(text).toContain("API tokens: 44 left (cost 4)");
  });

  it("asks /report?preset=land_class and prints a 4-token positive", async () => {
    const land = { coverage: "covered", as_of: AS_OF, use_codes: ["R"], use_names: ["arable land"], soil_classes: ["IVa"], protected_class_present: false, in_city: false, legal_note: null };
    mockFetch.mockResolvedValueOnce(upstream(envelope("land_class", { land_class: land }, { charged: 4, refunded: 0, rule: "full" }), 4));

    const text = await callReport("land_class");

    expect(mockFetch.mock.calls[0]![0]).toMatch(new RegExp(`/api/v1/parcels/${KEY}/report\\?preset=land_class$`));
    expect(text).toContain("Land use & soil class report (land_class preset):");
    expect(text).toContain("Protected soil grade (I-III) present: no");
    expect(text).toContain("API tokens: 44 left (cost 4)");
  });

  it("prints the 1-token core floor for a checked negative", async () => {
    const noPlan = { coverage: "no_plan", as_of: AS_OF, plans: [], designations: [], truncated: false, note: null };
    mockFetch.mockResolvedValueOnce(upstream(envelope("mpzp", { mpzp: noPlan }, { charged: 1, refunded: 3, rule: "core_floor" }), 1));

    const text = await callReport("mpzp");

    expect(text).toContain("- Local plan (MPZP): no_plan");
    expect(text).toContain("Billing: 1 charged, 3 refunded — resolved, but the section had no data");
    expect(text).toContain("API tokens: 44 left (cost 1)");
  });

  it("keeps the hidden standalone tools on their own routes", async () => {
    mockFetch.mockResolvedValueOnce(upstream({
      parcel: { id: null, parcel_id: RAW_ID, parcel_key: KEY }, coverage: "no_plan", as_of: AS_OF, plans: [], designations: [], truncated: false, note: null,
    }, 4));

    await client.callTool({ name: "get_parcel_mpzp", arguments: { parcelId: RAW_ID } });

    expect(mockFetch.mock.calls[0]![0]).toMatch(new RegExp(`/api/v1/parcels/${KEY}/mpzp$`));
  });
});
