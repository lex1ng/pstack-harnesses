#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { REPO_ROOT, resolveUpstreamRepo, UPSTREAM_REMOTE_URL } from "./upstream.mjs";

const DIST_DIR = join(REPO_ROOT, "dist");
const BACKUPS_DIR = join(REPO_ROOT, "backups");
const HOME = homedir();

const AGY_PLUGIN_SRC = join(DIST_DIR, "antigravity", "pstack");
const AGY_PLUGINS_DIR = join(HOME, ".gemini", "config", "plugins");
const AGY_PLUGIN_LINK = join(AGY_PLUGINS_DIR, "pstack");
const AGY_GEMINI_MD = join(HOME, ".gemini", "GEMINI.md");
const AGY_MODELS_FILE = join(HOME, ".gemini", "config", "pstack-models.md");

const CODEX_HOME = process.env.CODEX_HOME ?? join(HOME, ".codex");
const CODEX_MARKETPLACE_NAME = "pstack-harnesses";
const CODEX_PLUGIN_SELECTOR = `pstack@${CODEX_MARKETPLACE_NAME}`;
const CODEX_MARKETPLACE_SRC = REPO_ROOT;
const CODEX_ROOT_MARKETPLACE_FILE = join(REPO_ROOT, ".agents", "plugins", "marketplace.json");
const CODEX_CONFIG = join(CODEX_HOME, "config.toml");
const CODEX_AGENTS_MD = join(CODEX_HOME, "AGENTS.md");
const CODEX_MODELS_MD = join(CODEX_HOME, "pstack-models.md");
const CODEX_STATE_FILE = join(REPO_ROOT, "backups", ".codex-installed-state.json");

const LEGACY_CODEX_MARKETPLACES = ["pstack-claude", "pstack-official-local"];

function run(cmd, args, opts = {}) {
  return execFileSync(cmd, args, { encoding: "utf8", stdio: opts.inherit ? "inherit" : "pipe", ...opts });
}

function runSoft(cmd, args) {
  try {
    return { ok: true, out: execFileSync(cmd, args, { encoding: "utf8", stdio: "pipe" }) };
  } catch (err) {
    return {
      ok: false,
      out: `${err.stdout ?? ""}${err.stderr ?? ""}`.trim() || err.message,
    };
  }
}

function readBuildManifest() {
  const path = join(DIST_DIR, "build-manifest.json");
  if (!existsSync(path)) return null;
  return JSON.parse(readFileSync(path, "utf8"));
}

function timestampSlug() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

function isLegacyPstackAgentsMd(content) {
  const trimmed = content.trim();
  if (!trimmed) return false;
  return (
    trimmed.startsWith("# pstack model rows (from ~/.codex/pstack-models.md") &&
    content.includes("Do not put `session hook` here")
  );
}

function createCodexBackup(reason) {
  const id = `codex-${timestampSlug()}`;
  const dir = join(BACKUPS_DIR, id);
  mkdirSync(dir, { recursive: true });
  const files = [
    ["config.toml", CODEX_CONFIG],
    ["AGENTS.md", CODEX_AGENTS_MD],
    ["pstack-models.md", CODEX_MODELS_MD],
  ];
  const saved = [];
  for (const [name, src] of files) {
    if (existsSync(src)) {
      copyFileSync(src, join(dir, name));
      saved.push(name);
    }
  }
  const meta = {
    id,
    reason,
    createdAt: new Date().toISOString(),
    codexHome: CODEX_HOME,
    savedFiles: saved,
  };
  writeFileSync(join(dir, "metadata.json"), `${JSON.stringify(meta, null, 2)}\n`);
  return { id, dir, meta };
}

