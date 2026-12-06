// Writes tool-manifest.json (package root, outside src/ and the npm package) from the live tool
// registration, so tooling that cannot import this package reads one generated file instead of parsing sources.
//
// Run: npm run manifest:generate

import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { collectToolManifest, renderToolManifest } from "../src/tool-manifest.js";

const manifest = await collectToolManifest();
const outPath = join(dirname(dirname(fileURLToPath(import.meta.url))), "tool-manifest.json");
writeFileSync(outPath, renderToolManifest(manifest));
// eslint-disable-next-line no-console
console.log(`Wrote ${outPath} (${manifest.tools.length} tools)`);
