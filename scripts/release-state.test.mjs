import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  Refusal,
  changelogSection,
  collectFacts,
  commitInfo,
  gitRunner,
  hasProvenance,
  main,
  parseRegistryVersions,
  parseTrailer,
  payloadHash,
  planRelease,
  releaseCommits,
  resolveTarget,
} from "./release-state.mjs";

const SHA = "a".repeat(40);
const OTHER_SHA = "b".repeat(40);
const TREE = "c".repeat(40);
const OTHER_TREE = "d".repeat(40);

const facts = (over = {}) => ({
  version: "0.33.0",
  sha: SHA,
  pkgVersion: "0.33.0",
  serverVersions: ["0.33.0", "0.33.0"],
  trailerPayload: TREE,
  payloadHash: TREE,
  sameVersionCommits: [{ sha: SHA, payload: TREE }],
  tagSha: null,
  releaseExists: false,
  npmPublished: false,
  registryVersions: ["0.6.0"],
  changelogSection: "- A change.",
  ...over,
});

const refusal = (fn, code) => {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(Refusal);
    expect(err.code).toBe(code);
    return;
  }
  throw new Error(`expected refusal ${code}`);
};

describe("planRelease", () => {
  it("opens every stage for a fresh version", () => {
    const { stages, idle } = planRelease(facts());
    expect(stages).toEqual({ tag: true, release: true, npm: true, verify: true, registry: true });
    expect(idle).toBe(false);
  });

  it("opens only npm and registry when the tag and release already exist", () => {
    const { stages } = planRelease(facts({ tagSha: SHA, releaseExists: true }));
    expect(stages).toMatchObject({ tag: false, release: false, npm: true, registry: true });
  });

  it("opens only the registry when npm is already published", () => {
    const { stages, idle } = planRelease(facts({ tagSha: SHA, releaseExists: true, npmPublished: true }));
    expect(stages).toMatchObject({ tag: false, release: false, npm: false, registry: true });
    expect(idle).toBe(false);
  });

  it("is idle when every stage is done", () => {
    const { stages, idle } = planRelease(
      facts({ tagSha: SHA, releaseExists: true, npmPublished: true, registryVersions: ["0.6.0", "0.33.0"] }),
    );
    expect(stages).toEqual({ tag: false, release: false, npm: false, verify: true, registry: false });
    expect(idle).toBe(true);
  });

  it("skips the registry when it already lists a newer version", () => {
    const { stages } = planRelease(facts({ registryVersions: ["0.40.0"] }));
    expect(stages.registry).toBe(false);
  });

  it("refuses a tag that points at another commit", () => {
    refusal(() => planRelease(facts({ tagSha: OTHER_SHA })), "tag_elsewhere");
  });

  it("refuses a version that differs from package.json", () => {
    refusal(() => planRelease(facts({ pkgVersion: "0.32.0" })), "version_mismatch");
  });

  it("refuses a version that differs from server.json", () => {
    refusal(() => planRelease(facts({ serverVersions: ["0.33.0", "0.32.0"] })), "version_mismatch");
    refusal(() => planRelease(facts({ serverVersions: [undefined, undefined] })), "version_mismatch");
  });

  it("refuses a payload hash that differs from the trailer", () => {
    refusal(() => planRelease(facts({ payloadHash: OTHER_TREE })), "payload_mismatch");
  });

  it("refuses a commit without the trailer", () => {
    refusal(() => planRelease(facts({ trailerPayload: null })), "no_trailer");
  });

  it("refuses the same version carried by another commit with other content", () => {
    const other = { sha: OTHER_SHA, payload: OTHER_TREE };
    refusal(() => planRelease(facts({ sameVersionCommits: [{ sha: SHA, payload: TREE }, other] })), "version_reused");
  });

  it("refuses a version that is not X.Y.Z", () => {
    refusal(() => planRelease(facts({ version: "0.33.0; id", pkgVersion: "0.33.0; id" })), "bad_version");
  });

  it("refuses a missing changelog section only when the release is still to be created", () => {
    refusal(() => planRelease(facts({ changelogSection: null })), "no_changelog");
    expect(() => planRelease(facts({ changelogSection: null, releaseExists: true, tagSha: SHA }))).not.toThrow();
  });
});

