// Stub upstream for the transaction-layer routes: answers by transaction id, records every requested path.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { TX_ID, TX_ID_EMPTY, TX_ID_UNKNOWN, TX_LAYER_CASES } from "./tx-layer-cases.js";

export interface TxLayerStub {
  url: string;
  paths: string[];
  close(): Promise<void>;
}

const ROUTE = /^\/api\/v1\/transactions\/([0-9a-f-]{36})\/([a-z]+)$/;

export async function startTxLayerStub(): Promise<TxLayerStub> {
  const paths: string[] = [];
  const server: Server = createServer((req, res) => {
    const path = (req.url ?? "").split("?")[0]!;
    paths.push(path);
    const match = ROUTE.exec(path);
    const layerCase = match ? TX_LAYER_CASES.find((c) => c.segment === match[2]) : undefined;
    if (!match || !layerCase) {
      res.writeHead(500, { "Content-Type": "application/json" }).end(JSON.stringify({ error: "TEST_BUG_UNEXPECTED_ROUTE", path }));
      return;
    }
    if (match[1] === TX_ID_UNKNOWN) {
      res.writeHead(404, { "Content-Type": "application/json" }).end(JSON.stringify({ error: "Transaction not found" }));
      return;
    }
    const body = match[1] === TX_ID ? layerCase.populated : match[1] === TX_ID_EMPTY ? layerCase.empty : undefined;
    if (body === undefined) {
      res.writeHead(500, { "Content-Type": "application/json" }).end(JSON.stringify({ error: "TEST_BUG_UNEXPECTED_ID", path }));
      return;
    }
    res.writeHead(200, { "Content-Type": "application/json", "X-Credits-Balance": "48", "X-Credits-Cost": "4" }).end(JSON.stringify(body));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    paths,
    close: () => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }),
  };
}
