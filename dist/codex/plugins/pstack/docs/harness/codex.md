# pstack in Codex

pstack skills use Cursor names. In Codex, read this file once per session before following a pstack skill, then map each Cursor name with the tables below. `<pstack>` means the installed pstack plugin directory that holds `skills/`, `agents/`, and `docs/`. If a Cursor field has no row, drop it and say so. Never pass a field or value a Codex tool schema rejects.

Sidecar guarantee: pstack installs strictly as a native Codex plugin without a `SessionStart` hook and never writes to `~/.codex/AGENTS.md` or project `AGENTS.md`. All pstack behavior activates strictly on demand when a pstack skill is invoked.

## Tools

| Cursor | Codex |
| --- | --- |
| `Task` | `spawn_agent` (fan out with multiple `spawn_agent` calls in one turn, wait with `wait_agent`, release finished slots with `close_agent` when exposed). Requires `[features] multi_agent = true` in `~/.codex/config.toml`; without it, fan-out skills degrade to sequential passes except required independent reviews, which remain blocked. |
| `AskQuestion` | Ask in plain text and wait for the user's answer (or use `request_user_input` if exposed by the session). |
| Open a todolist, or copy steps into the todolist tool | `update_plan`. |
| Run another pstack skill (`/name` or "the **name** skill") | Read `<pstack>/skills/<name>/SKILL.md` and follow it. When telling the user to invoke a skill, write `$<name>` or `/<name>`. |
| `/loop` or recurring polling | Codex has no `/loop` slash command. Re-run on cadence during an active turn or use Codex scheduled automations if appropriate; otherwise note the limitation. |
| `Grep`, `Glob`, `Read` | `shell` (`rg`, `find`, `cat`, `sed`). |
| `Edit`, `Write` | `apply_patch` (or `shell` for non-text files). |
| Web search | `web_search`. |

## Subagent fields

| Cursor | Codex |
| --- | --- |
| `subagent_type: generalPurpose` | `spawn_agent` with the default agent type. |
| `poteto-agent`, `comment-sicko` | Codex plugins do not register `.md` custom `subagent_type` names. Dispatch `spawn_agent` whose brief opens with `Read <pstack>/agents/poteto-agent.md and <pstack>/skills/poteto-mode/SKILL.md (plus worker.md) before anything else.` for `poteto-agent`, or `Read <pstack>/agents/comment-sicko.md before anything else.` for `comment-sicko`. |
| `readonly: true` | `spawn_agent` with explicit instruction "do not edit files" (and a read-only sandbox if the tool schema exposes one), then check `git status` afterward. |
| `readonly: false` | Standard `spawn_agent`. |
| `environment: "cloud"` | Isolate parallel writers in separate local git worktrees (one worktree/branch per writer). Codex runs subagents locally. |
| `environment: "local"` | Omit. |
| `cloud_base_branch: <b>` | Create the worker's worktree from `<b>` (or tell the worker to check out `<b>` first). |
| `run_in_background: true` | Omit. `spawn_agent` calls run concurrently by default; collect results with `wait_agent`. |
| `resume` | `send_input` to the existing agent ID while it is still open; otherwise dispatch a fresh `spawn_agent` with the earlier output pasted into its brief. |
| `file_attachments` | List absolute file paths in the brief. |

Capacity note: a thread-limit error from `spawn_agent` is a capacity error, not a rejected model slug. Do not fall back to another model; close a finished agent with `close_agent` first or stop spawning.

## Models

| Cursor | Codex |
| --- | --- |
| `gpt-` (e.g. `gpt-6.3-astra`, `gpt-6.2-sol`, `gpt-6.1-terra`) | Native Codex model slugs. Pass `model` and `reasoning_effort` (`low`, `medium`, `high`, `xhigh`, `max`) on `spawn_agent`. |
| `claude-`, `gemini-`, `grok-` | Not available natively on Codex. Substitute the role's configured Codex model from `~/.codex/pstack-models.md`, or fall back to the Codex defaults below with matching `reasoning_effort`. For diverse panels (`arena`, `interrogate`), use distinct Codex model families (e.g. `astra` + `sol` + `terra`) and note in the verdict that all panelists are single-vendor. |
| `auto` or `inherit-parent` | Omit `model` (and `reasoning_effort` unless explicitly set) so the subagent inherits the parent session. |
| The `pstack-models.mdc` rule, `~/.cursor/rules/pstack-models.mdc` | `~/.codex/pstack-models.md`. Read it on demand when a pstack skill needs model overrides. If the file or role line is missing, use the defaults below. |
| A role value `<slug> @<effort>`, such as `gpt-6.3-astra @xhigh` | Pass `model: "<slug>"` and `reasoning_effort: "<effort>"` to `spawn_agent`. |

