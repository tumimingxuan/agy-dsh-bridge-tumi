---
name: agy-dsh-bridge-tumi
description: Open and drive the Swarm-style visual collaboration dashboard (MCP App) whenever delegating tasks from Google Antigravity to DeepSeek Harness (DSH), OpenAI Codex CLI, or OpenAI-compatible API models. Features multi-engine streaming (--engine dsh|codex|api), built-in EN/ZH toggle, pin/auto-follow switch, one-click Demo mode, animated dual-state pixel avatars (10 skins incl. ChatGPT 0%-quota Dragon Girl easter egg), phased plan progress bars, and clickable split-pane chat & tool traces.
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

## 1. Confirm Model, Initialize Plan & Open Dashboard (确认模型、立项并开窗)
- Prefer the user's saved dashboard default via `--connection default` (configured directly inside the panel's **Connections** drawer for DSH, Codex, or API, which also persists the default **Work Mode**: `read-only` / `workspace-write` / `danger-full-access`), or confirm an explicitly configured `PROVIDER` and `MODEL` before dispatching.
- Call the plugin's MCP tool `bridge_set_plan` to record the mission title, goal, and structured `phases` + `tasks`, setting Antigravity's avatar state to `planning` or `delegating`. Keep the returned `MISSION_ID` and pass it explicitly to subsequent runner and status calls.
- Call `open_dsh_bridge` with `missionId: "$MISSION_ID"` to open or refresh the **DSH Bridge Monitor** MCP App in the right sidebar.

## 2. Delegate via the Streaming Runner (通过流式执行器派活)
Run the bundled `src/runner.mjs` (located under `~/.gemini/config/plugins/agy-dsh-bridge-tumi/src/runner.mjs`, or `~/.gemini/config/plugins/dsh-bridge/src/runner.mjs` for legacy installs). Using `--connection default` automatically applies the saved profile and Work Mode from the in-panel Connections drawer (defaults to `read-only`; pass `--permission-mode workspace-write` explicitly only when file edits are required):

```bash
# DSH engine (using saved panel default; explicit read-only for review/audit tasks)
node "$HOME/.gemini/config/plugins/agy-dsh-bridge-tumi/src/runner.mjs" \
  --engine dsh --mission "$MISSION_ID" --title "$TASK_TITLE" \
  --phase "$PHASE_ID" --task "$TASK_ID" \
  --connection default --permission-mode read-only \
  --prompt-file "$PROMPT_FILE" --json

# Official OpenAI Codex CLI engine (auto-detects CLI or Codex Desktop)
node "$HOME/.gemini/config/plugins/agy-dsh-bridge-tumi/src/runner.mjs" \
  --engine codex --mission "$MISSION_ID" --worker reviewer \
  --phase "$PHASE_ID" --task "$TASK_ID" \
  --connection default --permission-mode read-only \
  --prompt-file "$PROMPT_FILE" --json

# Universal OpenAI-compatible API engine (DeepSeek / OpenRouter / SiliconFlow / Ollama / LM Studio)
node "$HOME/.gemini/config/plugins/agy-dsh-bridge-tumi/src/runner.mjs" \
  --engine api --mission "$MISSION_ID" --worker api-helper \
  --connection default --prompt-file "$PROMPT_FILE" --json
```

All credentials, model lists, Work Mode preferences, and live read-only CLI/API probes are managed directly by the user inside the dashboard's **Connections** drawer via the app-only MCP tool `bridge_connections_action` (strictly invisible to the LLM). Keep secrets out of conversation, MCP arguments, environment fallbacks, and runner commands.

For WorkBuddy, select the existing DSH provider and model. For Codex, use the isolated CLI default or an explicit model and effort with the signed-in ChatGPT account. In protected local settings, select **Test current route**, review quota and client behavior, and explicitly confirm once. Bridge dispatches one short turn using the existing CLI sign-in. Check the result, Bridge dispatch count and cleanup evidence before reporting. Only trusted provider identity, a valid terminal and the short reply can prove a live route. Keep simulation, unverified identity, and dedicated official key results separate. [Current route settings](../../docs/current-route-probe.md)

在受保护的本机设置页选择已启用的 WorkBuddy 地区与模型，或 Codex 的默认或指定模型与推理强度。阅读额度、插件重发和 CLI 内建行为提示后明确确认一次。预检受阻时显示「未发出请求」。账号路线无需独立密钥。模拟、身份未核实、独立官方密钥和 API 分开报告。没有可信路由证据时不要报告真实路线已核实，也不要补发。

`runner.mjs` automatically:
- Records Antigravity's prompt and switches avatars to `waiting` ↔ `booting`;
- Parses `dsh --json` stream events (`session`, `status`, `thinking`, `tool_call`, `tool_result`, `text`, `final`, `error`) line-by-line to update dual-state pixel animations, live task metrics, and split-pane transcripts;
- Supports concurrent multi-worker swarms via `--worker <id>` and `--worker-label <name>` (protected by cross-process mission state locks; automatically switches the dashboard into a multi-worker Swarm grid);
- Supports `--profile`, `--provider`, `--model` (or `provider::model`), `--reasoning-effort`, `--session-id`, `--timeout`, and `DSH_INSTALL_DIR` / `DSH_CMD`.

## 3. Review & Update Status (验收并更新状态)
- For cancellation (`130`) or timeout (`124`), keep the linked task blocked. Read `cleanup.status` and `cleanup.reason` in the run or terminal log before reporting process-tree cleanup. `failed` or `unknown` means descendants may still be active. A new attempt requires an explicit dispatch.
- Independently verify file edits or run checks after DSH finishes;
- Call `bridge_update_status` with the explicit `missionId`, `phaseId`, and `taskId` to mark the task as `done` (or `blocked` / `pending`), update Antigravity's status (`working` / `done` / `idle`), and attach review notes via `note`.
