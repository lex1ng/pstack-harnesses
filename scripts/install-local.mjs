#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { REPO_ROOT } from "./upstream.mjs";

const flags = new Set(process.argv.slice(2));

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

console.log("1/3 Installing / refreshing local Antigravity & Codex sidecar plugins...");
const manageArgs = [join(REPO_ROOT, "scripts", "manage.mjs"), "install", "all"];
if (flags.has("--migrate-codex")) manageArgs.push("--migrate-codex");
if (flags.has("--force")) manageArgs.push("--force");
run("node", manageArgs);

if (!flags.has("--skip-claude") && hasCommand("claude")) {
  console.log("\n2/3 Updating official Claude Code plugin (pstack@cursor-plugins)...");
  const claudeEnv = {
    CLAUDE_CODE_PLUGIN_GIT_TIMEOUT_MS: process.env.CLAUDE_CODE_PLUGIN_GIT_TIMEOUT_MS ?? "300000",
  };
  try {
    run("claude", ["plugin", "marketplace", "update", "cursor-plugins"], claudeEnv);
    run("claude", ["plugin", "update", "pstack@cursor-plugins"], claudeEnv);
  } catch {
    console.warn(
      "WARN: Claude Code plugin update failed; run `CLAUDE_CODE_PLUGIN_GIT_TIMEOUT_MS=300000 claude plugin marketplace update cursor-plugins && claude plugin update pstack@cursor-plugins` manually.",
    );
  }
} else {
  console.log("\n2/3 Skipping Claude Code update.");
}

console.log("\n3/3 Current multi-harness status:");
run("node", [join(REPO_ROOT, "scripts", "manage.mjs"), "status"]);
