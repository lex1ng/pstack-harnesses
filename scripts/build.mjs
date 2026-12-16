#!/usr/bin/env node

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, posix, relative } from "node:path";
import { REPO_ROOT, resolveUpstreamRepo, syncManagedUpstream } from "./upstream.mjs";

const ADAPTERS_DIR = join(REPO_ROOT, "adapters");
const DIST_DIR = join(REPO_ROOT, "dist");
const ROOT_MARKETPLACE_REL = ".agents/plugins/marketplace.json";
const ROOT_MARKETPLACE_ABS = join(REPO_ROOT, ROOT_MARKETPLACE_REL);
const CODEX_MARKETPLACE_NAME = "pstack-harnesses";

function getArgValue(flag) {
  const idx = process.argv.indexOf(flag);
  return idx !== -1 ? process.argv[idx + 1] : undefined;
}

const upstreamSpec = resolveUpstreamRepo(getArgValue("--upstream"));
if (upstreamSpec.managed && !existsSync(join(upstreamSpec.dir, "pstack", "plugin.json"))) {
  syncManagedUpstream({ pull: true });
}
const UPSTREAM_REPO = upstreamSpec.dir;
const PSTACK = join(UPSTREAM_REPO, "pstack");
const SKILLS = join(PSTACK, "skills");
const GUIDE = "docs/guide";
const GITHUB = "https://github.com/cursor/plugins";
const LINK = /\]\(([^)\s]+)\)/g;
const SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ROUTE_KEY = "Run another pstack skill";

// Mirrors upstream scripts/generate-pstack-harness-trees.mjs TERMS and adds Gemini + /loop coverage.
const TERMS = [
  { key: "`Task`", re: /`Task`|\bTask (tool|subagent|call)/ },
  { key: "`AskQuestion`", re: /AskQuestion/ },
  { key: "todolist", re: /\btodo ?list\b/i },
  { key: "generalPurpose", re: /generalPurpose/ },
  { key: "poteto-agent", re: /poteto-agent/ },
  { key: "comment-sicko", re: /comment-sicko/ },
  { key: "`readonly: true`", re: /readonly: (true|false)|readonly\/Ask/ },
  { key: '`environment: "cloud"`', re: /environment: "(cloud|local)"/ },
  { key: "cloud_base_branch", re: /cloud_base_branch/ },
  { key: "`run_in_background: true`", re: /run_in_background/ },
  { key: "`resume`", re: /`resume`/ },
  { key: "`file_attachments`", re: /file_attachments/ },
  { key: "claude-", re: /\bclaude-[a-z]+-\d/ },
  { key: "gemini-", re: /\bgemini-\d/ },
  { key: "grok-", re: /\bgrok-\d/ },
  { key: "gpt-", re: /\bgpt-\d/ },
  { key: "inherit-parent", re: /inherit-parent/ },
  { key: "pstack-models.mdc", re: /pstack-models\.mdc/ },
  { key: ".cursor/skills/", re: /\.cursor\/skills/ },
  { key: "~/.cursor/plugins/", re: /\.cursor\/plugins|\.cursor-plugin/ },
  { key: ".cursor/rules/", re: /\.cursor\/rules|always-applied rule/ },
  { key: "agent-transcripts", re: /agent-transcripts|\.cursor\/projects/ },
  { key: "/loop", re: /`\/loop`\b|\B\/loop\b/ },
  { key: "Cursor-only features", re: /Bugbot|Cursor [Aa]utomation|cursor\.(sh|com)\/automations|[Cc]loud [Aa]gent|built-in PR tool/ },
];

const TARGETS = [
  {
    id: "antigravity",
    label: "Antigravity",
    adapterFile: "antigravity.md",
    adapterDest: "docs/harness/antigravity.md",
    outPrefix: "antigravity/pstack",
    renameSkills: new Map([["swarm", "pstack-swarm"]]),
  },
  {
    id: "codex",
    label: "Codex",
    adapterFile: "codex.md",
    adapterDest: "docs/harness/codex.md",
    outPrefix: "codex/plugins/pstack",
    renameSkills: new Map(),
  },
];

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    if (name === ".DS_Store" || name === "node_modules") return [];
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

