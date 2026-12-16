# pstack-harnesses

[![CI](https://github.com/lex1ng/pstack-harnesses/actions/workflows/ci.yml/badge.svg)](https://github.com/lex1ng/pstack-harnesses/actions/workflows/ci.yml)
[![Daily Upstream Sync](https://github.com/lex1ng/pstack-harnesses/actions/workflows/sync-upstream.yml/badge.svg)](https://github.com/lex1ng/pstack-harnesses/actions/workflows/sync-upstream.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

**English** | [简体中文](./README.zh-CN.md)

Native, sidecar plugin distributions of Cursor's official [`pstack`](https://github.com/cursor/plugins/tree/main/pstack) for **Antigravity** and **Codex**, synced daily from upstream.

Upstream `cursor/plugins` ships native support for Cursor and Claude Code via a generated harness-adapter tree. This repository extends that same pattern to Antigravity and Codex without modifying upstream skill prose.

## Design Guarantees

- **Single source of truth**: Generated deterministically from `cursor/plugins/pstack` (`dist/build-manifest.json` pins the exact upstream version and commit). Only thin harness adapters ([`adapters/antigravity.md`](./adapters/antigravity.md), [`adapters/codex.md`](./adapters/codex.md)) are maintained here.
- **Zero instruction-file pollution**: Never modifies `~/.gemini/GEMINI.md`, `~/.codex/AGENTS.md`, `~/.claude/CLAUDE.md`, or project instruction files.
- **Strictly sidecar & on-demand**: Ships `0` hooks and `0` always-on rules. Non-pstack sessions incur zero context injection and zero behavioral changes. Built-in harness features (such as Antigravity's `/swarm`) remain untouched.
- **Drift-guarded builds**: `scripts/build.mjs` verifies that every Cursor-specific tool, field, path, and model prefix referenced in upstream `pstack/skills/**/*.md` is mapped in both adapters and checks for zero dangling relative links.

## Installation

### Antigravity

[`dist/antigravity/pstack`](./dist/antigravity/pstack) is a native Antigravity plugin (60 skills, 2 agents: `poteto-agent` and `comment-sicko`, 0 rules, 0 hooks) that passes `agy plugin validate --strict`.

```bash
# Install directly from GitHub
agy plugin install https://github.com/lex1ng/pstack-harnesses/tree/main/dist/antigravity/pstack

# Update
agy plugin uninstall pstack
agy plugin install https://github.com/lex1ng/pstack-harnesses/tree/main/dist/antigravity/pstack

# Uninstall
agy plugin uninstall pstack

# Validate remotely without installing
agy plugin validate https://github.com/lex1ng/pstack-harnesses/tree/main/dist/antigravity/pstack --strict
```

Invoke skills explicitly with `/poteto-mode`, `/pstack-swarm`, `/interrogate`, `/setup-pstack`, etc.

### Codex

This repository exposes a root Codex marketplace manifest at [`.agents/plugins/marketplace.json`](./.agents/plugins/marketplace.json) pointing to [`dist/codex/plugins/pstack`](./dist/codex/plugins/pstack).

```bash
# Install directly from GitHub
codex plugin marketplace add lex1ng/pstack-harnesses
codex plugin add pstack@pstack-harnesses

# Update
codex plugin marketplace upgrade pstack-harnesses
codex plugin add pstack@pstack-harnesses

# Uninstall
codex plugin remove pstack@pstack-harnesses
codex plugin marketplace remove pstack-harnesses
```

Invoke skills explicitly with `$poteto-mode`, `$interrogate`, `$setup-pstack`, etc. Ensure `[features] multi_agent = true` is set in `~/.codex/config.toml` for parallel subagent workflows.

### Claude Code & Cursor (Upstream)

Cursor and Claude Code are maintained officially in [`cursor/plugins`](https://github.com/cursor/plugins/tree/main/pstack) and are not duplicated here:

- **Cursor**: `/add-plugin pstack`
- **Claude Code**:
  ```bash
  /plugin marketplace add cursor/plugins
  /plugin install pstack@cursor-plugins
  ```
  To update via CLI:
  ```bash
  CLAUDE_CODE_PLUGIN_GIT_TIMEOUT_MS=300000 claude plugin marketplace update cursor-plugins
  claude plugin update pstack@cursor-plugins
  ```

## Skill Activation & Model Configuration

- **Explicit invocation**: Upstream marks 59 of 60 skills with `disable-model-invocation: true` (only `setup-pstack` is auto-invocable). Skills stay hidden from the default prompt catalog until invoked explicitly.
- **Model overrides**: Run `/setup-pstack` (Antigravity) or `$setup-pstack` (Codex) to write per-role model preferences to standalone files read on demand:
  - Antigravity: `~/.gemini/config/pstack-models.md`
  - Codex: `~/.codex/pstack-models.md`

## Architecture

This repository separates **upstream artifact generation (Producer)** from **local harness management (Consumer)**:

```text
.
├── .agents/plugins/marketplace.json   # Root Codex marketplace manifest (generated)
├── .github/workflows/
│   ├── sync-upstream.yml              # Daily scheduled & manual upstream sync
│   └── ci.yml                         # Determinism & sidecar invariant checks
├── adapters/
│   ├── antigravity.md                 # Cursor -> Antigravity tool, agent & model mapping
│   └── codex.md                       # Cursor -> Codex tool, agent & model mapping
├── dist/
│   ├── antigravity/pstack/            # Native Antigravity plugin bundle (generated)
│   ├── codex/plugins/pstack/          # Native Codex plugin bundle (generated)
│   └── build-manifest.json            # Pinned upstream version, commit & build digests
└── scripts/
    ├── upstream.mjs                   # Sparse checkout cache for cursor/plugins/pstack
    ├── build.mjs                      # Deterministic generator, drift guard & link checker
    ├── sync-repo.mjs                  # Producer: fetch upstream -> build -> validate repo
    ├── install-local.mjs              # Consumer: install/refresh local harnesses
    └── manage.mjs                     # Local install, uninstall, status & Codex rollback
```

Key harness adaptations applied during build:

| Harness | Adaptation |
| --- | --- |
| **Antigravity** | Maps `Task` → `invoke_subagent`/`run_workflow`, `AskQuestion` → `ask_question`, todolist → `update_steps`, `/loop` → `schedule`. Renames `swarm` → `pstack-swarm` to preserve Antigravity's built-in `/swarm`. Patches `agents/poteto-agent.md` to use a valid Antigravity model tier (`pro`). Supports cross-vendor panels (`arena`, `interrogate`) via `agy -p --model <slug>`. |
| **Codex** | Maps `Task` → `spawn_agent`/`wait_agent`/`send_input`, todolist → `update_plan`, `environment: "cloud"` → local git worktrees, and role efforts → `reasoning_effort`. Bundles `agents/*.md` for brief-based delegation with zero `SessionStart` hooks. |

## Maintenance & Local Scripts

Clone the repository only if you want to maintain adapters, inspect builds, or manage local installations from disk.

### 1. Repository Sync (Producer)

Fetches only `pstack/` from `https://github.com/cursor/plugins.git` via shallow Git sparse checkout into `.upstream/` (gitignored), runs drift and link validation, and updates `dist/` and `.agents/plugins/marketplace.json`. Does not modify local harness configs.

```bash
npm run sync:repo        # Fetch latest upstream & rebuild artifacts
npm run check            # Verify dist/ matches cached upstream with zero drift
```

[`sync-upstream.yml`](./.github/workflows/sync-upstream.yml) runs `npm run sync:repo` daily at 02:00 UTC and on `workflow_dispatch`, pushing updated artifacts automatically only when all checks pass.

### 2. Local Harness Management (Consumer)

Operates on local `~/.gemini`, `~/.codex`, and `~/.claude` without modifying repository files. Every Codex change creates a timestamped snapshot in `backups/` (gitignored).

```bash
npm run install:local        # Install/refresh local Antigravity, Codex & Claude Code
npm run install:local:fast   # Install/refresh local Antigravity & Codex only
npm run status               # Show versions and cleanliness across all 4 harnesses

npm run uninstall:antigravity
npm run uninstall:codex
npm run uninstall:all

npm run rollback:codex       # Restore Codex config from the latest backup snapshot
```

## License & Attribution

MIT License. See [LICENSE](./LICENSE).

Original `pstack` skills, playbooks, agents, and documentation are © 2026 Lauren Tan ([`cursor/plugins/pstack`](https://github.com/cursor/plugins/tree/main/pstack)), distributed under the MIT License.