describe("resolveTarget", () => {
  const head = { sha: SHA, trailer: TREE, pkgVersion: "0.33.0" };

  it("publishes a pushed commit that carries the trailer", () => {
    expect(resolveTarget({ event: "push", head, commits: [] })).toEqual({ action: "publish", version: "0.33.0", sha: SHA });
  });

  it("skips a pushed commit without the trailer", () => {
    expect(resolveTarget({ event: "push", head: { ...head, trailer: null }, commits: [] }).action).toBe("skip");
  });

  it("finds the release commit for a dispatched version", () => {
    const commits = [head, { sha: OTHER_SHA, trailer: OTHER_TREE, pkgVersion: "0.32.0" }];
    expect(resolveTarget({ event: "workflow_dispatch", requestedVersion: "0.32.0", head: null, commits })).toEqual({
      action: "publish",
      version: "0.32.0",
      sha: OTHER_SHA,
    });
  });

  it("refuses a dispatched version no release commit carries", () => {
    refusal(() => resolveTarget({ event: "workflow_dispatch", requestedVersion: "0.34.0", commits: [head] }), "no_release_commit");
  });

  it("refuses a dispatched version carried by two release commits", () => {
    const commits = [head, { sha: OTHER_SHA, trailer: OTHER_TREE, pkgVersion: "0.33.0" }];
    refusal(() => resolveTarget({ event: "workflow_dispatch", requestedVersion: "0.33.0", commits }), "version_reused");
  });

  it("refuses a dispatched version that is not X.Y.Z", () => {
    refusal(() => resolveTarget({ event: "workflow_dispatch", requestedVersion: "latest", commits: [head] }), "bad_version");
  });
});

describe("parsers", () => {
  it("reads the trailer from a message body and from a subject line", () => {
    expect(parseTrailer(`Release 0.33.0\n\nBody.\n\nRelease-Payload: ${TREE}\n`)).toBe(TREE);
    expect(parseTrailer(`Release 0.33.0 Release-Payload: ${TREE}\n\nBody.`)).toBe(TREE);
  });

  it("returns null without a trailer and refuses two different ones", () => {
    expect(parseTrailer("Release 0.33.0\n\nNo trailer here.")).toBeNull();
    expect(parseTrailer("Release-Payload: not-a-hash")).toBeNull();
    refusal(() => parseTrailer(`Release-Payload: ${TREE}\nRelease-Payload: ${OTHER_TREE}`), "trailer_conflict");
  });

  it("accepts the same trailer twice", () => {
    expect(parseTrailer(`Release-Payload: ${TREE}\n\nRelease-Payload: ${TREE}`)).toBe(TREE);
  });

  it("cuts the changelog section for one version", () => {
    const text = "# Changelog\n\n## Unreleased\n\n- next\n\n## 0.33.0\n\n- one\n- two\n\n## 0.32.0\n\n- old\n";
    expect(changelogSection(text, "0.33.0")).toBe("- one\n- two");
    expect(changelogSection(text, "0.32.0")).toBe("- old");
    expect(changelogSection(text, "0.31.0")).toBeNull();
    expect(changelogSection("## 0.33.0\n\n## 0.32.0\n- x", "0.33.0")).toBeNull();
  });

  it("lists registry versions for the server name only", () => {
    const body = {
      servers: [
        { server: { name: "pl.cenogram/mcp-server", version: "0.5.0" }, _meta: {} },
        { server: { name: "pl.cenogram/mcp-server", version: "0.6.0" } },
        { server: { name: "other/server", version: "9.9.9" } },
        { name: "pl.cenogram/mcp-server", version: "0.7.0" },
        { server: { name: "pl.cenogram/mcp-server", version: "0.8.0-beta" } },
      ],
    };
    expect(parseRegistryVersions(body, "pl.cenogram/mcp-server")).toEqual(["0.5.0", "0.6.0", "0.7.0"]);
    expect(parseRegistryVersions({}, "pl.cenogram/mcp-server")).toEqual([]);
  });

  it("recognises a provenance attestation in a version manifest", () => {
    expect(hasProvenance({ dist: { attestations: { provenance: { predicateType: "x" } } } })).toBe(true);
    expect(hasProvenance({ dist: { attestations: { url: "u" } } })).toBe(false);
    expect(hasProvenance(null)).toBe(false);
  });
});

// A fake git that answers the exact calls the module makes, from an in-memory world.
function fakeGit(world) {
  return (args) => {
    const [cmd, ...rest] = args;
    if (cmd === "log") return world.main.join("\n") + "\n";
    if (cmd === "rev-parse" && rest[0] === "-q") {
      const tag = rest[2].replace("refs/tags/", "").replace("^{commit}", "");
      if (!(tag in world.tags)) throw new Error("not found");
      return `${world.tags[tag]}\n`;
    }
    if (cmd === "rev-parse") return `${world.commits[rest[0].replace("^{tree}", "")].tree}\n`;
    if (cmd === "show" && rest[0] === "-s") return world.commits[rest[2]].message;
    if (cmd === "show") {
      const [sha, file] = rest[0].split(":");
      const content = world.commits[sha].files[file];
      if (content === undefined) throw new Error("missing file");
      return content;
    }
    throw new Error(`unexpected git call: ${args.join(" ")}`);
  };
}

