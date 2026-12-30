# AGY × DSH Visual Collaboration Dashboard (`agy-dsh-bridge-tumi`)

[English](./README.md) | [简体中文](./README.zh-CN.md)

See the [changelog and upgrade notes](./CHANGELOG.md) for task ownership, session recovery, and test instructions.

When multiple workers use the same API session, wait for the current turn to finish before retrying a session-busy error. A truncated run preserves the received text in the error transcript. Retry or explicitly continue from that text. When task IDs are reused across stages, pass both `--phase` and `--task`.

Graceful cancellation returns `130` and timeout returns `124`. The linked task stays blocked. The run card and terminal log display a separate process-tree cleanup result. For `failed` or `unknown`, descendants may still be active. An explicit dispatch starts another run. Rebuild the panel with `npm run build:ui` to pick up the labels. [Windows verification and reason codes](./docs/windows-review.md)

> **Make multi-agent delegation visible.** Most bridges between **Google Antigravity (AGY)** and external agents are invisible pipes. `agy-dsh-bridge-tumi` turns that handoff into a live **Swarm-style MCP App dashboard** supporting **⚡ DeepSeek Harness (DSH)**, **🧬 OpenAI Codex CLI**, and **🔌 OpenAI-compatible APIs** (DeepSeek, OpenRouter, SiliconFlow, Ollama, LM Studio, etc.) — complete with animated dual-state pixel avatars, 10+ model skins, phased plan progress bars, one-click Demo mode, and clickable split-pane chat & tool traces.

![DSH Bridge Live Dashboard Preview](./assets/preview.jpg)

## Highlights

- **Animated Dual-State Pixel Avatars & Live Signal Link**
  - Both Antigravity and DSH display idle/sleeping (`ZZ`) vs. working (3-frame sprite sheet) pixel animations with color-coded status rings across planning, delegating, waiting, thinking, tool calls, streaming, reviewing, done, and error states (respects `prefers-reduced-motion`).
  - **Built-in Default + 10 Model Skins (with Quota Easter Egg)**: Defaults to the classic DSH Big Fish avatar (including for DeepSeek models) and automatically matches or lets you manually switch between **ChatGPT**, **🐉 ChatGPT Dragon Girl (0% Quota / "Aba-Aba" mode)**, **Claude**, **Gemini**, **GLM**, **Grok**, **Hunyuan**, **Kimi**, **MiniMax**, and **Qwen**. When ChatGPT quota hits `0%`, Auto mode automatically switches from normal ChatGPT to Dragon Girl!
  - Supports multi-worker concurrent Swarm grid views with clean model naming and auto-follow for the latest mission.
- **Multi-Engine Runner (`--engine dsh | codex | api`)**
  - **⚡ DSH**: Streams `dsh --json` events line-by-line with cross-process mission state locks for safe 8+ worker swarms.
  - **🧬 OpenAI Codex CLI**: Auto-detects `codex` CLI or Codex Desktop (`codex exec --json` / `codex exec resume --json`) so Antigravity and Codex can collaborate and review side-by-side inside the same live dashboard.
  - **🔌 OpenAI-Compatible API**: Streams SSE `/chat/completions` (reasoning + content + usage) from DeepSeek, OpenAI, OpenRouter, SiliconFlow, Ollama, or LM Studio with local multi-turn `--session-id` persistence and automatic secret redaction.
- **One-Click Demo Mode (`🎬`)**
  - Click `🎬` in the top bar to load a zero-account multi-engine Swarm showcase (DSH + Codex + API) immediately.
- **Built-in `EN / 中` Bilingual UI Toggle & `📌 / 🔄` Mission Pinning**
  - Automatically detects your system/host language on first open and provides a one-click **`EN / 中`** switch plus **`📌 / 🔄`** pin/auto-follow toggle right in the top bar (persisted locally).
- **Phased Plan Progress Bar**
  - Visualizes weighted multi-phase progress with collapsible phase cards and one-click jump to the linked DSH conversation trace.
- **Real-Time DSH Streaming Task Window**
  - Powered by `src/runner.mjs`, streaming `dsh --json` events line-by-line to display elapsed time, tool call counts, token usage, and the latest execution actions.
- **Responsive Split-Pane Conversation & Tool Trace Viewer**
  - Click any task card, avatar, or the top bar to open a 46:54 split-pane view (automatically adapts to full-width with a back button in narrow sidebars).
  - Filter by `All / Chat Only / Tool Trace`, search by keyword, inspect collapsible reasoning/tool blocks, and send quick follow-ups.
- **Built-in Quota Capsule**
  - Click `⚡` in the top bar to check local DSH ChatGPT 5-hour and 7-day remaining quota on demand.

## Installation & Usage

