# pstack in Antigravity

pstack skills use Cursor names. In Antigravity, read this file once per session before following a pstack skill, then map each Cursor name with the tables below. `<pstack>` means the installed pstack plugin directory that holds `skills/`, `agents/`, and `docs/`. If a Cursor field has no row, drop it and say so. Never pass a field or value an Antigravity tool schema rejects.

Sidecar guarantee: pstack never modifies Antigravity native logic, built-in plugins (including built-in `/swarm`), `~/.gemini/GEMINI.md`, or project `GEMINI.md` / `AGENTS.md`. All pstack behavior activates strictly on demand when a pstack skill is invoked.

## Tools

| Cursor | Antigravity |
| --- | --- |
| `Task` | `invoke_subagent` for single or small sets of delegates. Use `run_workflow` (`parallel()` / `pipeline()`) when orchestrating large structured fan-outs or multi-stage pipelines. |
| `AskQuestion` | `ask_question`. In non-interactive `-p` mode it is absent, so ask in plain text. |
| Open a todolist, or copy steps into the todolist tool | `update_steps` for 3–12 ordered steps. For 1–2 steps or `-p` mode, keep the list in your reply and update it at each phase. |
| Run another pstack skill (`/name` or "the **name** skill") | `read_file` `<pstack>/skills/<name>/SKILL.md` and follow it. Exception: `the **swarm** skill` or `/swarm` maps to `<pstack>/skills/pstack-swarm/SKILL.md` (renamed to avoid shadowing Antigravity's built-in `/swarm` plugin). Never call the native `swarm` tool unless the user explicitly invoked `/swarm`. |
| `/loop` or recurring polling | `schedule` (one-shot timer or cron). Never use shell `sleep` as a timer. |
| `Grep`, `Glob` | `run_command` with `rg` / `find` (or workspace search tools if exposed in the session). |
| `Read`, `Edit`, `Write` | `read_file`, `edit_file`, `write_file`. |

## Subagent fields

| Cursor | Antigravity |
| --- | --- |
| `subagent_type: generalPurpose` | `TypeName: "self"` |
| `poteto-agent`, `comment-sicko` | `TypeName: "poteto-agent"`, `TypeName: "comment-sicko"` (native plugin subagents bundled with this plugin). |
| `readonly: true` | `TypeName: "research"` (built-in read-only sandbox with no network access). When a read-only check needs shell execution or network access (for example running tests or `gh`), use `TypeName: "self"`, tell it "do not edit files", and check `git status` afterward. |
| `readonly: false` | `TypeName: "self"` (or `TypeName: "poteto-agent"` inside playbook steps). |
| `environment: "cloud"` | `Workspace: "share"` (parallel writers sharing repo storage) or `Workspace: "branch"` (isolated clone). Integrate or collect edits before killing the subagent. |
| `environment: "local"` | `Workspace: "inherit"`. |
| `cloud_base_branch: <b>` | Tell the subagent to check out `<b>` first in its isolated workspace. |
| `run_in_background: true` | Omit. `invoke_subagent` runs asynchronously by default and wakes you reactively; do not poll. |
| `resume` | `send_message` using the subagent's returned `conversationId` instead of launching a new subagent. |
| `file_attachments` | List absolute file paths in `Prompt`. |

## Models

Antigravity has two execution layers with different model controls:

1. **Native subagents (`invoke_subagent` / `run_workflow`)** accept only model tiers: `"inherit"`, `"pro"`, `"flash"`, `"flash_lite"`. Never pass a Cursor slug (such as `claude-opus-5-5-xhigh-fast` or `gemini-4-neon-xhigh`) to `invoke_subagent`'s `Model` field.
2. **Cross-vendor panels (`arena runners`, `arena cross-judge pool`, `interrogate reviewers`)** can run true multi-vendor slugs via headless `agy -p --model <slug>` in `run_command` (for example `gemini-4-neon-xhigh` alongside `claude-opus-5-5-high`, both available in `agy models`).

| Cursor | Antigravity |
| --- | --- |
| `claude-` (e.g. `claude-opus-5-5-xhigh-fast`, `claude-opus-5-5-high-fast`, `claude-fable-5-2-high`) | For `invoke_subagent`: `Model: "pro"` (xhigh/high) or `"inherit"`. For cross-vendor panels via `agy -p`: map `claude-opus-5-5-*` to the matching `claude-opus-5-5-high` / `medium` / `low` slug from `agy models` (drop `-fast`); `claude-fable-*` is not listed in `agy models`, so substitute `claude-opus-5-5-high` or `claude-sonnet-5-5-high` and say so. |
| `gemini-` (e.g. `gemini-4-neon-xhigh`) | For `invoke_subagent`: `Model: "pro"` or `"inherit"`. For cross-vendor panels via `agy -p`: pass the exact `agy models` slug (e.g. `gemini-4-neon-xhigh`, `gemini-4-neon-high`, `gemini-4-hydrogen-xhigh`). |
| `grok-`, `gpt-` | Not available in Antigravity. Map to `Model: "pro"` / `"inherit"` (or drop from cross-vendor panel) and say so. |
| `auto` or `inherit-parent` | `Model: "inherit"`. |
| The `pstack-models.mdc` rule, `~/.cursor/rules/pstack-models.mdc` | `~/.gemini/config/pstack-models.md`. Antigravity does **not** inject this file globally into non-pstack sessions; read it on demand when a pstack skill needs model overrides. If the file or role line is missing, use the defaults below. |

### Cross-vendor panel execution (`arena`, `interrogate`)

When a panel role (`arena runners`, `arena cross-judge pool`, `interrogate reviewers`) lists concrete slugs from distinct vendors (for example `gemini-4-neon-xhigh, claude-opus-5-5-high`):

1. Create each candidate/adversary's isolated git worktree or output directory first.
2. Launch each panelist in parallel via `run_command` calling `agy -p --model <slug> --mode accept-edits` (or read-only prompt for judges/reviewers) inside that worktree, capturing its stdout/report file. Pass `--dangerously-skip-permissions` only when the parent session is already running unattended/non-interactively or approved by the user; otherwise prefer native `invoke_subagent`.
3. If `agy -p` fails, is blocked by permissions, or the panel entry is a tier (`inherit`, `pro`, `flash`, `flash_lite`) or `auto`/`inherit-parent`, fall back cleanly to native `invoke_subagent` (`Workspace: "share"` or `"branch"`, `Model: "pro"` or `"inherit"`) and state in the verdict that the panel ran single-vendor.

## setup-pstack

Follow `skills/setup-pstack/SKILL.md` with these changes:

- **Detect.** Run `agy models` to enumerate exact model slugs available for cross-vendor panels (`agy -p --model <slug>`). The native subagent tiers (`inherit`, `pro`, `flash`, `flash_lite`) are always valid for `invoke_subagent`.
- **Defaults (`large` budget).**
  - `feature, refactoring`, `bug-fix`, `perf-issue`, `hillclimb`, `judgment and prose`: `pro`
  - `swarm workers`: `inherit` (or `flash` for routine mechanical fan-outs)
  - `arena runners`: `gemini-4-neon-xhigh, claude-opus-5-5-high`
  - `arena cross-judge pool`: `claude-opus-5-5-high, gemini-4-neon-xhigh`
  - `interrogate reviewers`: `gemini-4-neon-xhigh, claude-opus-5-5-high`
  - Under `medium` budget, step concrete panel slugs down one level (`xhigh -> high`, `high -> medium`) and map `swarm workers` to `flash`. Under `small`, step down two levels and map code roles to `inherit` / `flash`.
- **Write.** Overwrite `~/.gemini/config/pstack-models.md` with no frontmatter, the comment lines, `# defaults: 3`, `# budget: ...`, and one line per role. **Never** write pstack role lines into `~/.gemini/GEMINI.md`, project `GEMINI.md`, or `AGENTS.md`.

## Paths

| Cursor | Antigravity |
| --- | --- |
| `.cursor/skills/`, `~/.cursor/skills/` | `.agents/skills/`, `~/.gemini/config/skills/` |
| `~/.cursor/plugins/`, `.cursor-plugin/plugin.json` | `~/.gemini/config/plugins/`, `plugin.json` |
| `.cursor/rules/*.mdc`, always-applied rules | `GEMINI.md` or `AGENTS.md` for project-specific rules. Never put pstack model choices there (use `~/.gemini/config/pstack-models.md`). |
| `https://github.com/cursor/plugins/blob/main/pstack/<path>` | `<pstack>/<path>` when that file exists locally. Read the local copy and never fetch it. Give the user the GitHub URL when they need a link. |
| Transcripts in `~/.cursor/projects/<slug>/agent-transcripts/` | `~/.gemini/antigravity-cli/brain/<conversation-id>/.system_generated/logs/transcript.jsonl` (and `transcript_full.jsonl`; Antigravity 2.0 and IDE use `~/.gemini/antigravity/` and `~/.gemini/antigravity-ide/`). Read only conversations relevant to the active workspace. |

## Cursor-only features

Antigravity has no Cursor Automations, Bugbot, Cursor cloud agents, or built-in PR tool. When a step needs one, write one line in your reply: `Skipped in Antigravity: <step>. <reason>.`, then continue to the next step. Do not stop, ask, or retry. If a later step needs an output from the skipped step, leave a named placeholder.

| Cursor | Antigravity |
| --- | --- |
| Cursor Automations: routines, `update_state` routine calls, `api2.cursor.sh/automations` webhooks, routine wakes, and `SendToUser` secret requests | Skip with the line above. |
| Bugbot | Bugbot comments on a GitHub PR are ordinary review threads; triage them with `gh`. Skip any step that starts, waits for, or configures Bugbot when the PR has no Bugbot check or comment. |
| Cursor cloud agents | `environment: "cloud"` maps to `Workspace: "share"` or `"branch"` as above. Skip steps that require the Cursor cloud dashboard or remote machine itself. |
| A built-in PR tool | Use `gh pr create` or the forge command the step names. That is not a skip, so write no skip line. |