function readEntry(path) {
  return { bytes: readFileSync(path), executable: (statSync(path).mode & 0o111) !== 0 };
}

function textEntry(str, executable = false) {
  return { bytes: Buffer.from(str, "utf8"), executable };
}

function getUpstreamCommit() {
  try {
    return execFileSync("git", ["-C", UPSTREAM_REPO, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  } catch {
    return "unknown";
  }
}

if (!existsSync(join(PSTACK, "plugin.json")) || !existsSync(SKILLS)) {
  console.error(`FAIL upstream pstack directory not found at ${PSTACK}`);
  process.exit(1);
}

const upstreamPlugin = JSON.parse(readFileSync(join(PSTACK, "plugin.json"), "utf8"));
const skills = readdirSync(SKILLS)
  .filter((name) => existsSync(join(SKILLS, name, "SKILL.md")))
  .sort();

function classify(skill) {
  const dir = join(SKILLS, skill);
  const others = skills.filter((name) => name !== skill).join("|");
  const route = new RegExp(`the \\*\\*(?<bold>${others})\\*\\* skill|\`/(?<command>${others})\``, "g");
  const linksToSkill = (line, name) => line.includes(`(../${name}/`);
  const namesBareSkill = (line) =>
    [...line.matchAll(route)].some(({ groups }) => !linksToSkill(line, groups.bold ?? groups.command));
  const usesCursorNames = new Set();
  for (const full of walk(dir).filter((p) => p.endsWith(".md"))) {
    const text = readFileSync(full, "utf8");
    for (const term of TERMS) {
      if (term.re.test(text)) usesCursorNames.add(term.key);
    }
    if (text.split("\n").some(namesBareSkill)) usesCursorNames.add(ROUTE_KEY);
  }
  const skillText = readFileSync(join(dir, "SKILL.md"), "utf8");
  const wrap = usesCursorNames.size > 0 && /^# /m.test(skillText);
  return { usesCursorNames, wrap };
}

const classes = new Map(skills.map((skill) => [skill, classify(skill)]));
const problems = [];
const users = new Map();

for (const [skill, { usesCursorNames, wrap }] of classes) {
  if (usesCursorNames.size > 0 && !wrap) {
    problems.push(`skills/${skill}/SKILL.md uses Cursor names but has no H1`);
  }
  for (const key of usesCursorNames) {
    users.set(key, [...(users.get(key) ?? []), skill]);
  }
  const frontmatter = readFileSync(join(SKILLS, skill, "SKILL.md"), "utf8").match(/^---\n([\s\S]*?)\n---/)?.[1] ?? "";
  const name = frontmatter.match(/^name:(.*)$/m)?.[1].trim().replace(/^(["'])(.*)\1$/, "$2");
  if (name !== skill) {
    problems.push(`skills/${skill}/SKILL.md has name ${JSON.stringify(name ?? "")}, not its folder name ${skill}`);
  }
  if (!SKILL_NAME.test(skill) || skill.length > 64) {
    problems.push(`skills/${skill} is not lowercase words joined by hyphens, at most 64 characters`);
  }
}

for (const target of TARGETS) {
  const adapterPath = join(ADAPTERS_DIR, target.adapterFile);
  if (!existsSync(adapterPath)) {
    problems.push(`Missing adapter file ${adapterPath}`);
    continue;
  }
  const adapterText = readFileSync(adapterPath, "utf8");
  for (const [key, using] of users) {
    if (!adapterText.includes(key)) {
      problems.push(`${target.label} adapter (${target.adapterFile}) has no row for ${key}, used by ${using.join(", ")}`);
    }
  }
}

if (problems.length > 0) {
  for (const p of problems) console.error(`FAIL ${p}`);
  process.exit(1);
}

function resolveUpstreamPath(from, href) {
  const target = href.replace(/[#?].*/, "");
  if (!target || /^[a-z][a-z0-9+.-]*:/i.test(target)) return undefined;
  const normalized = posix.join(posix.dirname(from), target).replace(/\/$/, "");
  return existsSync(join(PSTACK, normalized)) ? normalized : undefined;
}

function hasPath(files, relPath) {
  return files.has(relPath) || [...files.keys()].some((k) => k.startsWith(`${relPath}/`));
}

function mapRelPath(relPath, renameSkills) {
  for (const [fromSkill, toSkill] of renameSkills) {
    if (relPath === `skills/${fromSkill}` || relPath.startsWith(`skills/${fromSkill}/`)) {
      return `skills/${toSkill}${relPath.slice(`skills/${fromSkill}`.length)}`;
    }
  }
  return relPath;
}

function patchPotetoAgent(text, targetId) {
  if (targetId === "antigravity") {
    let out = text
      .replace(/^model:.*$/m, "model: pro")
      .replace(/^is_background:.*\n?/m, "");
    out = out
      .replace("~/.cursor/plugins/", "~/.gemini/config/plugins/")
      .replace(".cursor-plugin/plugin.json", "plugin.json");
    return out;
  }
  if (targetId === "codex") {
    return text
      .replace("~/.cursor/plugins/", `~/.codex/plugins/cache/${CODEX_MARKETPLACE_NAME}/pstack/`)
      .replace(".cursor-plugin/plugin.json", ".codex-plugin/plugin.json");
  }
  return text;
}

function patchRenamedSkill(text, fromSkill, toSkill) {
  let out = text.replace(new RegExp(`^(name:\\s*)(["']?)${fromSkill}\\2\\s*$`, "m"), `$1${toSkill}`);
  if (fromSkill === "swarm" && toSkill === "pstack-swarm") {
    out = out
      .replace("Use for /swarm, 'swarm this'", "Use for /pstack-swarm, 'pstack-swarm this'")
      .replace(
        /^# Swarm$/m,
        "# Pstack Swarm\n\n> Renamed from upstream `swarm` to `pstack-swarm` in Antigravity so built-in `/swarm` is never shadowed.",
      );
  }
  return out;
}

function buildAntigravityManifest() {
  const manifest = {
    name: upstreamPlugin.name,
    version: upstreamPlugin.version,
    description: upstreamPlugin.description,
    author: upstreamPlugin.author,
    homepage: upstreamPlugin.homepage,
    repository: upstreamPlugin.repository,
    license: upstreamPlugin.license,
    logo: "assets/logo.png",
    keywords: upstreamPlugin.keywords,
  };
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

function buildCodexManifest() {
  const manifest = {
    name: upstreamPlugin.name,
    version: upstreamPlugin.version,
    description: upstreamPlugin.description,
    author: upstreamPlugin.author,
    homepage: upstreamPlugin.homepage,
    repository: upstreamPlugin.repository,
    license: upstreamPlugin.license,
    keywords: upstreamPlugin.keywords,
    skills: "./skills/",
    interface: {
      displayName: "pstack",
      shortDescription: "Official Cursor pstack workflows synced natively for Codex",
      longDescription: upstreamPlugin.description,
      developerName: upstreamPlugin.author?.name ?? "Lauren Tan",
      category: "Developer Tools",
      capabilities: ["Interactive", "Read", "Write"],
      defaultPrompt: [
        "Use poteto-mode to investigate and fix this bug with evidence.",
        "Run interrogate on the current branch diff.",
      ],
      websiteURL: upstreamPlugin.homepage,
      brandColor: "#F59E0B",
      composerIcon: "./assets/logo.png",
      logo: "./assets/logo.png",
    },
  };
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

function buildRootCodexMarketplace() {
  const marketplace = {
    name: CODEX_MARKETPLACE_NAME,
    interface: {
      displayName: "pstack (Official Sync)",
    },
    plugins: [
      {
        name: "pstack",
        source: {
          source: "local",
          path: "./dist/codex/plugins/pstack",
        },
        policy: {
          installation: "AVAILABLE",
          authentication: "ON_INSTALL",
          products: ["CODEX"],
        },
        category: "Developer Tools",
      },
    ],
  };
  return `${JSON.stringify(marketplace, null, 2)}\n`;
}

function renderTarget(target) {
  const copies = [
    ...walk(SKILLS),
    ...walk(join(PSTACK, "agents")),
    ...walk(join(PSTACK, GUIDE)),
    join(PSTACK, "assets", "logo.png"),
    join(PSTACK, "README.md"),
    join(PSTACK, "LICENSE"),
  ];

  const files = new Map();
  for (const absPath of copies) {
    const origRel = relative(PSTACK, absPath);
    const mappedRel = mapRelPath(origRel, target.renameSkills);
    files.set(mappedRel, readEntry(absPath));
  }

  files.set(target.adapterDest, readEntry(join(ADAPTERS_DIR, target.adapterFile)));

  for (const [fromSkill, toSkill] of target.renameSkills) {
    const skillPath = `skills/${toSkill}/SKILL.md`;
    const entry = files.get(skillPath);
    if (entry) {
      entry.bytes = Buffer.from(patchRenamedSkill(entry.bytes.toString("utf8"), fromSkill, toSkill), "utf8");
    }
  }

  const banner =
    `In ${target.label}, read [the ${target.label} adapter](../../${target.adapterDest}) once per session before you follow this skill. ` +
    `It maps the Cursor names in pstack skills to ${target.label}.`;
  for (const [skill, { wrap }] of classes) {
    if (!wrap) continue;
    const mappedSkill = target.renameSkills.get(skill) ?? skill;
    const skillPath = `skills/${mappedSkill}/SKILL.md`;
    const entry = files.get(skillPath);
    if (!entry) continue;
    const text = entry.bytes.toString("utf8");
    entry.bytes = Buffer.from(text.replace(/^(# .*)\n+/m, `$1\n\n${banner}\n\n`), "utf8");
  }

  const potetoAgent = files.get("agents/poteto-agent.md");
  if (potetoAgent) {
    potetoAgent.bytes = Buffer.from(patchPotetoAgent(potetoAgent.bytes.toString("utf8"), target.id), "utf8");
  }

  if (target.id === "antigravity") {
    files.set("plugin.json", textEntry(buildAntigravityManifest()));
  } else if (target.id === "codex") {
    files.set(".codex-plugin/plugin.json", textEntry(buildCodexManifest()));
  }

  for (const [mappedPath, entry] of files) {
    if (!mappedPath.endsWith(".md")) continue;
    if (mappedPath === target.adapterDest) continue;
    let origPath = mappedPath;
    for (const [fromSkill, toSkill] of target.renameSkills) {
      if (origPath.startsWith(`skills/${toSkill}/`)) {
        origPath = `skills/${fromSkill}/${origPath.slice(`skills/${toSkill}/`.length)}`;
      }
    }
    const updated = entry.bytes.toString("utf8").replace(LINK, (fullLink, href) => {
      const resolvedOrig = resolveUpstreamPath(origPath, href);
      if (!resolvedOrig || resolvedOrig.split("/")[0] === "..") return fullLink;
      const suffix = href.slice(href.search(/[#?]|$/));
      const mappedTarget = mapRelPath(resolvedOrig, target.renameSkills);
      if (hasPath(files, mappedTarget)) {
        if (mappedTarget === resolvedOrig) return fullLink;
        const newRel = posix.relative(posix.dirname(mappedPath), mappedTarget);
        return `](${newRel.startsWith(".") ? newRel : `./${newRel}`}${suffix})`;
      }
      const kind = statSync(join(PSTACK, resolvedOrig)).isDirectory() ? "tree" : "blob";
      return `](${GITHUB}/${kind}/main/pstack/${resolvedOrig}${suffix})`;
    });
    entry.bytes = Buffer.from(updated, "utf8");
  }

  const dangling = [];
  for (const [mappedPath, entry] of files) {
    if (!mappedPath.endsWith(".md")) continue;
    for (const [, href] of entry.bytes.toString("utf8").matchAll(LINK)) {
      const cleanHref = href.replace(/[#?].*/, "");
      if (!cleanHref || /^[a-z][a-z0-9+.-]*:/i.test(cleanHref)) continue;
      if (cleanHref.startsWith("/")) continue;
      const resolved = posix.normalize(posix.join(posix.dirname(mappedPath), cleanHref)).replace(/\/$/, "");
      if (resolved.startsWith("..") || !hasPath(files, resolved)) {
        dangling.push(`${target.outPrefix}/${mappedPath} -> ${href} (resolved: ${resolved})`);
      }
    }
  }
  if (dangling.length > 0) {
    for (const d of dangling) console.error(`FAIL dangling link: ${d}`);
    process.exit(1);
  }

  return files;
}

const renderedDist = new Map();
const targetDigests = {};

for (const target of TARGETS) {
  const files = renderTarget(target);
  const hash = createHash("sha256");
  for (const relPath of [...files.keys()].sort()) {
    const entry = files.get(relPath);
    renderedDist.set(`${target.outPrefix}/${relPath}`, entry);
    hash.update(relPath);
    hash.update("\0");
    hash.update(entry.bytes);
    hash.update(entry.executable ? "1" : "0");
  }
  targetDigests[target.id] = hash.digest("hex");
}

const rootMarketplaceEntry = textEntry(buildRootCodexMarketplace());

const buildMeta = {
  upstreamVersion: upstreamPlugin.version,
  upstreamCommit: getUpstreamCommit(),
  skillCount: skills.length,
  wrappedSkillCount: [...classes.values()].filter(({ wrap }) => wrap).length,
  codexMarketplaceName: CODEX_MARKETPLACE_NAME,
  digests: targetDigests,
};
renderedDist.set("build-manifest.json", textEntry(`${JSON.stringify(buildMeta, null, 2)}\n`));

if (process.argv.includes("--check")) {
  const onDisk = new Map(
    existsSync(DIST_DIR) ? walk(DIST_DIR).map((abs) => [relative(DIST_DIR, abs), readEntry(abs)]) : [],
  );
  const drifted = [...new Set([...renderedDist.keys(), ...onDisk.keys()])].sort().filter((rel) => {
    const want = renderedDist.get(rel);
    const have = onDisk.get(rel);
    return !want || !have || !want.bytes.equals(have.bytes) || want.executable !== have.executable;
  });
  const mpDrifted =
    !existsSync(ROOT_MARKETPLACE_ABS) || !readFileSync(ROOT_MARKETPLACE_ABS).equals(rootMarketplaceEntry.bytes);
  if (mpDrifted) drifted.push(`../${ROOT_MARKETPLACE_REL}`);
  if (drifted.length > 0) {
    for (const p of drifted.slice(0, 20)) console.error(`DRIFT ${p.startsWith("../") ? p.slice(3) : `dist/${p}`}`);
    console.error(`Generated artifacts are out of date (${drifted.length} files differ). Run \`npm run sync:repo\`.`);
    process.exit(1);
  }
  console.log(`OK generated artifacts are up to date (pstack v${upstreamPlugin.version}, ${skills.length} skills).`);
} else {
  rmSync(DIST_DIR, { recursive: true, force: true });
  for (const [rel, { bytes, executable }] of renderedDist) {
    const abs = join(DIST_DIR, rel);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, bytes);
    chmodSync(abs, executable ? 0o755 : 0o644);
  }
  mkdirSync(dirname(ROOT_MARKETPLACE_ABS), { recursive: true });
  writeFileSync(ROOT_MARKETPLACE_ABS, rootMarketplaceEntry.bytes);
  chmodSync(ROOT_MARKETPLACE_ABS, 0o644);
  console.log(
    `Built Antigravity & Codex sidecar plugins + root ${ROOT_MARKETPLACE_REL} from official pstack v${upstreamPlugin.version} ` +
      `(${skills.length} skills, ${buildMeta.wrappedSkillCount} wrapped with adapter links).`,
  );
}
