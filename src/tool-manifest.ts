// Builds tool-manifest.json by recording what registerTools declares, never by reading source text.
// Pitfall: registration reads three env vars, so each recording pins them (see PINNED_ENV).
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { MAX_TERYT_CODES, POINT_EXCLUDED_PARAMS, TERYT_RE, registerTools } from "./tools.js";
import { HIDDEN_TOOLS } from "./tool-aliases.js";

// A tool definition as captured from a server.tool(...) call.
export interface RecordedTool {
  name: string;
  description: string;
  schema: Record<string, unknown> | undefined;
  annotations: Record<string, unknown> | undefined;
}

// Stand-in for McpServer that records tool definitions without wiring handlers. server.tool has
// overloads, so we scan positionally: description string, input schema object, annotations object.
export class RecordingServer {
  readonly tools: RecordedTool[] = [];

  tool(...args: unknown[]): void {
    const name = String(args[0] ?? "");
    let i = 1;
    let description = "";
    if (typeof args[i] === "string") {
      description = args[i] as string;
      i++;
    }
    const schema =
      args[i] && typeof args[i] === "object" ? (args[i] as Record<string, unknown>) : undefined;
    if (schema) i++;
    const annotations =
      args[i] && typeof args[i] === "object" && typeof args[i] !== "function"
        ? (args[i] as Record<string, unknown>)
        : undefined;
    this.tools.push({ name, description, schema, annotations });
  }
}

export interface ToolManifestEntry {
  name: string;
  experimental: boolean;
  hidden: boolean;
  inputSchema: Record<string, unknown>;
}

export interface ToolManifest {
  generatedBy: string;
  tools: ToolManifestEntry[];
  constants: {
    pointExcludedParams: string[];
    terytPattern: string;
    maxTerytCodes: number;
  };
}

export const MANIFEST_REGEN_COMMAND = "npm run manifest:generate";

// Each of these changes what registerTools declares, so a manifest must not depend on the caller's shell.
// argv `--http` also switches the transport mode and is not pinned, so run the generator without arguments.
const PINNED_ENV = ["CENOGRAM_EXPERIMENTAL_TOOLS", "DEED_RECORD_MCP", "MCP_TRANSPORT"] as const;
type PinnedEnv = Partial<Record<(typeof PINNED_ENV)[number], string>>;

// Every pinned variable is set (or deleted) for the run and restored in finally.
async function withPinnedEnv<T>(env: PinnedEnv, run: () => Promise<T> | T): Promise<T> {
  const prev = Object.fromEntries(PINNED_ENV.map((k) => [k, process.env[k]]));
  for (const k of PINNED_ENV) {
    const value = env[k];
    if (value === undefined) delete process.env[k];
    else process.env[k] = value;
  }
  try {
    return await run();
  } finally {
    for (const k of PINNED_ENV) {
      if (prev[k] === undefined) delete process.env[k];
      else process.env[k] = prev[k];
    }
  }
}

function recordNames(env: PinnedEnv): Promise<string[]> {
  return withPinnedEnv(env, () => {
    const recorder = new RecordingServer();
    registerTools(recorder as unknown as McpServer);
    return recorder.tools.map((t) => t.name);
  });
}

// A bare server lists everything registered, hidden tools included.
function listAllSchemas(env: PinnedEnv): Promise<Map<string, Record<string, unknown>>> {
  return withPinnedEnv(env, async () => {
    const server = new McpServer({ name: "tool-manifest", version: "0.0.0" });
    registerTools(server);
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    const client = new Client({ name: "tool-manifest-client", version: "0.0.0" });
    await client.connect(clientTransport);
    try {
      const { tools } = await client.listTools();
      return new Map(tools.map((t) => [t.name, t.inputSchema as Record<string, unknown>]));
    } finally {
      await client.close();
    }
  });
}

export async function collectToolManifest(): Promise<ToolManifest> {
  const flagOn: PinnedEnv = { CENOGRAM_EXPERIMENTAL_TOOLS: "1" };
  const defaultNames = new Set(await recordNames({}));
  const allNames = await recordNames(flagOn);
  const schemas = await listAllSchemas(flagOn);

  if (allNames.length === 0) throw new Error("No tools captured - registerTools contract changed?");
  if (new Set(allNames).size !== allNames.length) throw new Error("registerTools declared a tool name twice");
  const listedMissing = allNames.filter((n) => !schemas.has(n));
  if (listedMissing.length > 0 || schemas.size !== allNames.length) {
    throw new Error(`Recorded tools and tools/list disagree (missing from tools/list: ${listedMissing.join(", ") || "none"})`);
  }

  const tools = [...allNames]
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .map((name): ToolManifestEntry => ({
      name,
      experimental: !defaultNames.has(name),
      hidden: HIDDEN_TOOLS.has(name),
      inputSchema: schemas.get(name)!,
    }));

  return {
    generatedBy: MANIFEST_REGEN_COMMAND,
    tools,
    constants: {
      pointExcludedParams: [...POINT_EXCLUDED_PARAMS],
      terytPattern: TERYT_RE.source,
      maxTerytCodes: MAX_TERYT_CODES,
    },
  };
}

// The one place that decides the file's bytes, shared by the generator script and the freshness test.
export function renderToolManifest(manifest: ToolManifest): string {
  return JSON.stringify(manifest, null, 2) + "\n";
}
