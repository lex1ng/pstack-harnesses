#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { REPO_ROOT, resolveUpstreamRepo, syncManagedUpstream } from "./upstream.mjs";

const flags = new Set(process.argv.slice(2));

function getArgValue(flag) {
  const idx = process.argv.indexOf(flag);
  return idx !== -1 ? process.argv[idx + 1] : undefined;
}

function run(cmd, args) {
  execFileSync(cmd, args, { stdio: "inherit" });
}

function hasCommand(cmd) {
  try {
    execFileSync("which", [cmd], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

const explicitUpstream = getArgValue("--upstream");
const upstreamSpec = resolveUpstreamRepo(explicitUpstream);

// 1. Fetch latest official pstack/ from cursor/plugins (sparse checkout)
if (upstreamSpec.managed) {
  console.log("1/3 Syncing official pstack/ from remote cursor/plugins (sparse checkout)...");
  syncManagedUpstream({ pull: !flags.has("--no-pull") });
} else if (!flags.has("--no-pull")) {
  console.log(`1/3 Checking & pulling local upstream (${upstreamSpec.dir})...`);
  const dirty = execFileSync("git", ["-C", upstreamSpec.dir, "status", "--porcelain"], { encoding: "utf8" }).trim();
  if (dirty) {
    console.error(`ERROR: upstream repo ${upstreamSpec.dir} has uncommitted changes; aborting sync.`);
    process.exit(1);
  }
  run("git", ["-C", upstreamSpec.dir, "pull", "--ff-only"]);
} else {
  console.log("1/3 Skipping upstream pull (--no-pull).");
}

// 2. Build dist/ + root .agents/plugins/marketplace.json + drift guard
console.log("\n2/3 Building Antigravity & Codex artifacts + drift/link checks...");
const buildArgs = [join(REPO_ROOT, "scripts", "build.mjs")];
if (explicitUpstream) buildArgs.push("--upstream", explicitUpstream);
run("node", buildArgs);

// 3. Validate Antigravity plugin if `agy` CLI is available in this environment
const agyPluginDir = join(REPO_ROOT, "dist", "antigravity", "pstack");
if (hasCommand("agy")) {
  console.log("\n3/3 Validating Antigravity plugin with `agy plugin validate --strict`...");
  run("agy", ["plugin", "validate", agyPluginDir, "--strict"]);
} else {
  console.log("\n3/3 `agy` CLI not installed in this environment (CI/Linux); running `build.mjs --check` determinism check...");
  run("node", [...buildArgs, "--check"]);
}

console.log("\nRepo sync complete (no local harness configs were modified).");