### 1. Prerequisites
- **Google Antigravity** (with MCP Apps support)
- **Node.js 20+**
- At least one backend engine (or use the built-in **`🎬` Demo Mode** with no account required):
  - **DeepSeek Harness (`dsh`)** CLI, **or**
  - **Official OpenAI Codex CLI / Codex Desktop** (`codex exec --json`), **or**
  - Any **OpenAI-compatible API** endpoint (DeepSeek, OpenRouter, Ollama, LM Studio, etc.)

### Multi-Engine Quick Examples

```bash
# 1) DSH engine (default)
node "$HOME/.gemini/config/plugins/agy-dsh-bridge-tumi/src/runner.mjs" \
  --engine dsh --mission "$MISSION_ID" --worker dev \
  --provider "$PROVIDER" --model "$MODEL" --permission-mode read-only \
  --prompt "Inspect src/store.mjs" --json

# 2) Official OpenAI Codex CLI engine (auto-detects CLI or Codex Desktop)
node "$HOME/.gemini/config/plugins/agy-dsh-bridge-tumi/src/runner.mjs" \
  --engine codex --mission "$MISSION_ID" --worker reviewer \
  --model gpt-5.4-codex --permission-mode read-only \
  --prompt "Audit concurrency locks" --json

# 3) Universal OpenAI-compatible API engine (DeepSeek / OpenRouter / Ollama / LM Studio)
node "$HOME/.gemini/config/plugins/agy-dsh-bridge-tumi/src/runner.mjs" \
  --engine api --mission "$MISSION_ID" --worker writer \
  --connection default --prompt "Summarize today's commits" --json
```

### 2. Install into Antigravity Plugins

**macOS / Linux (Bash / Zsh):**
```bash
git clone https://github.com/tumimingxuan/agy-dsh-bridge-tumi.git ~/.gemini/config/plugins/agy-dsh-bridge-tumi
cd ~/.gemini/config/plugins/agy-dsh-bridge-tumi
npm ci
npm run build:ui
```

**Windows (PowerShell):**
```powershell
git clone https://github.com/tumimingxuan/agy-dsh-bridge-tumi.git "$HOME\.gemini\config\plugins\agy-dsh-bridge-tumi"
Set-Location "$HOME\.gemini\config\plugins\agy-dsh-bridge-tumi"
npm ci
npm run build:ui
```

> **Migrating from legacy `dsh-bridge`:** If you previously installed under `~/.gemini/config/plugins/dsh-bridge`, copy your existing `data/` directory into `~/.gemini/config/plugins/agy-dsh-bridge-tumi/data/` before removing the old folder so mission history is preserved.

Antigravity automatically discovers the plugin once installed. Open **DSH 协同面板** from the right sidebar `+` menu (or let the bundled skill `agy-dsh-bridge-tumi` open and drive it automatically whenever you delegate work to DSH).

> **Note on Model Skins:** Built-in skins (including MiniMax, Hunyuan, Claude, ChatGPT, etc.) are visual avatars mapped to whatever models you already configured in your local DSH setup; this plugin does not include third-party API keys or hosted billing.

### Connection settings

1. After installing and building, run `npm run connections` in an interactive terminal in the plugin folder. Keep it open while configuring.
2. In the dashboard, choose **Connections** and a tab, then click **Open local settings**. If the host blocks the link, open `http://127.0.0.1:47841/` in a local browser. Enter the session code shown in the terminal. Closing the dashboard drawer returns to the same mission and conversation. Press **Ctrl+C** in the terminal to end the settings session.
3. DSH uses explicit provider and model IDs. Enter plugin provider IDs as configured by DSH. Codex can follow its own model configuration or use an explicit model and reasoning effort. Use **Rescan** for CLI installation and version information. The local scan reports Codex sign-in as unknown because the Bridge does not inspect saved authentication. To choose a trusted Codex binary, run `npm run connections -- --select-codex` in an interactive terminal. The Codex tab can restore autodetection.
4. For API connections, choose a preset or enter your provider ID and address. Use **Fetch models** or enter a model manually. **Save only** changes the saved entry. **Save and select** and **Make default** set the default for the engine. AGY explicitly chooses a saved ID or `--connection default` for each new dispatch. Deleting a default clears that selection.
5. **Test current configuration** sends one fixed short request to the API address and may incur charges. The target and model are shown before the click. The probe has an approximately 20-second deadline, an output budget and a Cancel button. It runs independently of tasks, usage counters and session history. Cancel only confirms that the local request stopped. The provider may already have accepted or billed it. A model list or local check alone does not establish inference success. For CLI probes, turn on **Probe with a dedicated official API key**, select an explicit model, and save the key for that connection. DSH `0.4.0-rc.2` accepts the reviewed `deepseek-official` headless bundle and the `deepseek-flash` or `deepseek-v4-pro` model IDs. Codex CLI `0.180.0` uses the bundled model picker and the OpenAI Responses endpoint. The protected window shows the destination and charge notice before you click. An unsupported CLI version, DSH profile or plugin route, a managed or unverifiable Codex environment, or a native sign-in route provides local checks with a reason. Restart settings or use **Rescan** after selecting a supported installation.