function detectCodexDefaultModels() {
  const cachePath = join(CODEX_HOME, "models_cache.json");
  const fallback = {
    primary: "gpt-6.3-astra",
    worker: "gpt-6.2-sol",
    panel: ["gpt-6.3-astra", "gpt-6.2-sol", "gpt-6.1-terra"],
    judge: ["gpt-6.3-astra", "gpt-6.1-terra"],
  };
  if (!existsSync(cachePath)) return fallback;
  try {
    const data = JSON.parse(readFileSync(cachePath, "utf8"));
    const listed = (data.models ?? [])
      .filter((m) => m.visibility === "list" && typeof m.slug === "string")
      .sort((a, b) => (a.priority ?? 999) - (b.priority ?? 999))
      .map((m) => m.slug);
    if (listed.length === 0) return fallback;
    const pick = (re) => listed.find((s) => re.test(s));
    const primary = pick(/astra/) ?? listed[0];
    const worker = pick(/sol/) ?? primary;
    const third = pick(/terra/) ?? pick(/luna/) ?? listed.find((s) => s !== primary && s !== worker);
    const panel = [...new Set([primary, worker, third].filter(Boolean))];
    const judge = [...new Set([primary, third ?? worker].filter(Boolean))];
    return { primary, worker, panel, judge };
  } catch {
    return fallback;
  }
}

function renderCodexModelsFile() {
  const { primary, worker, panel, judge } = detectCodexDefaultModels();
  return [
    "# pstack model configuration for Codex. One line per role. Delete a line to fall back to the skill default.",
    "# Read on demand by pstack skills (never injected into AGENTS.md; no SessionStart hook).",
    "# Use `<slug> @<effort>` (low, medium, high, xhigh, max), or `inherit-parent` / `auto`.",
    "# defaults: 3",
    "# budget: large (xhigh)",
    `feature, refactoring: ${primary} @xhigh`,
    `bug-fix: ${primary} @xhigh`,
    `perf-issue: ${primary} @xhigh`,
    `hillclimb: ${primary} @xhigh`,
    `judgment and prose: ${primary} @xhigh`,
    `arena runners: ${panel.map((m) => `${m} @high`).join(", ")}`,
    `arena cross-judge pool: ${judge.map((m) => `${m} @high`).join(", ")}`,
    `swarm workers: ${worker} @high`,
    `interrogate reviewers: ${panel.map((m) => `${m} @high`).join(", ")}`,
    "",
  ].join("\n");
}

function installAntigravity() {
  if (!existsSync(join(AGY_PLUGIN_SRC, "plugin.json"))) {
    throw new Error(`Missing built Antigravity plugin at ${AGY_PLUGIN_SRC}. Run \`npm run sync:repo\` first.`);
  }
  console.log("Validating Antigravity plugin with `agy plugin validate --strict`...");
  run("agy", ["plugin", "validate", AGY_PLUGIN_SRC, "--strict"], { inherit: true });

  mkdirSync(AGY_PLUGINS_DIR, { recursive: true });
  let linkExists = false;
  try {
    lstatSync(AGY_PLUGIN_LINK);
    linkExists = true;
  } catch {}
  if (linkExists) {
    const st = lstatSync(AGY_PLUGIN_LINK);
    if (!st.isSymbolicLink()) {
      throw new Error(
        `Refusing to overwrite non-symlink directory ${AGY_PLUGIN_LINK}. Remove or move it manually first.`,
      );
    }
    const existingTarget = readlinkSync(AGY_PLUGIN_LINK);
    if (existingTarget === AGY_PLUGIN_SRC) {
      console.log(`Antigravity sidecar link already up to date: ${AGY_PLUGIN_LINK} -> ${AGY_PLUGIN_SRC}`);
      return;
    }
    rmSync(AGY_PLUGIN_LINK);
  }
  symlinkSync(AGY_PLUGIN_SRC, AGY_PLUGIN_LINK);
  console.log(`Installed Antigravity sidecar plugin: ${AGY_PLUGIN_LINK} -> ${AGY_PLUGIN_SRC}`);
}

