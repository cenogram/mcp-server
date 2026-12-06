#!/usr/bin/env node
// Decides which release stages are still open for a version and refuses on any mismatch.
// Decision functions are pure and exported; the CLI at the bottom only gathers facts.

import { execFileSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

const VERSION_RE = /^\d+\.\d+\.\d+$/;
const SHA_RE = /^[0-9a-f]{40}$/;
const TRAILER_RE = /(?:^|\s)Release-Payload:[ \t]*([0-9a-f]{40}|[0-9a-f]{64})\b/gm;
const REGISTRY_URL = "https://registry.modelcontextprotocol.io/v0/servers";
const NPM_URL = "https://registry.npmjs.org";

export class Refusal extends Error {
  constructor(code, message) {
    super(`${code}: ${message}`);
    this.code = code;
  }
}

export const isVersion = (v) => typeof v === "string" && VERSION_RE.test(v);

export function compareSemver(a, b) {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] < pb[i] ? -1 : 1;
  return 0;
}

// The one hash a release is pinned to: the tree of the commit, so it does not depend on history.
export function payloadHash(sha, git = gitRunner()) {
  return git(["rev-parse", `${sha}^{tree}`]).trim();
}

// null when absent; two different values in one message cannot be trusted.
export function parseTrailer(message) {
  const values = new Set([...message.matchAll(TRAILER_RE)].map((m) => m[1]));
  if (values.size > 1) throw new Refusal("trailer_conflict", "commit message carries two different Release-Payload values");
  return values.values().next().value ?? null;
}

export const hasProvenance = (manifest) => Boolean(manifest?.dist?.attestations?.provenance);

export function changelogSection(text, version) {
  const lines = text.split("\n");
  const start = lines.findIndex((l) => l === `## ${version}` || l.startsWith(`## ${version} `));
  if (start < 0) return null;
  let end = lines.findIndex((l, i) => i > start && l.startsWith("## "));
  if (end < 0) end = lines.length;
  return lines.slice(start + 1, end).join("\n").trim() || null;
}

// Versions the registry lists for this server name; tolerates entries with or without a wrapper.
export function parseRegistryVersions(body, name) {
  const entries = Array.isArray(body?.servers) ? body.servers : [];
  return entries
    .map((e) => e?.server ?? e)
    .filter((s) => s?.name === name && isVersion(s?.version))
    .map((s) => s.version);
}

// Which commit to publish. A push publishes only commits that carry the payload trailer.
export function resolveTarget({ event, requestedVersion, head, commits }) {
  if (event === "push") {
    if (!head?.trailer) return { action: "skip", reason: "not a release commit" };
    if (!isVersion(head.pkgVersion)) throw new Refusal("bad_version", `package.json version "${head.pkgVersion}" is not X.Y.Z`);
    return { action: "publish", version: head.pkgVersion, sha: head.sha };
  }
  if (event === "workflow_dispatch") {
    if (!isVersion(requestedVersion)) throw new Refusal("bad_version", "version input must be X.Y.Z");
    const found = commits.filter((c) => c.pkgVersion === requestedVersion);
    if (found.length === 0) throw new Refusal("no_release_commit", `no release commit on main carries version ${requestedVersion}`);
    if (found.length > 1) throw new Refusal("version_reused", `${found.length} release commits carry version ${requestedVersion}`);
    return { action: "publish", version: requestedVersion, sha: found[0].sha };
  }
  throw new Refusal("bad_event", `unsupported event "${event}"`);
}

// facts -> open stages, or a Refusal. Every check runs before any stage is reported open.
export function planRelease(f) {
  if (!isVersion(f.version)) throw new Refusal("bad_version", "version must be X.Y.Z");
  if (f.pkgVersion !== f.version) {
    throw new Refusal("version_mismatch", `requested ${f.version} but package.json says ${f.pkgVersion}`);
  }
  if (f.serverVersions.length < 2 || f.serverVersions.some((v) => v !== f.version)) {
    throw new Refusal("version_mismatch", `server.json versions (${f.serverVersions.join(", ")}) differ from ${f.version}`);
  }
  if (!f.trailerPayload) throw new Refusal("no_trailer", `commit ${f.sha} has no Release-Payload trailer`);
  if (f.payloadHash !== f.trailerPayload) {
    throw new Refusal("payload_mismatch", `tree ${f.payloadHash} differs from trailer ${f.trailerPayload}`);
  }
  const others = f.sameVersionCommits.filter((c) => c.sha !== f.sha);
  if (others.length > 0) {
    throw new Refusal("version_reused", `version ${f.version} is also carried by ${others.map((c) => c.sha).join(", ")}`);
  }
  if (f.tagSha && f.tagSha !== f.sha) {
    throw new Refusal("tag_elsewhere", `tag v${f.version} points at ${f.tagSha}, not ${f.sha}`);
  }
  const stages = {
    tag: !f.tagSha,
    release: !f.releaseExists,
    npm: !f.npmPublished,
    verify: true,
    registry: !f.registryVersions.some((v) => compareSemver(v, f.version) >= 0),
  };
  if (stages.release && !f.changelogSection) {
    throw new Refusal("no_changelog", `CHANGELOG.md has no non-empty "## ${f.version}" section`);
  }
  return { stages, idle: !(stages.tag || stages.release || stages.npm || stages.registry) };
}

export function gitRunner(cwd) {
  return (args) =>
    execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });
}