## setup-pstack

Follow `skills/setup-pstack/SKILL.md` with these changes:

- **Detect.** Read models with `"visibility": "list"` and their `supported_reasoning_levels` from `~/.codex/models_cache.json` (plus `inherit-parent` and `auto`). Never write a slug not present in the detected list.
- **Defaults (`large` budget).** Pick the highest-priority detected slugs from distinct Codex families when available:
  - `feature, refactoring`, `bug-fix`, `perf-issue`, `hillclimb`, `judgment and prose`: `<top-astra> @xhigh` (e.g. `gpt-6.3-astra @xhigh`)
  - `swarm workers`: `<top-sol> @high` (e.g. `gpt-6.2-sol @high`)
  - `arena runners`, `interrogate reviewers`: `<top-astra> @high, <top-sol> @high, <top-terra> @high` (e.g. `gpt-6.3-astra @high, gpt-6.2-sol @high, gpt-6.1-terra @high`)
  - `arena cross-judge pool`: `<top-astra> @high, <top-terra> @high` (note single-vendor caveat)
  - Under `medium` budget, step each `@effort` down one level (`xhigh -> high`, `high -> medium`); under `small`, step down two levels (`xhigh -> medium`, `high -> low`).
- **Write.** Overwrite `~/.codex/pstack-models.md` with no frontmatter, the comment lines, `# defaults: 3`, `# budget: ...`, and one line per role. **Never** write pstack role lines into `~/.codex/AGENTS.md` or project `AGENTS.md`.

## Paths

| Cursor | Codex |
| --- | --- |
| `.cursor/skills/`, `~/.cursor/skills/` | `.agents/skills/`, `~/.codex/skills/` |
| `~/.cursor/plugins/`, `.cursor-plugin/plugin.json` | `~/.codex/plugins/`, `.codex-plugin/plugin.json` |
| `.cursor/rules/*.mdc`, always-applied rules | Project `AGENTS.md` (and `~/.codex/AGENTS.md` for non-pstack user instructions). Never write pstack model lines into `AGENTS.md`; keep them in `~/.codex/pstack-models.md`. |
| `https://github.com/cursor/plugins/blob/main/pstack/<path>` | `<pstack>/<path>` when that file exists locally. Read the local copy and never fetch it. Give the user the GitHub URL when they need a link. |
| Transcripts in `~/.cursor/projects/<slug>/agent-transcripts/` | `$CODEX_HOME/sessions/` and `$CODEX_HOME/archived_sessions/` (default `~/.codex`). Search only sessions matching the active workspace unless asked otherwise. |

## Cursor-only features

Codex has no Cursor Automations, Bugbot, Cursor cloud agents, or built-in PR tool. When a step needs one, write one line in your reply: `Skipped in Codex: <step>. <reason>.`, then continue to the next step. Do not stop, ask, or retry. If a later step needs an output from the skipped step, leave a named placeholder.

| Cursor | Codex |
| --- | --- |
| Cursor Automations: routines, `update_state` routine calls, `api2.cursor.sh/automations` webhooks, routine wakes, and `SendToUser` secret requests | Skip with the line above. |
| Bugbot | Bugbot comments on a GitHub PR are ordinary review threads; triage them with `gh`. Skip any step that starts, waits for, or configures Bugbot when the PR has no Bugbot check or comment. |
| Cursor cloud agents | `environment: "cloud"` maps to local git worktree isolation as above. Skip steps that require the Cursor cloud dashboard or remote machine itself. |
| A built-in PR tool | Use `gh pr create` or the forge command the step names. That is not a skip, so write no skip line. |
