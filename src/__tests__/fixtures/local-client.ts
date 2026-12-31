import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

export async function connectLocalClient(apiUrl: string, apiKey: string) {
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(apiUrl)) throw new Error("A loopback API is required");
  const previous = process.env.CENOGRAM_API_URL;
  process.env.CENOGRAM_API_URL = apiUrl;
  try {
    // The API base URL is captured at import time; callers must use a fresh test worker.
    const { createMcpServer } = await import("../../index.js");
    const server = createMcpServer(apiKey);
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "local-parity-client", version: "1.0.0" });
    try {
      await server.connect(serverTransport);
      await client.connect(clientTransport);
    } catch (error) {
      await client.close();
      await server.close();
      throw error;
    }
    return {
      client,
      async close() {
        try { await client.close(); } finally { await server.close(); }
      },
    };
  } finally {
    if (previous === undefined) delete process.env.CENOGRAM_API_URL;
    else process.env.CENOGRAM_API_URL = previous;
  }
}