The CLI probe launches the selected CLI on a private scratch workspace and home. Its one-use loopback relay rebuilds the provider request from the fixed short prompt and selected model and accepts only a short plain-text acknowledgment. The CLI sees an ephemeral relay ticket. The backend alone sends the separately bound key to the official destination. A pass requires the provider reply and terminal CLI completion. This checks the dedicated provider route. ChatGPT, Desktop and plugin sign-ins are separate, and formal AGY tasks keep their configured CLI credentials and permission policy.

For authenticated API connections, enter the key in the protected local window. Windows CurrentUser DPAPI encrypts it with a binding to the connection ID, provider and normalized endpoint. Bridge stores settings in `%LOCALAPPDATA%/agy-dsh-bridge/connections` on Windows, and under `$XDG_CONFIG_HOME` or `~/.config` on other platforms. Session codes stay in memory and the terminal. The window only shows whether an API key is configured after save. Authenticated saves fail safely when DPAPI is unavailable. Explicit anonymous loopback remains available. Moving an encrypted configuration to another user or machine can require re-entering keys.

A changed provider or address requires a new binding. Remote services require HTTPS, and HTTP requires explicit loopback selection. Addresses cannot include embedded credentials, queries or fragments. Redirects are rejected. Anonymous loopback requests omit authorization. The protected loopback server checks its host, the browser origin and the session code. MCP tools expose dashboard functions, with no settings mutation or probe capability. Keep the settings terminal and session code private.

A key typed into an open draft stays in that settings page's memory for up to ten minutes. You can test it or fetch models, choose a model, and then **Save only** or **Save and select**. Testing, cancellation and a failed request leave the key available for the same draft without showing it again. Changing the binding, discarding or forgetting it, saving successfully, or leaving the page clears the draft key. When an edited key has been cleared, enter it again or explicitly discard the edits to return to the saved key. See the [draft credential verification](./docs/round4-draft-verification.md).

**Migrating 1.1.x API dispatches.** Create an API connection locally, set its key again, and change AGY's runner arguments to `--engine api --connection <id>` or `--connection default` with `--engine api`. The old `--api-key`, `--api-key-env` and implicit API URL/key environment fallbacks are retired. Explicit `--base-url` and `--model` remain available for anonymous loopback. The runner scopes new API history to the chosen connection revision, address and model. Existing mission records remain readable. Previously saved CLI entries can still dispatch as before. Enable the dedicated route separately to probe them. The old `--codex-cmd` argument is replaced by the interactive local selector. Explicit DSH and Codex model arguments remain supported. Default read-only permissions are unchanged.

See the [round-four verification record](./docs/round4-cli-verification.md) for commands, screenshots and limits.

### 3. Optional Environment Variables

| Variable | Description | Default |
| --- | --- | --- |
| `DSH_INSTALL_DIR` | Local DeepSeek Harness installation root | Auto-detected from common locations or `PATH` |
| `DSH_CMD` | Custom `dsh` executable path | `dsh` |
| `DSH_PROFILES_ROOT` | Custom `.dsh/profiles` directory | `~/.dsh/profiles` |
| `DSH_BRIDGE_DATA_DIR` | Storage directory for mission state & JSONL logs | `<plugin-root>/data/` (gitignored) |

### 4. Customizing Pixel Avatars

Replace the transparent PNGs under `src/ui/assets/` (or add `<model>-waiting.png` and `<model>-working-sheet.png` inside `src/ui/assets/models/`), then rebuild:

```bash
npm run build:ui
```

- `*-waiting.png`: `128×128` idle/sleeping sprite
- `*-working-sheet.png`: `384×128` 3-frame horizontal sprite sheet (250ms/frame)

## Local Privacy & Safety

- Mission plans, prompts, tool previews, and DSH `sessionId` values are stored locally under `data/` (ignored by `.gitignore`, never uploaded).
- Delete `data/` anytime to clear history.
- `src/runner.mjs` runs with `--permission-mode read-only` by default; pass `--permission-mode workspace-write` explicitly when code edits are needed.

## Project Layout

| Path | Role |
| :--- | :--- |
| `plugin.json` / `mcp_config.json` | Antigravity plugin manifest & MCP server configuration |
| `src/server.mjs` | MCP App stdio server (`open_dsh_bridge`, `bridge_set_plan`, `bridge_update_status`, `bridge_get_summary`) |
| `src/runner.mjs` | Streaming `dsh --json` bridge runner with real-time event parsing & multi-worker concurrency |
| `src/store.mjs` | Atomic local JSON/JSONL state store |
| `src/ui/` | Single-file compiled dashboard UI, pixel sprite sheets, progress bar & split-pane log viewer |
| `skills/agy-dsh-bridge-tumi/` | Agent skill (`SKILL.md`) teaching Antigravity how to open and drive the dashboard |

## Local Verification

```bash
npm run build:ui
npm test
```

## License

[MIT](./LICENSE)
