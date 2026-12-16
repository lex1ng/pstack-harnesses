# pstack-harnesses

[![CI](https://github.com/lex1ng/pstack-harnesses/actions/workflows/ci.yml/badge.svg)](https://github.com/lex1ng/pstack-harnesses/actions/workflows/ci.yml)
[![Daily Upstream Sync](https://github.com/lex1ng/pstack-harnesses/actions/workflows/sync-upstream.yml/badge.svg)](https://github.com/lex1ng/pstack-harnesses/actions/workflows/sync-upstream.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

[English](./README.md) | **简体中文**

Cursor 官方 [`pstack`](https://github.com/cursor/plugins/tree/main/pstack) 的 **Antigravity** 与 **Codex** 原生旁路插件分发仓库，每日自动与上游保持同步。

官方 `cursor/plugins` 通过生成式 Harness Adapter 树原生支持 Cursor 与 Claude Code。本仓库沿用同一套架构，将官方 `pstack` 扩展至 Antigravity 与 Codex，不修改上游 skill 正文。

## 设计保证

- **单一真相源**：所有分发产物均从 `cursor/plugins/pstack` 确定性构建生成（[`dist/build-manifest.json`](./dist/build-manifest.json) 记录精确的上游版本与 commit），本仓库仅维护薄适配层（[`adapters/antigravity.md`](./adapters/antigravity.md)、[`adapters/codex.md`](./adapters/codex.md)）。
- **零指令文件污染**：不修改 `~/.gemini/GEMINI.md`、`~/.codex/AGENTS.md`、`~/.claude/CLAUDE.md` 或任何项目规则文件。
- **纯旁路、按需触发**：构建产物包含 `0` hooks 与 `0` 常驻 rules，非 pstack 会话零上下文注入、零行为改变；各平台原生能力（如 Antigravity 内置 `/swarm`）保持完整不受影响。
- **漂移门禁**：`scripts/build.mjs` 自动扫描上游 `pstack/skills/**/*.md` 中引用的所有 Cursor 专有工具、字段、路径和模型前缀，若适配文档缺失映射或存在相对断链则直接构建失败。

## 安装方式

### Antigravity

[`dist/antigravity/pstack`](./dist/antigravity/pstack) 为通过 `agy plugin validate --strict` 的标准 Antigravity 原生插件（60 个 skills、2 个原生 agents：`poteto-agent` 与 `comment-sicko`、0 rules、0 hooks）。

```bash
# 直接从 GitHub 安装
agy plugin install https://github.com/lex1ng/pstack-harnesses/tree/main/dist/antigravity/pstack

# 更新
agy plugin uninstall pstack
agy plugin install https://github.com/lex1ng/pstack-harnesses/tree/main/dist/antigravity/pstack

# 卸载
agy plugin uninstall pstack

# 仅远程校验（不安装）
agy plugin validate https://github.com/lex1ng/pstack-harnesses/tree/main/dist/antigravity/pstack --strict
```

显式调用示例：`/poteto-mode`、`/pstack-swarm`、`/interrogate`、`/setup-pstack`。

### Codex

仓库根目录提供标准 Codex Marketplace 清单 [`.agents/plugins/marketplace.json`](./.agents/plugins/marketplace.json)，指向 [`dist/codex/plugins/pstack`](./dist/codex/plugins/pstack)。

```bash
# 直接从 GitHub 安装
codex plugin marketplace add lex1ng/pstack-harnesses
codex plugin add pstack@pstack-harnesses

# 更新
codex plugin marketplace upgrade pstack-harnesses
codex plugin add pstack@pstack-harnesses

# 卸载
codex plugin remove pstack@pstack-harnesses
codex plugin marketplace remove pstack-harnesses
```

显式调用示例：`$poteto-mode`、`$interrogate`、`$setup-pstack`。并行子代理工作流需在 `~/.codex/config.toml` 中启用 `[features] multi_agent = true`。

### Claude Code 与 Cursor（上游官方）

Cursor 与 Claude Code 由 [`cursor/plugins`](https://github.com/cursor/plugins/tree/main/pstack) 官方原生维护，本仓库不做重复搬运：

- **Cursor**：`/add-plugin pstack`
- **Claude Code**：
  ```bash
  /plugin marketplace add cursor/plugins
  /plugin install pstack@cursor-plugins
  ```
  CLI 更新：
  ```bash
  CLAUDE_CODE_PLUGIN_GIT_TIMEOUT_MS=300000 claude plugin marketplace update cursor-plugins
  claude plugin update pstack@cursor-plugins
  ```

## Skill 触发与模型配置

- **显式调用机制**：上游 60 个 skill 中有 59 个显式声明了 `disable-model-invocation: true`（仅 `setup-pstack` 允许模型自动触发），因此默认不会进入系统提示词目录，需显式点名触发。
- **按角色模型覆写**：运行 `/setup-pstack`（Antigravity）或 `$setup-pstack`（Codex）即可将模型偏好写入独立配置文件，仅在执行 pstack skill 时按需读取：
  - Antigravity：`~/.gemini/config/pstack-models.md`
  - Codex：`~/.codex/pstack-models.md`

## 架构说明

仓库将 **上游同步与产物构建（Producer）** 与 **本机插件管理（Consumer）** 严格分离：

```text
.
├── .agents/plugins/marketplace.json   # 根目录 Codex Marketplace 清单（自动生成）
├── .github/workflows/
│   ├── sync-upstream.yml              # 每日定时及手动上游同步工作流
│   └── ci.yml                         # 确定性构建与旁路不变量 CI 校验
├── adapters/
│   ├── antigravity.md                 # Cursor -> Antigravity 工具、子代理与模型映射
│   └── codex.md                       # Cursor -> Codex 工具、子代理与模型映射
├── dist/
│   ├── antigravity/pstack/            # Antigravity 原生插件产物（自动生成）
│   ├── codex/plugins/pstack/          # Codex 原生插件产物（自动生成）
│   └── build-manifest.json            # 锁定的上游版本、commit 与产物摘要
└── scripts/
    ├── upstream.mjs                   # cursor/plugins/pstack 稀疏检出缓存
    ├── build.mjs                      # 确定性构建器、漂移门禁与断链检查
    ├── sync-repo.mjs                  # Producer：拉取上游 -> 构建 -> 校验仓库产物
    ├── install-local.mjs              # Consumer：安装/刷新本机各 Harness
    └── manage.mjs                     # 本机安装、卸载、状态查看与 Codex 回滚
```

各平台核心适配项：

| 平台 | 构建期适配说明 |
| --- | --- |
| **Antigravity** | 映射 `Task` → `invoke_subagent`/`run_workflow`、`AskQuestion` → `ask_question`、todolist → `update_steps`、`/loop` → `schedule`。将 `swarm` 重命名为 `pstack-swarm` 以避免覆盖内置 `/swarm`。将 `agents/poteto-agent.md` 的模型修正为合法档位（`pro`）。跨厂商对抗面板（`arena`、`interrogate`）支持通过 `agy -p --model <slug>` 调度多厂商模型。 |
| **Codex** | 映射 `Task` → `spawn_agent`/`wait_agent`/`send_input`、todolist → `update_plan`、`environment: "cloud"` → 本地 git worktree、推理等级 → `reasoning_effort`。随插件打包 `agents/*.md` 供子代理指令读取，不注入 `SessionStart` hook。 |

## 仓库维护与本地脚本

仅在需要修改适配器、本地调试构建或通过脚本批量管理本机各端时才需要克隆本仓库。

### 1. 仓库同步（Producer）

通过 Git 浅克隆 + 稀疏检出仅从 `https://github.com/cursor/plugins.git` 拉取 `pstack/` 目录到 `.upstream/`（已 gitignore），执行漂移与断链检查并更新 `dist/` 及 `.agents/plugins/marketplace.json`。不会改动任何本机配置。

```bash
npm run sync:repo        # 拉取最新官方上游并重建仓库产物
npm run check            # 校验 dist/ 与缓存上游完全一致
```

[`sync-upstream.yml`](./.github/workflows/sync-upstream.yml) 每日 UTC 02:00（北京时间 10:00）自动运行，亦支持 `workflow_dispatch` 手动触发；仅在所有门禁通过且存在上游变更时自动提交推送。

### 2. 本机安装管理（Consumer）

仅操作本机 `~/.gemini`、`~/.codex` 与 `~/.claude`，不改动仓库文件。每次操作 Codex 前自动在 `backups/`（已 gitignore）生成时间戳快照。

```bash
npm run install:local        # 安装/刷新本机 Antigravity、Codex 与 Claude Code
npm run install:local:fast   # 仅安装/刷新本机 Antigravity 与 Codex
npm run status               # 查看四端版本与环境洁净状态

npm run uninstall:antigravity
npm run uninstall:codex
npm run uninstall:all

npm run rollback:codex       # 从最近备份快照回滚 Codex 配置
```

## 许可证与致谢

本项目采用 MIT 许可证，详见 [LICENSE](./LICENSE)。

原始 `pstack` skills、playbooks、agents 与文档版权归属 © 2026 Lauren Tan（[`cursor/plugins/pstack`](https://github.com/cursor/plugins/tree/main/pstack)），遵循 MIT 许可证分发。
