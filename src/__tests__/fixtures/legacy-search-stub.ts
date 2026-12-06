// Stub upstream for the frozen tool replies: deterministic bodies and per-route credit headers.
// Every request is recorded as "METHOD path?sorted-query" so tests can pin the exact upstream call and its cost.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { ALL_TIME_SUMMARY, WINDOW_SUMMARY, buildRows, toSpatial } from "./compact-fixtures.js";
import { TOOL_REPLY_PATTERNS, TOOL_REPLY_ROUTES, type StubRoute } from "./tool-reply-bodies.js";

export interface LegacySearchCall { call: string; cost: number }
export interface LegacySearchStub {
  url: string;
  calls: LegacySearchCall[];
  close(): Promise<void>;
}

const TOTAL = 120;
const EMPTY_PRICE = 900_000_000; // minPrice at or above this makes every route answer "no rows"

// Cost per route as the real server charges it: list 2 + summary 1 = 3 (area), spatial 5, discovery 0.
const COST: Record<string, number> = {
  "GET /api/v1/transactions": 2,
  "GET /api/v1/transactions/summary": 1,
  "POST /api/v1/transactions/spatial": 5,
};

const CATALOG = [
  { location: "Warszawa", county_code: "1465", voivodeship: "Mazowieckie", type: "city" },
  { location: "Gdańsk", county_code: "2261", voivodeship: "Pomorskie", type: "city" },
  { location: "legionowski", county_code: "1408", voivodeship: "Mazowieckie", type: "county" },
];

function toolReplyRoute(route: string): { route: StubRoute; match: RegExpExecArray | null } | null {
  const exact = TOOL_REPLY_ROUTES[route];
  if (exact) return { route: exact, match: null };
  for (const { pattern, route: found } of TOOL_REPLY_PATTERNS) {
    const match = pattern.exec(route);
    if (match) return { route: found, match };
  }
  return null;
}

function catalog(sampleKey: string, search: string | null) {
  const data = CATALOG
    .filter((c) => !search || c.location.toLowerCase().includes(search.toLowerCase()))
    .map((c, i) => ({ ...c, [sampleKey]: 7040 - i * 1000, confidence: i === 2 ? "low" : "high" }));
  return { data, meta: { total: data.length, snapshot_date: "2026-06-02" } };
}

function parcels(q: string, limit: number) {
  const all = [
    { parcel_id: "146518_8.0108.27", district: "Warszawa", area_m2: 812, lat: 52.2297, lng: 21.0122 },
    { parcel_id: "146518_8.0108.28", district: "Warszawa", area_m2: 640, lat: 52.2301, lng: 21.0131 },
    { parcel_id: "146518_8.0109.1", district: null, area_m2: null, lat: 52.2311, lng: 21.0144 },
  ];
  return { results: q.startsWith("146518") ? all.slice(0, limit) : [] };
}

export async function startLegacySearchStub(): Promise<LegacySearchStub> {
  const calls: LegacySearchCall[] = [];
  const server: Server = createServer((req, res) => {
    const url = new URL(req.url ?? "", "http://stub");
    const route = `${req.method} ${url.pathname}`;
    const query = [...url.searchParams.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, v]) => `${k}=${v}`).join("&");
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
      // A tool-reply route answers by sentinel and may refund, so its cost is known only after it responds.
      const matched = COST[route] === undefined ? toolReplyRoute(route) : null;
      const reply = matched?.route.respond(url.searchParams, body, matched.match);
      const cost = reply?.cost ?? matched?.route.cost ?? COST[route] ?? 0;
      // A POST body is part of the contract too: record it next to the route (key order of the client is stable).
      calls.push({ call: `${route}${query ? `?${query}` : ""}${raw ? ` ${raw}` : ""}`, cost });
      const empty = Number(url.searchParams.get("minPrice") ?? body.minPrice ?? 0) >= EMPTY_PRICE;
      const send = (payload: unknown) => {
        res.writeHead(200, { "Content-Type": "application/json", "X-Credits-Balance": "48", "X-Credits-Cost": String(cost) }).end(JSON.stringify(payload));
      };

      if (route === "GET /api/v1/transactions") {
        const limit = Number(url.searchParams.get("limit") ?? 10);
        const page = Number(url.searchParams.get("page") ?? 1);
        const total = empty ? 0 : TOTAL;
        const start = (page - 1) * limit;
        const count = empty ? 0 : Math.max(0, Math.min(limit, TOTAL - start));
        return send({ data: buildRows("provenance", count, start), pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
      }
      if (route === "GET /api/v1/transactions/summary") {
        if (empty) return send({ median_price_m2: null, avg_area: null, min_date: null, max_date: null, total: 0 });
        if (url.searchParams.get("groupBy") === "year") {
          return send({
            ...ALL_TIME_SUMMARY,
            by_year_period: { from: "2022-01-01", to: "2024-12-31" },
            by_year: [2022, 2023, 2024].map((year, i) => ({
              year, from: `${year}-01-01`, to: `${year}-12-31`, partial_year: false,
              total: 1500 + i * 100, n_market: 1400 + i * 100, median_price_m2: 12000 + i * 900, low_sample: false,
            })),
          });
        }
        return send(WINDOW_SUMMARY);
      }
      if (route === "POST /api/v1/transactions/spatial") {
        // Like the capped API: a page of at most 100 rows, a larger limit is refused, `pagination` always present.
        const limit = Number(body.limit ?? 100);
        if (limit > 100) {
          return res.writeHead(400, { "Content-Type": "application/json" }).end(JSON.stringify({ error: "limit_too_large", message: "limit must be at most 100." }));
        }
        const page = Number(body.page ?? 1);
        const start = (page - 1) * limit;
        const total = empty ? 0 : 300;
        const count = Math.max(0, Math.min(limit, total - start));
        return send(toSpatial(buildRows("provenance", count, start), total, count >= limit, { page, limit, total, pages: Math.ceil(total / limit) }));
      }
      if (route === "GET /api/v1/parcels/search") return send(parcels(url.searchParams.get("q") ?? "", Number(url.searchParams.get("limit") ?? 10)));
      const catalogRoute = /^GET \/api\/v1\/(rental-yield|price-spread|flood-risk)\/locations$/.exec(route);
      if (catalogRoute) {
        const sampleKey = { "rental-yield": "rent_sample_n", "price-spread": "asking_sample_n", "flood-risk": "assessed_sample_n" }[catalogRoute[1]!]!;
        return send(catalog(sampleKey, url.searchParams.get("search")));
      }
      if (reply) {
        const headers = { "Content-Type": "application/json", "X-Credits-Balance": "48", "X-Credits-Cost": String(cost), ...reply.headers };
        return res.writeHead(reply.status ?? 200, headers).end(JSON.stringify(reply.body));
      }
      res.writeHead(500, { "Content-Type": "application/json" }).end(JSON.stringify({ error: "TEST_BUG_UNEXPECTED_ROUTE", route }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    calls,
    close: () => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }),
  };
}
