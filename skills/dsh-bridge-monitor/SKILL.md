---
name: dsh-bridge-monitor
description: >-
  Open and drive the Swarm-style DSH 协同面板 (MCP App) whenever delegating work
  between Antigravity and local DeepSeek Harness (DSH) models. Use to show phased
  plan progress, live Antigravity/DSH avatar status changes, DSH active task
  windows, and clickable split-pane conversation logs.
---

# DSH 协同面板（Swarm 风格实时监控）

当你在 Antigravity 中遥控本地 DeepSeek Harness (DSH) 里的模型时，遵循以下三步让用户实时看到全过程：

## 1. 立项并开窗
- 调用 MCP 工具 `dsh-bridge_monitor / bridge_set_plan` 写入本次任务的 `missionId`、标题、一句话目标和分段计划（`phases` + `tasks`），并将 Antigravity 头像置为 `planning` 或 `delegating`。
- 调用 MCP 工具 `dsh-bridge_monitor / open_dsh_bridge` 自动在右侧边栏打开/刷新「DSH 协同面板」。

## 2. 通过流式执行器给 DSH 派活（自动实时推送进度）
使用插件自带的 `src/runner.mjs`（默认位于 `~/.gemini/config/plugins/dsh-bridge/src/runner.mjs`，需允许访问本机 `.dsh` 配置与网络）：

```powershell
node "$HOME/.gemini/config/plugins/dsh-bridge/src/runner.mjs" `
  --mission '<missionId>' `
  --title '<简短任务标题>' `
  --phase '<phaseId>' --task '<taskId>' `
  --permission-mode workspace-write `
  --prompt-file '<promptFile>' --json
```

`runner.mjs` 会自动：
- 立即记录 Antigravity 发出的任务指令，并将双头像切为 `waiting` ↔ `booting`；
- 逐行解析 `dsh --json` 的 `session`、`status`、`thinking`、`tool_call`、`tool_result`、`text`、`final` 实时事件，持续刷新双端动态像素头像、任务窗口进度和完整对话记录；
- 支持 `--worker <id>`、`--worker-label <name>` 同时并发启动多个独立 DSH 对话（各自独立落盘，面板自动切为带「All」总览头的 Swarm 网格阵与多频道分栏）；
- 支持 `--profile`、`--provider`、`--model`、`--reasoning-effort`、`--session-id`（多轮续聊）以及环境变量 `DSH_INSTALL_DIR` / `DSH_CMD`。

## 3. 验收并更新状态
- DSH 返回后，独立检查文件改动或跑验证命令；
- 调用 `bridge_update_status` 把对应 `taskId` 标记为 `done`（或 `blocked`），更新 Antigravity 头像状态（`working` / `done` / `idle`），并可通过 `note` 参数把验收结论写入分栏对话流。
