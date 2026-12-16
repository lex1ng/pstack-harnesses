#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { REPO_ROOT, resolveUpstreamRepo, syncManagedUpstream } from "./upstream.mjs";

const flags = new Set(process.argv.slice(2));

function getArgValue(flag) {
  const idx = process.argv.indexOf(flag);
  return idx !== -1 ? process.argv[idx + 1] : undefined;
}

function run(cmd, args, envExtra) {
  execFileSync(cmd, args, {
    stdio: "inherit",
    env: envExtra ? { ...process.env, ...envExtra } : process.env,
  });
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

// 1. Fetch latest official pstack from remote GitHub (sparse checkout of pstack/ only)
if (upstreamSpec.managed) {
  console.log("1/5 Syncing official pstack from remote cursor/plugins (sparse checkout)...");
  syncManagedUpstream({ pull: !flags.has("--no-pull") });
} else if (!flags.has("--no-pull")) {
  console.log(`1/5 Checking & pulling local upstream (${upstreamSpec.dir})...`);
  const dirty = execFileSync("git", ["-C", upstreamSpec.dir, "status", "--porcelain"], { encoding: "utf8" }).trim();
  if (dirty) {
    console.error(`ERROR: upstream repo ${upstreamSpec.dir} has uncommitted changes; aborting sync.`);
    process.exit(1);
  }
  run("git", ["-C", upstreamSpec.dir, "pull", "--ff-only"]);
} else {
  console.log("1/5 Skipping upstream pull (--no-pull).");
}

// 2. Rebuild Antigravity & Codex sidecar plugin trees + drift check
console.log("\n2/5 Building Antigravity & Codex sidecar plugin trees + drift check...");
const buildArgs = [join(REPO_ROOT, "scripts", "build.mjs")];
if (explicitUpstream) buildArgs.push("--upstream", explicitUpstream);
run("node", buildArgs);

// 3. Validate & refresh Antigravity + Codex sidecar installations
console.log("\n3/5 Installing / refreshing Antigravity & Codex sidecar plugins...");
const manageArgs = [join(REPO_ROOT, "scripts", "manage.mjs"), "install", "all"];
if (flags.has("--migrate-codex")) manageArgs.push("--migrate-codex");
if (flags.has("--force")) manageArgs.push("--force");
run("node", manageArgs);

// 4. Sync official Claude Code plugin (default on when `claude` CLI is installed)
if (!flags.has("--skip-claude") && hasCommand("claude")) {
  console.log("\n4/5 Updating official Claude Code plugin (pstack@cursor-plugins)...");
  const claudeEnv = {
    CLAUDE_CODE_PLUGIN_GIT_TIMEOUT_MS: process.env.CLAUDE_CODE_PLUGIN_GIT_TIMEOUT_MS ?? "300000",
  };
  try {
    run("claude", ["plugin", "marketplace", "update", "cursor-plugins"], claudeEnv);
    run("claude", ["plugin", "update", "pstack@cursor-plugins"], claudeEnv);
  } catch {
    console.warn("WARN: Claude Code plugin update returned non-zero; run `CLAUDE_CODE_PLUGIN_GIT_TIMEOUT_MS=300000 claude plugin marketplace update cursor-plugins && claude plugin update pstack@cursor-plugins` manually if needed.");
  }
} else {
  console.log("\n4/5 Skipping Claude Code update.");
}

// 5. Status report
console.log("\n5/5 Multi-harness status:");
run("node", [join(REPO_ROOT, "scripts", "manage.mjs"), "status"]);