const releaseFiles = (version) => ({
  "package.json": JSON.stringify({ name: "@cenogram/mcp-server", version, mcpName: "pl.cenogram/mcp-server" }),
  "server.json": JSON.stringify({ version, packages: [{ version }] }),
  "CHANGELOG.md": `## Unreleased\n\n## ${version}\n\n- A change.\n`,
});

const world = (over = {}) => ({
  main: [SHA],
  tags: {},
  commits: {
    [SHA]: { tree: TREE, message: `Release 0.33.0\n\nRelease-Payload: ${TREE}\n`, files: releaseFiles("0.33.0") },
  },
  ...over,
});

const fakeDeps = (w, over = {}) => ({
  git: fakeGit(w),
  releaseExists: async () => false,
  npmManifest: async () => null,
  fetchJson: async () => ({ servers: [{ server: { name: "pl.cenogram/mcp-server", version: "0.6.0" } }] }),
  sleep: async () => {},
  ...over,
});

describe("collectFacts and main", () => {
  const env = { VERSION: "0.33.0", SHA };

  it("gathers facts from git, npm, the release list and the registry", async () => {
    const f = await collectFacts({ version: "0.33.0", sha: SHA }, fakeDeps(world()));
    expect(f).toMatchObject({
      pkgVersion: "0.33.0",
      serverVersions: ["0.33.0", "0.33.0"],
      trailerPayload: TREE,
      payloadHash: TREE,
      tagSha: null,
      releaseExists: false,
      npmPublished: false,
      registryVersions: ["0.6.0"],
      changelogSection: "- A change.",
    });
    expect(f.sameVersionCommits.map((c) => c.sha)).toEqual([SHA]);
  });

  it("prints the open stages as workflow outputs", async () => {
    const out = await main(["plan"], env, fakeDeps(world()));
    expect(out).toBe("tag=true\nrelease=true\nnpm=true\nverify=true\nregistry=true\n");
  });

  it("resumes at the npm stage when the tag and release exist but npm does not", async () => {
    const deps = fakeDeps(world({ tags: { "v0.33.0": SHA } }), { releaseExists: async () => true });
    expect(await main(["plan"], env, deps)).toBe("tag=false\nrelease=false\nnpm=true\nverify=true\nregistry=true\n");
  });

  it("refuses when the tag points at another commit", async () => {
    const deps = fakeDeps(world({ tags: { "v0.33.0": OTHER_SHA } }));
    await expect(main(["plan"], env, deps)).rejects.toMatchObject({ code: "tag_elsewhere" });
  });

  it("refuses when the tree differs from the trailer", async () => {
    const w = world();
    w.commits[SHA].tree = OTHER_TREE;
    await expect(main(["plan"], env, fakeDeps(w))).rejects.toMatchObject({ code: "payload_mismatch" });
  });

  it("refuses when package.json carries another version than requested", async () => {
    const w = world();
    w.commits[SHA].files = releaseFiles("0.32.0");
    await expect(main(["plan"], env, fakeDeps(w))).rejects.toMatchObject({ code: "version_mismatch" });
  });

  it("refuses when another release commit carries the same version", async () => {
    const w = world({ main: [SHA, OTHER_SHA] });
    w.commits[OTHER_SHA] = { tree: OTHER_TREE, message: `Release-Payload: ${OTHER_TREE}`, files: releaseFiles("0.33.0") };
    await expect(main(["plan"], env, fakeDeps(w))).rejects.toMatchObject({ code: "version_reused" });
  });

  it("does not take an API failure for a missing stage", async () => {
    const deps = fakeDeps(world(), { npmManifest: async () => Promise.reject(new Error("GET failed -> 503")) });
    await expect(main(["plan"], env, deps)).rejects.toThrow("503");
  });

  it("prints the changelog section as release notes", async () => {
    expect(await main(["notes"], env, fakeDeps(world()))).toBe("- A change.\n");
  });

  it("resolves a push of a release commit and skips a push of any other commit", async () => {
    const w = world();
    w.commits[OTHER_SHA] = { tree: OTHER_TREE, message: "Fix typo", files: releaseFiles("0.33.0") };
    const push = (sha) => ({ EVENT: "push", PUSH_SHA: sha });
    expect(await main(["resolve"], push(SHA), fakeDeps(w))).toBe(`action=publish\nversion=0.33.0\nsha=${SHA}\n`);
    expect(await main(["resolve"], push(OTHER_SHA), fakeDeps(w))).toBe("action=skip\n");
  });

  it("resolves a dispatched version to its release commit", async () => {
    const env2 = { EVENT: "workflow_dispatch", INPUT_VERSION: "0.33.0" };
    expect(await main(["resolve"], env2, fakeDeps(world()))).toBe(`action=publish\nversion=0.33.0\nsha=${SHA}\n`);
  });

  it("verifies provenance after a delay and refuses when it never shows", async () => {
    const manifests = [{ dist: {} }, { dist: {} }, { dist: { attestations: { provenance: {} } } }];
    const sleeps = [];
    const deps = fakeDeps(world(), { npmManifest: async () => manifests.shift(), sleep: async (ms) => sleeps.push(ms) });
    expect(await main(["verify"], env, deps)).toContain("has provenance");
    expect(sleeps).toHaveLength(2);

    const never = fakeDeps(world(), { npmManifest: async () => ({ dist: {} }) });
    await expect(main(["verify"], { ...env, VERIFY_ATTEMPTS: "2" }, never)).rejects.toMatchObject({ code: "no_provenance" });
  });

  it("rejects an unknown command and malformed input", async () => {
    await expect(main(["publish"], env, fakeDeps(world()))).rejects.toMatchObject({ code: "usage" });
    await expect(main(["plan"], { VERSION: "x", SHA }, fakeDeps(world()))).rejects.toMatchObject({ code: "bad_input" });
    await expect(main(["plan"], { VERSION: "0.33.0", SHA: "--bad" }, fakeDeps(world()))).rejects.toMatchObject({ code: "bad_input" });
  });
});

