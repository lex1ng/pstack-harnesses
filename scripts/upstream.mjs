import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const UPSTREAM_REMOTE_URL = process.env.PSTACK_UPSTREAM_URL ?? "https://github.com/cursor/plugins.git";
export const UPSTREAM_BRANCH = process.env.PSTACK_UPSTREAM_BRANCH ?? "main";
export const UPSTREAM_REF = process.env.PSTACK_UPSTREAM_REF;
export const UPSTREAM_CACHE_DIR = join(REPO_ROOT, ".upstream", "cursor-plugins");

export function resolveUpstreamRepo(explicitPath) {
  if (explicitPath) return { dir: resolve(explicitPath), managed: false };
  if (process.env.PSTACK_UPSTREAM_REPO) {
    return { dir: resolve(process.env.PSTACK_UPSTREAM_REPO), managed: false };
  }
  return { dir: UPSTREAM_CACHE_DIR, managed: true };
}

export function syncManagedUpstream({ pull = true, ref = UPSTREAM_REF } = {}) {
  if (!existsSync(join(UPSTREAM_CACHE_DIR, ".git"))) {
    mkdirSync(dirname(UPSTREAM_CACHE_DIR), { recursive: true });
    console.log(`Cloning sparse upstream pstack from ${UPSTREAM_REMOTE_URL} (${UPSTREAM_BRANCH})...`);
    execFileSync(
      "git",
      [
        "clone",
        "--depth=1",
        "--filter=blob:none",
        "--sparse",
        "--branch",
        UPSTREAM_BRANCH,
        UPSTREAM_REMOTE_URL,
        UPSTREAM_CACHE_DIR,
      ],
      { stdio: "inherit" },
    );
    execFileSync("git", ["-C", UPSTREAM_CACHE_DIR, "sparse-checkout", "set", "pstack"], { stdio: "inherit" });
    if (ref) {
      execFileSync("git", ["-C", UPSTREAM_CACHE_DIR, "fetch", "--depth=1", "origin", ref], { stdio: "inherit" });
      execFileSync("git", ["-C", UPSTREAM_CACHE_DIR, "reset", "--hard", "FETCH_HEAD"], { stdio: "inherit" });
    }
    return UPSTREAM_CACHE_DIR;
  }

  if (pull || ref) {
    const target = ref ?? UPSTREAM_BRANCH;
    console.log(`Fetching official pstack from ${UPSTREAM_REMOTE_URL} (${target})...`);
    execFileSync("git", ["-C", UPSTREAM_CACHE_DIR, "fetch", "--depth=1", "origin", target], {
      stdio: "inherit",
    });
    execFileSync("git", ["-C", UPSTREAM_CACHE_DIR, "reset", "--hard", "FETCH_HEAD"], { stdio: "inherit" });
  }
  return UPSTREAM_CACHE_DIR;
}
