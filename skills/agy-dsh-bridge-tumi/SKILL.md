---
name: agy-dsh-bridge-tumi
description: Open and drive the Swarm-style visual collaboration dashboard (MCP App) whenever delegating tasks between Google Antigravity and local DeepSeek Harness (DSH) models. Features a built-in EN/ZH UI toggle, animated dual-state pixel avatars (default AGY/DSH + 10 switchable model skins incl. ChatGPT 0%-quota Dragon Girl easter egg), phased plan progress bars, live DSH task windows, and clickable split-pane chat & tool traces.
---

# AGY × DSH Visual Collaboration Dashboard (`agy-dsh-bridge-tumi`)

> **Environment Note:** This skill is designed for **Google Antigravity** with the [`agy-dsh-bridge-tumi`](https://github.com/tumimingxuan/agy-dsh-bridge-tumi) MCP App plugin and a local **DeepSeek Harness (`dsh`)** installation.
>
> Install the full plugin (MCP server + visual dashboard UI + streaming runner) from GitHub first:
> ```bash
> git clone https://github.com/tumimingxuan/agy-dsh-bridge-tumi.git ~/.gemini/config/plugins/agy-dsh-bridge-tumi
> cd ~/.gemini/config/plugins/agy-dsh-bridge-tumi
> npm install && npm run build:ui
> ```

When delegating work from **Antigravity** to local **DeepSeek Harness (DSH)** models, follow these three steps so the user can monitor every stage live:

## 1. Initialize the Plan & Open the Dashboard (立项并开窗)
- Call the plugin's MCP tool `bridge_set_plan` to record `missionId`, title, goal, and structured `phases` + `tasks`, setting Antigravity's avatar state to `planning` or `delegating`.
- Call `open_dsh_bridge` to open or refresh the **DSH 协同面板** MCP App in the right sidebar.

## 2. Delegate via the Streaming Runner (通过流式执行器派活)
Run the bundled `src/runner.mjs` (located under `~/.gemini/config/plugins/agy-dsh-bridge-tumi/src/runner.mjs`, or `~/.gemini/config/plugins/dsh-bridge/src/runner.mjs` for legacy installs):

```bash
node "$HOME/.gemini/config/plugins/agy-dsh-bridge-tumi/src/runner.mjs" \
  --mission '<missionId>' \
  --title '<short-task-title>' \
  --phase '<phaseId>' --task '<taskId>' \
  --permission-mode workspace-write \
  --prompt-file '<promptFile>' --json
```

`runner.mjs` automatically:
- Records Antigravity's prompt and switches avatars to `waiting` ↔ `booting`;
- Parses `dsh --json` stream events (`session`, `status`, `thinking`, `tool_call`, `tool_result`, `text`, `final`) line-by-line to update dual-state pixel animations, live task metrics, and split-pane transcripts;
- Supports concurrent multi-worker swarms via `--worker <id>` and `--worker-label <name>` (automatically switching the dashboard into a multi-worker Swarm grid);
- Supports `--profile`, `--provider`, `--model`, `--reasoning-effort`, `--session-id`, and `DSH_INSTALL_DIR` / `DSH_CMD`.

## 3. Review & Update Status (验收并更新状态)
- Independently verify file edits or run checks after DSH finishes;
- Call `bridge_update_status` to mark the `taskId` as `done` (or `blocked`), update Antigravity's status (`working` / `done` / `idle`), and attach review notes via `note`.