describe("real git", () => {
  it("hashes the tree and finds release commits in a repository", () => {
    const dir = mkdtempSync(join(tmpdir(), "release-state-"));
    const git = (...args) =>
      execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], {
        cwd: dir,
        encoding: "utf8",
      });
    git("init", "-q");
    writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "p", version: "1.0.0" }));
    git("add", ".");
    git("commit", "-q", "-m", "plain commit");
    const tree = git("rev-parse", "HEAD^{tree}").trim();
    writeFileSync(join(dir, "README.md"), "x");
    git("add", ".");
    git("commit", "-q", "-m", `Release 1.0.0\n\nRelease-Payload: ${tree}`);
    const head = git("rev-parse", "HEAD").trim();

    const run = gitRunner(dir);
    expect(payloadHash(head, run)).toBe(git("rev-parse", "HEAD^{tree}").trim());
    expect(payloadHash(head, run)).not.toBe(tree);
    const found = releaseCommits(run, "HEAD");
    expect(found.map((c) => c.sha)).toEqual([head]);
    expect(commitInfo(run, head)).toMatchObject({ trailer: tree, pkgVersion: "1.0.0", pkgName: "p" });
  });
});

describe("publish workflow", () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const text = readFileSync(join(root, ".github/workflows/publish.yml"), "utf8");
  const jobsAt = text.indexOf("\njobs:\n");
  const headers = [...text.slice(jobsAt).matchAll(/^ {2}([A-Za-z_][\w-]*):[ \t]*$/gm)];
  const blocks = headers.map((h, i) => ({
    name: h[1],
    body: text.slice(jobsAt + h.index, i + 1 < headers.length ? jobsAt + headers[i + 1].index : undefined),
  }));

  it("restricts every job to the public repository", () => {
    expect(blocks.length).toBeGreaterThanOrEqual(2);
    for (const { name, body } of blocks) {
      expect(body, `job ${name}`).toMatch(/^ {4}if: .*github\.repository == 'cenogram\/mcp-server'/m);
    }
  });

  it("runs on push to main and on dispatch, not on a release event", () => {
    expect(text).toMatch(/^ {2}push:\n {4}branches: \[main\]/m);
    expect(text).toMatch(/^ {2}workflow_dispatch:/m);
    expect(text).not.toMatch(/^ {2}release:/m);
  });

  it("serialises runs per version", () => {
    expect(text).toMatch(/group: publish-\$\{\{ needs\.resolve\.outputs\.version \}\}/);
  });

  it("passes the dispatch input through the environment only", () => {
    const uses = text.split("\n").filter((l) => l.includes("inputs.version"));
    expect(uses.length).toBeGreaterThan(0);
    for (const line of uses) expect(line.trim()).toMatch(/^INPUT_VERSION: /);
  });
});