export function commitInfo(git, sha) {
  const message = git(["show", "-s", "--format=%B", sha]);
  const readJson = (file) => {
    try {
      return JSON.parse(git(["show", `${sha}:${file}`]));
    } catch {
      return {}; // unreadable file: versions stay undefined and fail the version checks
    }
  };
  const pkg = readJson("package.json");
  const server = readJson("server.json");
  return {
    sha,
    trailer: parseTrailer(message),
    treeHash: payloadHash(sha, git),
    pkgVersion: pkg.version,
    pkgName: pkg.name,
    mcpName: pkg.mcpName,
    serverVersions: [server.version, ...(server.packages ?? []).map((p) => p?.version)],
  };
}

export function releaseCommits(git, ref = "origin/main") {
  const shas = git(["log", ref, "--format=%H", "--grep=Release-Payload: "]).split("\n").filter(Boolean);
  return shas.map((sha) => commitInfo(git, sha)).filter((c) => c.trailer);
}

function tagCommit(git, version) {
  try {
    return git(["rev-parse", "-q", "--verify", `refs/tags/v${version}^{commit}`]).trim() || null;
  } catch {
    return null;
  }
}

function readChangelog(git, sha, version) {
  try {
    return changelogSection(git(["show", `${sha}:CHANGELOG.md`]), version);
  } catch {
    return null; // a missing file reads as a missing section
  }
}

export async function collectFacts({ version, sha }, deps) {
  const { git } = deps;
  const info = commitInfo(git, sha);
  const registryBody = await deps.fetchJson(`${REGISTRY_URL}?search=${encodeURIComponent(info.mcpName ?? "")}&limit=100`);
  return {
    version,
    sha,
    pkgVersion: info.pkgVersion,
    serverVersions: info.serverVersions,
    trailerPayload: info.trailer,
    payloadHash: info.treeHash,
    sameVersionCommits: releaseCommits(git).filter((c) => c.pkgVersion === version),
    tagSha: tagCommit(git, version),
    releaseExists: await deps.releaseExists(`v${version}`),
    npmPublished: (await deps.npmManifest(info.pkgName, version)) !== null,
    registryVersions: parseRegistryVersions(registryBody, info.mcpName),
    changelogSection: readChangelog(git, sha, version),
  };
}

function realDeps() {
  const getJson = async (url, { missingOk = false } = {}) => {
    const res = await fetch(url, { headers: { accept: "application/json" } });
    if (missingOk && res.status === 404) return null;
    if (!res.ok) throw new Error(`GET ${url} -> ${res.status}`);
    return res.json();
  };
  return {
    git: gitRunner(),
    // Only "not found" counts as absent; any other failure must not read as "nothing done yet".
    releaseExists: (tag) => {
      try {
        execFileSync("gh", ["release", "view", tag, "--json", "tagName"], { stdio: ["ignore", "pipe", "pipe"] });
        return true;
      } catch (err) {
        const out = `${err.stdout ?? ""}${err.stderr ?? ""}`;
        if (/not found/i.test(out)) return false;
        throw new Error(`gh release view failed: ${out.trim()}`);
      }
    },
    npmManifest: (name, version) => getJson(`${NPM_URL}/${name.replace("/", "%2F")}/${version}`, { missingOk: true }),
    fetchJson: getJson,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  };
}

const outputs = (obj) => Object.entries(obj).map(([k, v]) => `${k}=${v}`).join("\n") + "\n";

export async function main(argv, env, deps = realDeps()) {
  const [cmd] = argv;
  if (!["resolve", "plan", "notes", "verify"].includes(cmd)) throw new Refusal("usage", "expected one of: resolve, plan, notes, verify");
  if (cmd === "resolve") {
    const event = env.EVENT;
    const head = event === "push" ? commitInfo(deps.git, env.PUSH_SHA) : null;
    const commits = event === "workflow_dispatch" ? releaseCommits(deps.git) : [];
    const target = resolveTarget({ event, requestedVersion: env.INPUT_VERSION, head, commits });
    return outputs(target.action === "skip" ? { action: "skip" } : target);
  }
  const { VERSION: version, SHA: sha } = env;
  if (!isVersion(version) || !SHA_RE.test(sha ?? "")) throw new Refusal("bad_input", "VERSION and SHA are required");
  if (cmd === "plan") return outputs(planRelease(await collectFacts({ version, sha }, deps)).stages);
  if (cmd === "notes") {
    const notes = readChangelog(deps.git, sha, version);
    if (!notes) throw new Refusal("no_changelog", `CHANGELOG.md has no non-empty "## ${version}" section`);
    return `${notes}\n`;
  }
  // verify: provenance can lag the publish by a short while.
  const { pkgName } = commitInfo(deps.git, sha);
  const attempts = Number(env.VERIFY_ATTEMPTS ?? 8);
  for (let i = 1; i <= attempts; i++) {
    if (hasProvenance(await deps.npmManifest(pkgName, version))) return `${pkgName}@${version} has provenance\n`;
    if (i < attempts) await deps.sleep(15000);
  }
  throw new Refusal("no_provenance", `${pkgName}@${version} shows no provenance attestation after ${attempts} checks`);
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2), process.env).then(
    (text) => process.stdout.write(text),
    (err) => {
      process.stderr.write(`release-state: ${err.message}\n`);
      process.exit(1);
    },
  );
}
