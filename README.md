# pstack-harnesses

官方 [`cursor/plugins/pstack`](https://github.com/cursor/plugins/tree/main/pstack) 的 **Antigravity** 与 **Codex** 原生旁路适配仓库（每日自动与官方同步）。

核心原则：
- **唯一真相源**：从官方 `cursor/plugins/pstack` 确定性生成，绝不手改上游 skill 正文，只维护极薄的 Harness Adapter（[adapters/antigravity.md](./adapters/antigravity.md)、[adapters/codex.md](./adapters/codex.md)）。
- **纯旁路、可插拔、可回滚**：
  - 不修改 `~/.gemini/GEMINI.md`、`~/.codex/AGENTS.md`、`~/.claude/CLAUDE.md` 或任何项目规则文件。
  - 不注入强制 `SessionStart` hook，不塞常驻 rules，所有 skill 按需显式触发。
  - Antigravity 内置 `/swarm` 完整保留（pstack 的 `swarm` 在 Antigravity 构建中自动改名为 `pstack-swarm`）。
- **官方维护的端不重复造轮子**：Cursor 与 Claude Code 直接走官方 `cursor/plugins`。

---

## 一、各 Harness 官方原生接入（推荐给所有用户）

无需运行任何自定义脚本，直接用各平台官方原生能力安装：

### 1. Codex（零 clone、官方 Marketplace 直连）

本仓库根目录内置了官方格式的 [.agents/plugins/marketplace.json](./.agents/plugins/marketplace.json)，可直接作为 Codex 远端 Marketplace 安装：

```bash
# 安装
codex plugin marketplace add lex1ng/pstack-harnesses
codex plugin add pstack@pstack-harnesses

# 后续更新到本仓库同步的最新官方版本
codex plugin marketplace upgrade pstack-harnesses
codex plugin add pstack@pstack-harnesses

# 卸载（零残留）
codex plugin remove pstack@pstack-harnesses
codex plugin marketplace remove pstack-harnesses
```

在 Codex 中显式调用：`$poteto-mode`、`$interrogate`、`$setup-pstack` 等。

### 2. Antigravity（零 clone、官方 CLI 直连）

[`dist/antigravity/pstack`](./dist/antigravity/pstack) 是通过 `agy plugin validate --strict` 的标准 Antigravity 原生插件（60 skills + 2 native agents：`poteto-agent` / `comment-sicko`，`0 rules · 0 hooks`）：

```bash
# 直接从 GitHub 远端安装（零 clone、零脚本）
agy plugin install https://github.com/lex1ng/pstack-harnesses/tree/main/dist/antigravity/pstack

# 后续更新到线上最新版
agy plugin uninstall pstack
agy plugin install https://github.com/lex1ng/pstack-harnesses/tree/main/dist/antigravity/pstack

# 卸载（零残留）
agy plugin uninstall pstack

# 仅远程校验（不安装）
agy plugin validate https://github.com/lex1ng/pstack-harnesses/tree/main/dist/antigravity/pstack --strict
```

在 Antigravity 中显式调用：`/poteto-mode`、`/pstack-swarm`、`/interrogate`、`/setup-pstack` 等。

### 3. Claude Code（直接走官方 `cursor/plugins`）

```bash
/plugin marketplace add cursor/plugins
/plugin install pstack@cursor-plugins

# 更新
CLAUDE_CODE_PLUGIN_GIT_TIMEOUT_MS=300000 claude plugin marketplace update cursor-plugins
claude plugin update pstack@cursor-plugins
```

### 4. Cursor（直接走官方）

```bash
/add-plugin pstack
```

---

## 二、本机一键安装 / 更新 / 卸载 / 回滚（Consumer）

如果你本地 clone 了本仓库，可以用脚本把本机 **Antigravity + Codex + Claude Code** 一键安装或更新到最新（纯本机消费，**不会改动仓库代码**）：

```bash
# 同步完仓库或 git pull 后，一键安装/刷新本机 Antigravity + Codex + Claude Code
npm run install:local

# 跳过 Claude Code，仅秒级刷新本机 Antigravity + Codex
npm run install:local:fast

# 查看四端（Cursor / Claude Code / Antigravity / Codex）完整状态
npm run status

# 单端安装 / 拔除（零残留）
npm run install:antigravity
npm run uninstall:antigravity

npm run install:codex
npm run uninstall:codex

# 回滚 Codex 到任意一次安装/迁移前的自动备份快照（存于 gitignored 的 backups/）
npm run rollback:codex
```

---

## 三、仓库同步与自动发布逻辑（Producer / Maintainer）

仓库自身如何保持与官方 `cursor/plugins/pstack` 同步（**只更新仓库产物，绝不碰本机配置**）：

### 1. 自动每日同步（GitHub Actions）

- [.github/workflows/sync-upstream.yml](./.github/workflows/sync-upstream.yml) 每天 UTC 02:00（北京时间 10:00）自动运行，也支持在 GitHub Actions 页面手动触发 `workflow_dispatch`：
  1. 从 `https://github.com/cursor/plugins.git` 做浅克隆 + 稀疏检出（只拉 `pstack/`，不拉 300+ 第三方插件）。
  2. 执行 24 项 Cursor 术语覆盖检测（若官方新增了未适配的 Cursor 工具或模型家族，构建会直接失败报警，绝不静默推送坏包）+ 相对链接断链检测。
  3. 确定性生成 `dist/antigravity/pstack/`、`dist/codex/plugins/pstack/`、根目录 `.agents/plugins/marketplace.json` 和 `dist/build-manifest.json`。
  4. 如有变更且全部校验通过，自动 commit 并 push 到 `main`。
- [.github/workflows/ci.yml](./.github/workflows/ci.yml) 在每次 push / PR 时按 `dist/build-manifest.json` 锁定的上游 commit 验证确定性构建与旁路不变量（0 hooks / 0 rules）。

### 2. 本地手动同步仓库

```bash
# 只拉远端官方 pstack 并更新本仓库产物（不碰本机 ~/.gemini / ~/.codex / ~/.claude）
npm run sync:repo

# 验证当前仓库产物是否与缓存的上游一致
npm run check

# 维护者一条龙：先同步仓库产物，再刷新本机安装
npm run sync:all
npm run sync:all:fast
```

不依赖本机已有 `cursor/plugins` 克隆；如需临时指定本地上游目录，可传 `--upstream /path/to/plugins` 或环境变量 `PSTACK_UPSTREAM_REPO`。