function uninstallAntigravity() {
  let st;
  try {
    st = lstatSync(AGY_PLUGIN_LINK);
  } catch {
    console.log("Antigravity sidecar plugin is not installed.");
    return;
  }
  if (!st.isSymbolicLink()) {
    throw new Error(`Refusing to delete non-symlink path ${AGY_PLUGIN_LINK}.`);
  }
  const target = readlinkSync(AGY_PLUGIN_LINK);
  if (target !== AGY_PLUGIN_SRC) {
    throw new Error(`Refusing to delete symlink pointing elsewhere (${target}).`);
  }
  rmSync(AGY_PLUGIN_LINK);
  console.log(`Uninstalled Antigravity sidecar plugin (removed symlink ${AGY_PLUGIN_LINK}).`);
}

function codexMarketplaceRoot(name) {
  const res = runSoft("codex", ["plugin", "marketplace", "list"]);
  if (!res.ok) return null;
  const line = res.out.split("\n").find((l) => l.startsWith(`${name} `));
  if (!line) return null;
  return line.slice(name.length).trim();
}

function codexHasConfigPlugin(selector) {
  if (!existsSync(CODEX_CONFIG)) return false;
  return readFileSync(CODEX_CONFIG, "utf8").includes(`[plugins."${selector}"]`);
}

function codexHasConfigMarketplace(name) {
  if (!existsSync(CODEX_CONFIG)) return false;
  const content = readFileSync(CODEX_CONFIG, "utf8");
  return content.includes(`[marketplaces.${name}]`) || content.includes(`[marketplaces."${name}"]`);
}

function installCodex({ migrateLegacy = false, force = false } = {}) {
  const manifest = readBuildManifest();
  if (!manifest || !existsSync(CODEX_ROOT_MARKETPLACE_FILE)) {
    throw new Error(`Missing built Codex marketplace at ${CODEX_ROOT_MARKETPLACE_FILE}. Run \`npm run sync:repo\` first.`);
  }

  const prevState = existsSync(CODEX_STATE_FILE) ? JSON.parse(readFileSync(CODEX_STATE_FILE, "utf8")) : null;
  const currentMpRoot = codexMarketplaceRoot(CODEX_MARKETPLACE_NAME);
  const marketplaceMatches = currentMpRoot === CODEX_MARKETPLACE_SRC;
  const alreadyInstalled = marketplaceMatches && codexHasConfigPlugin(CODEX_PLUGIN_SELECTOR);
  const oldOfficialLocalPresent =
    codexHasConfigMarketplace("pstack-official-local") || codexHasConfigPlugin("pstack@pstack-official-local");

  if (!force && !migrateLegacy && !oldOfficialLocalPresent && alreadyInstalled && prevState?.codexDigest === manifest.digests.codex) {
    console.log(`Codex plugin ${CODEX_PLUGIN_SELECTOR} is already up to date (v${manifest.upstreamVersion}).`);
    return;
  }

  const backup = createCodexBackup(migrateLegacy ? "migrate-from-pstack-claude" : "install-or-refresh-official");
  console.log(`Created Codex backup snapshot: ${backup.dir}`);

  // Retire temporary local marketplace name `pstack-official-local` cleanly if present
  if (codexHasConfigPlugin("pstack@pstack-official-local")) {
    run("codex", ["plugin", "remove", "pstack@pstack-official-local"], { inherit: true });
  }
  if (codexHasConfigMarketplace("pstack-official-local")) {
    run("codex", ["plugin", "marketplace", "remove", "pstack-official-local"], { inherit: true });
  }

  if (migrateLegacy) {
    if (codexHasConfigPlugin("pstack@pstack-claude")) {
      run("codex", ["plugin", "remove", "pstack@pstack-claude"], { inherit: true });
    }
    if (codexHasConfigMarketplace("pstack-claude")) {
      run("codex", ["plugin", "marketplace", "remove", "pstack-claude"], { inherit: true });
    }
    if (existsSync(CODEX_AGENTS_MD)) {
      const agentsContent = readFileSync(CODEX_AGENTS_MD, "utf8");
      if (isLegacyPstackAgentsMd(agentsContent)) {
        writeFileSync(CODEX_AGENTS_MD, "", "utf8");
        console.log(`Cleaned legacy pstack-claude lines from ${CODEX_AGENTS_MD} (backup saved in ${backup.dir}).`);
      }
    }
    if (existsSync(CODEX_MODELS_MD)) {
      const modelsContent = readFileSync(CODEX_MODELS_MD, "utf8");
      if (!modelsContent.includes("# defaults: 3") || modelsContent.includes("session hook:")) {
        writeFileSync(CODEX_MODELS_MD, renderCodexModelsFile(), "utf8");
        console.log(`Updated ${CODEX_MODELS_MD} to official defaults: 3 format (backup saved in ${backup.dir}).`);
      }
    }
  }

  // Ensure marketplace `pstack-harnesses` points to repo root
  if (currentMpRoot && !marketplaceMatches) {
    if (codexHasConfigPlugin(CODEX_PLUGIN_SELECTOR)) {
      run("codex", ["plugin", "remove", CODEX_PLUGIN_SELECTOR], { inherit: true });
    }
    run("codex", ["plugin", "marketplace", "remove", CODEX_MARKETPLACE_NAME], { inherit: true });
  }
  if (!marketplaceMatches) {
    console.log(`Registering Codex marketplace ${CODEX_MARKETPLACE_NAME} -> ${CODEX_MARKETPLACE_SRC}`);
    run("codex", ["plugin", "marketplace", "add", CODEX_MARKETPLACE_SRC], { inherit: true });
  }

  if (codexHasConfigPlugin(CODEX_PLUGIN_SELECTOR)) {
    run("codex", ["plugin", "remove", CODEX_PLUGIN_SELECTOR], { inherit: true });
  }
  console.log(`Installing Codex plugin ${CODEX_PLUGIN_SELECTOR} (v${manifest.upstreamVersion})...`);
  run("codex", ["plugin", "add", CODEX_PLUGIN_SELECTOR], { inherit: true });

  mkdirSync(dirname(CODEX_STATE_FILE), { recursive: true });
  writeFileSync(
    CODEX_STATE_FILE,
    `${JSON.stringify(
      {
        upstreamVersion: manifest.upstreamVersion,
        upstreamCommit: manifest.upstreamCommit,
        codexDigest: manifest.digests.codex,
        marketplaceName: CODEX_MARKETPLACE_NAME,
        marketplaceRoot: CODEX_MARKETPLACE_SRC,
        installedAt: new Date().toISOString(),
        lastBackupId: backup.id,
      },
      null,
      2,
    )}\n`,
  );
  console.log(`Installed Codex sidecar plugin ${CODEX_PLUGIN_SELECTOR} (v${manifest.upstreamVersion}).`);
}

