# pstack-harnesses

Standalone, sidecar, pluggable, rollbackable native plugin builder & sync manager for official [`cursor/plugins/pstack`](https://github.com/cursor/plugins/tree/main/pstack) across **Antigravity**, **Codex**, and **Claude Code**.

## Guarantees

1. **Zero local upstream dependency**: `npm run sync` fetches **only** `pstack/` directly from official `https://github.com/cursor/plugins.git` via shallow Git sparse checkout into `.upstream/` (gitignored). You do not need a separate local clone of `cursor/plugins`.
2. **Strictly sidecar & zero native intrusion**:
   - Never edits `~/.gemini/GEMINI.md`, `~/.codex/AGENTS.md`, `~/.claude/CLAUDE.md`, or any project instruction file.
   - No forced `SessionStart` hooks. Skills activate strictly on demand when explicitly invoked (`/poteto-mode` in Antigravity, `$poteto-mode` in Codex).
   - Antigravity's built-in `/swarm` is preserved untouched (`swarm` is renamed to `pstack-swarm` in the Antigravity build).
   - Every Codex install/update saves a timestamped snapshot under `backups/` (gitignored) for one-command rollback.
3. **Drift protection**: `scripts/build.mjs` verifies that every Cursor-specific tool, field, path, or model prefix referenced anywhere in upstream `pstack/skills/**/*.md` has a mapping row in both `adapters/antigravity.md` and `adapters/codex.md`, and verifies zero dangling relative links.

## One-Command Sync

```bash
# Fetches latest official cursor/plugins (pstack/ only) from GitHub,
# rebuilds & validates Antigravity + Codex plugins, refreshes local installs,
# and updates official Claude Code plugin (pstack@cursor-plugins).
npm run sync
```

Optional flags:

```bash
node scripts/sync.mjs --no-pull          # Reuse cached .upstream/ without network fetch
node scripts/sync.mjs --skip-claude      # Skip Claude Code plugin update
node scripts/sync.mjs --upstream /path   # Build from a custom local cursor/plugins checkout
npm run check                            # Verify dist/ matches cached upstream with zero drift
npm run status                           # Inspect Cursor / Claude Code / Antigravity / Codex
```

## Plug / Unplug / Rollback

```bash
# Antigravity (single symlink ~/.gemini/config/plugins/pstack)
npm run install:antigravity
npm run uninstall:antigravity

# Codex (native local marketplace pstack-official-local, 0 hooks, 0 AGENTS.md edits)
npm run install:codex
npm run uninstall:codex

# Rollback Codex to the latest (or named) pre-change backup snapshot
npm run rollback:codex
```
