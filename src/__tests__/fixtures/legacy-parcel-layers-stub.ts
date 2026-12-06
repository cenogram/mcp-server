// Stub upstream for the parcel layer routes (/mpzp, /land-class, /report): one fixed parcel per outcome.
// Every request is recorded as "METHOD path?sorted-query" with the cost header the stub sent, so tests pin the exact route and price.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

export interface ParcelLayersCall { call: string; cost: number }
export interface ParcelLayersStub {
  url: string;
  calls: ParcelLayersCall[];
  close(): Promise<void>;
}

type Layer = "mpzp" | "land-class";
interface Outcome { coverage: string; cost: number }

// URL-safe key of each fixture parcel (the client turns the raw '/' into '-').
export const PARCEL_KEYS = {
  positive: "142907_2.0014.342-5",
  negative: "142907_2.0014.343-1",
  absent: "142907_2.0014.344-2",
  timeout: "142907_2.0014.345-3",
} as const;

// Cost as the real server charges the layer route: 4 for an answer (positive or checked negative), refunded otherwise.
const OUTCOMES: Record<Layer, Record<string, Outcome>> = {
  mpzp: {
    [PARCEL_KEYS.positive]: { coverage: "in_plan", cost: 4 },
    [PARCEL_KEYS.negative]: { coverage: "no_plan", cost: 4 },
    [PARCEL_KEYS.absent]: { coverage: "unknown", cost: 0 },
    [PARCEL_KEYS.timeout]: { coverage: "not_computed", cost: 0 },
  },
  "land-class": {
    [PARCEL_KEYS.positive]: { coverage: "covered", cost: 4 },
    [PARCEL_KEYS.negative]: { coverage: "covered_no_data", cost: 4 },
    [PARCEL_KEYS.absent]: { coverage: "not_covered", cost: 0 },
    [PARCEL_KEYS.timeout]: { coverage: "not_computed", cost: 0 },
  },
};

const REPORT_COST: Record<string, number> = { full: 45, zoning: 11 };

const PLAN = {
  title: "Local plan Example Hills, part B", resolution_number: "XLII/812/2019", resolution_date: "2019-05-28",
  status: "in_force", status_basis: "register_entry", effective_from: "2019-07-01", pct_of_parcel: 100,
  links: { resolution: null, drawing: null }, source: "national register", checked_at: "2026-10-30",
};
const DESIGNATION = { label: "MN - single-family housing", description: null, pct_of_parcel: 100, source: "plan text" };
const AS_OF = "2026-10-30T00:00:00.000Z";

function identity(key: string) {
  return { id: null, parcel_id: key.replace(/-(\d+)$/, "/$1"), parcel_key: key };
}

function mpzpBody(key: string, o: Outcome) {
  const base = { parcel: identity(key), coverage: o.coverage, as_of: AS_OF, plans: [] as unknown[], designations: [] as unknown[], truncated: false, note: null };
  if (o.coverage === "in_plan") return { ...base, plans: [PLAN], designations: [DESIGNATION], in_force_pct_of_parcel: 100, partial_coverage: false };
  if (o.coverage === "unknown") {
    return { ...base, see_also: [{ preset: "zoning", path: `/api/v1/parcels/${key}/report?preset=zoning`, reason: "mpzp_unknown" }] };
  }
  return base;
}

function landClassBody(key: string, o: Outcome) {
  const base = {
    parcel: identity(key), coverage: o.coverage, as_of: AS_OF, use_codes: [] as string[], use_names: [] as string[], soil_classes: [] as string[],
    protected_class_present: false, in_city: null as boolean | null, legal_note: null as string | null, legal_state_as_of: null as string | null, note: null,
  };
  if (o.coverage !== "covered") return base;
  return {
    ...base, use_codes: ["R"], use_names: ["arable land"], soil_classes: ["IVa"], in_city: false,
    legal_note: "Taking arable land of classes IV-VI out of agricultural use outside a city needs no permit when a plan allows it.", legal_state_as_of: "2026-01-01",
  };
}

// Report of the positive parcel: the same layers the standalone routes answer, so the preset split stays visible.
function reportBody(key: string, preset: string) {
  const mpzp = { coverage: "in_plan", as_of: AS_OF, plans: [PLAN], designations: [DESIGNATION], truncated: false, note: null, in_force_pct_of_parcel: 100, partial_coverage: false };
  const planning = { coverage: "covered", as_of: AS_OF, data: [{ zone_symbol: "MN" }] };
  const sections: Record<string, unknown> = preset === "zoning"
    ? {
      planning, mpzp,
      designation_context: {
        coverage: "no_data", as_of: AS_OF, reason: "no_transactions", dominant: null, confidence: null, distribution: [], n_transactions: 0, n_informative: 0,
        n_no_plan_recorded: 0, date_from: null, date_to: null, radius_m: 1000, window_years: 5, property_types: [], query_truncated: false, distribution_truncated: false,
      },
    }
    : {
      planning, mpzp,
      land_class: { coverage: "covered", as_of: AS_OF, use_codes: ["R"], use_names: ["arable land"], soil_classes: ["IVa"], legal_note: null },
    };
  return {
    parcel: { ...identity(key), district: "Example", area_m2: 1200, centroid: { lat: 50.1, lng: 19.9 } },
    coverage: "covered", as_of: AS_OF, preset, ...(preset === "zoning" ? { planning_sources_note: "Three planning sources; the local plan binds." } : {}), sections,
    billing: { charged: REPORT_COST[preset], refunded: 0, rule: "full" }, note: null,
  };
}

export async function startParcelLayersStub(): Promise<ParcelLayersStub> {
  const calls: ParcelLayersCall[] = [];
  const server: Server = createServer((req, res) => {
    const url = new URL(req.url ?? "", "http://stub");
    const query = [...url.searchParams.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, v]) => `${k}=${v}`).join("&");
    const route = /^\/api\/v1\/parcels\/([^/]+)\/(mpzp|land-class|report)$/.exec(url.pathname);
    const key = route ? decodeURIComponent(route[1]!) : "";
    const layer = route?.[2];
    let cost = 0;
    let payload: unknown = { error: "TEST_BUG_UNEXPECTED_ROUTE", route: `${req.method} ${url.pathname}` };
    let status = 500;
    if (req.method === "GET" && layer === "report") {
      const preset = url.searchParams.get("preset") ?? "full";
      cost = REPORT_COST[preset] ?? 0;
      payload = reportBody(key, preset);
      status = 200;
    } else if (req.method === "GET" && (layer === "mpzp" || layer === "land-class") && OUTCOMES[layer][key]) {
      const outcome = OUTCOMES[layer][key]!;
      cost = outcome.cost;
      payload = layer === "mpzp" ? mpzpBody(key, outcome) : landClassBody(key, outcome);
      status = 200;
    }
    calls.push({ call: `${req.method} ${url.pathname}${query ? `?${query}` : ""}`, cost });
    res.writeHead(status, { "Content-Type": "application/json", "X-Credits-Balance": "48", "X-Credits-Cost": String(cost) }).end(JSON.stringify(payload));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    calls,
    close: () => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }),
  };
}