function uninstallCodex() {
  const backup = createCodexBackup("uninstall-official");
  console.log(`Created Codex backup snapshot before uninstall: ${backup.dir}`);
  if (codexHasConfigPlugin(CODEX_PLUGIN_SELECTOR)) {
    run("codex", ["plugin", "remove", CODEX_PLUGIN_SELECTOR], { inherit: true });
  }
  if (codexHasConfigMarketplace(CODEX_MARKETPLACE_NAME)) {
    run("codex", ["plugin", "marketplace", "remove", CODEX_MARKETPLACE_NAME], { inherit: true });
  }
  if (existsSync(CODEX_STATE_FILE)) rmSync(CODEX_STATE_FILE);
  console.log(`Uninstalled Codex sidecar plugin (${CODEX_PLUGIN_SELECTOR}) and marketplace.`);
}

function rollbackCodex(backupId) {
  if (!existsSync(BACKUPS_DIR)) {
    throw new Error(`No backups directory found at ${BACKUPS_DIR}.`);
  }
  const candidates = readdirSync(BACKUPS_DIR)
    .filter((n) => n.startsWith("codex-") && statSync(join(BACKUPS_DIR, n)).isDirectory())
    .sort()
    .reverse();
  const chosen = backupId ?? candidates[0];
  if (!chosen || !existsSync(join(BACKUPS_DIR, chosen))) {
    throw new Error(`Backup not found. Available: ${candidates.join(", ") || "(none)"}`);
  }
  const dir = join(BACKUPS_DIR, chosen);

  if (codexHasConfigPlugin(CODEX_PLUGIN_SELECTOR)) {
    runSoft("codex", ["plugin", "remove", CODEX_PLUGIN_SELECTOR]);
  }
  if (codexMarketplaceRoot(CODEX_MARKETPLACE_NAME)) {
    runSoft("codex", ["plugin", "marketplace", "remove", CODEX_MARKETPLACE_NAME]);
  }

  for (const [name, dest] of [
    ["config.toml", CODEX_CONFIG],
    ["AGENTS.md", CODEX_AGENTS_MD],
    ["pstack-models.md", CODEX_MODELS_MD],
  ]) {
    const src = join(dir, name);
    if (existsSync(src)) {
      copyFileSync(src, dest);
      console.log(`Restored ${dest} from ${src}`);
    }
  }
  if (existsSync(CODEX_STATE_FILE)) rmSync(CODEX_STATE_FILE);
  console.log(`Codex rolled back to snapshot ${chosen}.`);
}

function detectCursorVersion() {
  const dir = join(HOME, ".cursor", "plugins", "cache", "cursor-public", "pstack");
  if (!existsSync(dir)) return null;
  const entries = readdirSync(dir)
    .map((name) => join(dir, name, ".cursor-plugin", "plugin.json"))
    .filter((p) => existsSync(p))
    .map((p) => ({ version: JSON.parse(readFileSync(p, "utf8")).version, mtime: statSync(p).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime);
  return entries[0]?.version ?? null;
}

function showStatus() {
  const upstreamSpec = resolveUpstreamRepo();
  const upstreamPkg = existsSync(join(upstreamSpec.dir, "pstack", "plugin.json"))
    ? JSON.parse(readFileSync(join(upstreamSpec.dir, "pstack", "plugin.json"), "utf8"))
    : null;
  const gitSha = existsSync(join(upstreamSpec.dir, ".git"))
    ? runSoft("git", ["-C", upstreamSpec.dir, "rev-parse", "--short", "HEAD"])
    : { ok: false, out: "" };
  const manifest = readBuildManifest();

  console.log("=== Official Upstream (cursor/plugins) ===");
  console.log(`  Source:  ${upstreamSpec.managed ? `${UPSTREAM_REMOTE_URL} (sparse cache)` : upstreamSpec.dir}`);
  console.log(
    `  Version: ${upstreamPkg?.version ?? manifest?.upstreamVersion ?? "not fetched yet"} (${gitSha.ok ? gitSha.out.trim() : manifest?.upstreamCommit?.slice(0, 8) ?? "unknown"})`,
  );

  console.log("\n=== Repo Artifacts (dist/ + .agents/plugins/marketplace.json) ===");
  if (manifest) {
    console.log(`  Repo:    ${REPO_ROOT}`);
    console.log(`  Version: ${manifest.upstreamVersion} (${manifest.upstreamCommit.slice(0, 8)})`);
    console.log(`  Skills:  ${manifest.skillCount} (${manifest.wrappedSkillCount} wrapped)`);
  } else {
    console.log("  Not built yet. Run `npm run sync:repo`.");
  }

  console.log("\n=== Antigravity (Sidecar) ===");
  let agyState = "not installed";
  try {
    const st = lstatSync(AGY_PLUGIN_LINK);
    agyState = st.isSymbolicLink() ? `symlink -> ${readlinkSync(AGY_PLUGIN_LINK)}` : `directory (${AGY_PLUGIN_LINK})`;
  } catch {}
  console.log(`  Plugin:    ${agyState}`);
  console.log(
    `  GEMINI.md: ${existsSync(AGY_GEMINI_MD) ? `${statSync(AGY_GEMINI_MD).size} bytes (untouched)` : "absent"}`,
  );
  console.log(`  Models:    ${existsSync(AGY_MODELS_FILE) ? AGY_MODELS_FILE : "(uses defaults until /setup-pstack)"}`);

  console.log("\n=== Codex (Sidecar) ===");
  const officialInstalled = codexHasConfigPlugin(CODEX_PLUGIN_SELECTOR);
  const legacyPresent = LEGACY_CODEX_MARKETPLACES.filter(
    (m) => codexHasConfigMarketplace(m) || codexHasConfigPlugin(`pstack@${m}`),
  );
  const mpRoot = codexMarketplaceRoot(CODEX_MARKETPLACE_NAME);
  console.log(`  Official:  ${officialInstalled ? `${CODEX_PLUGIN_SELECTOR} (installed)` : "not installed"}`);
  console.log(`  Legacy:    ${legacyPresent.length > 0 ? legacyPresent.join(", ") : "absent (clean)"}`);
  if (mpRoot) console.log(`  Market:    ${CODEX_MARKETPLACE_NAME} -> ${mpRoot}`);
  console.log(`  AGENTS.md: ${existsSync(CODEX_AGENTS_MD) ? `${statSync(CODEX_AGENTS_MD).size} bytes` : "absent"}`);
  console.log(`  Models:    ${existsSync(CODEX_MODELS_MD) ? CODEX_MODELS_MD : "(uses defaults until /setup-pstack)"}`);

  const backups = existsSync(BACKUPS_DIR)
    ? readdirSync(BACKUPS_DIR).filter((n) => n.startsWith("codex-")).sort().reverse()
    : [];
  console.log(`  Backups:   ${backups.length > 0 ? backups.slice(0, 5).join(", ") : "(none)"}`);

  console.log("\n=== Claude Code (Official) ===");
  const claudeFile = join(HOME, ".claude", "plugins", "installed_plugins.json");
  const claudeMd = join(HOME, ".claude", "CLAUDE.md");
  if (existsSync(claudeFile)) {
    try {
      const parsed = JSON.parse(readFileSync(claudeFile, "utf8"));
      const entries = parsed.plugins?.["pstack@cursor-plugins"] ?? [];
      console.log(`  Plugin:    ${entries.map((e) => `${e.version} (${e.scope})`).join(", ") || "not installed"}`);
    } catch {
      console.log("  Plugin:    (unreadable installed_plugins.json)");
    }
  }
  console.log(`  CLAUDE.md: ${existsSync(claudeMd) ? `${statSync(claudeMd).size} bytes (untouched)` : "absent"}`);

  console.log("\n=== Cursor (Official) ===");
  const cursorVer = detectCursorVersion();
  console.log(`  Plugin:    ${cursorVer ? `v${cursorVer} (cursor-public)` : "not detected"}`);
}

const [, , action, target = "all", ...rest] = process.argv;
const flags = new Set(rest);

try {
  if (action === "status") {
    showStatus();
  } else if (action === "install") {
    const migrateLegacy = flags.has("--migrate-codex");
    const force = flags.has("--force");
    if (target === "antigravity" || target === "all") installAntigravity();
    if (target === "codex" || target === "all") installCodex({ migrateLegacy, force });
    if (!["antigravity", "codex", "all"].includes(target)) {
      throw new Error(`Unknown install target: ${target}`);
    }
  } else if (action === "uninstall") {
    if (target === "antigravity" || target === "all") uninstallAntigravity();
    if (target === "codex" || target === "all") uninstallCodex();
    if (!["antigravity", "codex", "all"].includes(target)) {
      throw new Error(`Unknown uninstall target: ${target}`);
    }
  } else if (action === "rollback") {
    if (target !== "codex") {
      throw new Error("Rollback currently supports `codex [backup-id]` (Antigravity rollback is `uninstall antigravity`).");
    }
    rollbackCodex(rest[0]);
  } else {
    console.log(
      [
        "Usage: node scripts/manage.mjs <command> [target] [flags]",
        "Commands:",
        "  status",
        "  install [antigravity|codex|all] [--migrate-codex] [--force]",
        "  uninstall [antigravity|codex|all]",
        "  rollback codex [backup-id]",
      ].join("\n"),
    );
    process.exit(1);
  }
} catch (err) {
  console.error(`ERROR: ${err.message}`);
  process.exit(1);
}
