# AGY × DSH Visual Collaboration Dashboard (`agy-dsh-bridge-tumi`)

[English](./README.md) | [简体中文](./README.zh-CN.md)

See the [changelog and upgrade notes](./CHANGELOG.md) for task ownership, session recovery, and test instructions.

When multiple workers use the same API session, wait for the current turn to finish before retrying a session-busy error. A truncated run preserves the received text in the error transcript. Retry or explicitly continue from that text. When task IDs are reused across stages, pass both `--phase` and `--task`.

Graceful cancellation returns `130` and timeout returns `124`. The linked task stays blocked. The run card and terminal log display a separate process-tree cleanup result. For `failed` or `unknown`, descendants may still be active. An explicit dispatch starts another run. Rebuild the panel with `npm run build:ui` to pick up the labels. [Windows verification and reason codes](./docs/windows-review.md)

> **Make multi-agent delegation visible.** Most bridges between **Google Antigravity (AGY)** and external agents are invisible pipes. `agy-dsh-bridge-tumi` turns that handoff into a live **Swarm-style MCP App dashboard** supporting **⚡ DeepSeek Harness (DSH)**, **🧬 OpenAI Codex CLI**, and **🔌 OpenAI-compatible APIs** (DeepSeek, OpenRouter, SiliconFlow, Ollama, LM Studio, etc.) — complete with animated dual-state pixel avatars, 10+ model skins, phased plan progress bars, one-click Demo mode, and clickable split-pane chat & tool traces.

![DSH Bridge Live Dashboard Preview](./assets/preview-v132-swarm.jpg)

## Highlights

- **In-Panel Subagent & Connections Workbench (Zero Terminal Needed · v1.3.x)**
  - Click **Connections (`连接设置`)** right in the dashboard top bar to configure **⚡ DSH**, **🧬 Codex CLI**, and **🔌 OpenAI-compatible APIs** directly inside the MCP App — no terminal or session code required (the standalone `npm run connections` browser console remains available as an optional fallback).
  - **Automatic Local Model Discovery (Metadata-Only UI Exposure)**: Automatically reads configured local DSH models (Desktop active default, WorkBuddy CN/Intl enabled & full catalog, custom desktop `llm-pi-ai` providers, `deepseek-account` & `deepseek-official`) and local Codex CLI models (`~/.codex/models_cache.json` + `config.toml`), displaying quick-switch chips and model counts with bounded 4 MiB file caps. Catalog discovery never returns secrets to the UI, LLM, or logs; when dispatching a custom desktop `llm-pi-ai` provider, only that single selected provider subsection is written to a `0600` temporary overlay cleaned up on exit.
  - **13 One-Click API Presets & Local DPAPI Encryption**: Includes presets for DeepSeek, OpenAI, OpenRouter, SiliconFlow, DashScope Qwen, Zhipu GLM, Kimi, MiniMax, xAI Grok, Google Gemini OpenAI-compatible, Local Ollama, LM Studio, and Custom, with live `/chat/completions` endpoint preview, `/models` discovery, and Windows CurrentUser DPAPI encrypted storage exposed strictly via an **app-only MCP tool** (`_meta.ui.visibility: ['app']`, invisible to the LLM).
  - **Confirmed Live Read-Only Probe & Scoped Work Mode**: One-click confirmed read-only probing in an empty temp directory for WorkBuddy (including `0.9.0+`), `deepseek-account`, `llm-pi-ai`, Codex CLI (including prerelease Desktop builds), and OpenAI-compatible APIs — strictly requiring zero exit code, terminal completion, and exact `OK` response (reporting `UNKNOWN`/`PROTOCOL_ERROR` otherwise, and clearly separating connectivity from billing attribution). Includes a persisted **Work Mode** selector: for `--connection default`, `Read-Only` inherits `read-only`, `Code + Test` inherits `workspace-write`, and `Full Access` safely falls back to `read-only` unless `--permission-mode danger-full-access` is explicitly passed on the CLI; named connections (`--connection <name>`) always default to `read-only` unless explicitly overridden.

> **Platform & Billing Notes:** Windows 11 x64 (DPAPI + DSH Desktop + Codex Desktop) is verified end-to-end; macOS/Linux support the dashboard and CLI runners, while DPAPI-encrypted API key storage is Windows-specific (anonymous loopback remains cross-platform). Usage charges belong to your own configured accounts: WorkBuddy credits/free tiers for WorkBuddy routes, your OpenAI/ChatGPT subscription for Codex CLI, and your own API provider balance for OpenAI-compatible APIs.

![In-Panel Subagent & Connections Workbench](./assets/preview-v132-connections.jpg)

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
# 1) DSH engine using the default profile & work mode saved in the dashboard
node "$HOME/.gemini/config/plugins/agy-dsh-bridge-tumi/src/runner.mjs" \
  --engine dsh --mission "$MISSION_ID" --worker dev \
  --connection default --prompt "Inspect src/store.mjs" --json

# 2) Official OpenAI Codex CLI engine using the saved dashboard default (auto-detects CLI or Codex Desktop)
node "$HOME/.gemini/config/plugins/agy-dsh-bridge-tumi/src/runner.mjs" \
  --engine codex --mission "$MISSION_ID" --worker reviewer \
  --connection default --prompt "Audit concurrency locks" --json

# 3) Universal OpenAI-compatible API engine (DeepSeek / OpenRouter / Ollama / LM Studio)
node "$HOME/.gemini/config/plugins/agy-dsh-bridge-tumi/src/runner.mjs" \
  --engine api --mission "$MISSION_ID" --worker writer \
  --connection default --prompt "Summarize today's commits" --json
```

*(You can still pass explicit `--provider`, `--model`, `--reasoning-effort`, and `--permission-mode` flags anytime to override the saved default.)*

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

### Connection settings (In-Panel Workbench + Optional Standalone Console)

1. **Recommended (Zero Terminal · v1.3.2+)**: Click **Connections** in the dashboard top bar. Switch between **⚡ DSH**, **🧬 Codex**, and **🔌 API** directly inside the drawer:
   - **DSH tab** automatically lists all non-secret models configured in local `~/.dsh` (Desktop default, WorkBuddy CN/Intl enabled + full catalog, custom desktop `llm-pi-ai` providers, `deepseek-account`, `deepseek-official`) with quick-switch chips and a confirmed live read-only **Probe** button.
   - **Codex tab** automatically lists local Codex CLI / Codex Desktop models (`~/.codex/models_cache.json` + `config.toml`) and supports confirmed live read-only probing across desktop/prerelease CLI builds.
   - **API tab** offers 13 presets, live `/chat/completions` endpoint preview, `/models` discovery, one-click API probe, and Windows CurrentUser DPAPI encrypted key storage.
   - Click **Save & Use** to store the engine default, and choose the **Work Mode** in the panel (`--connection default` inherits `read-only` or `workspace-write`, while `Full Access` falls back to `read-only` unless `--permission-mode danger-full-access` is explicitly passed; named connections always default to `read-only`).
   - All in-panel settings operations run exclusively through the app-only MCP tool `bridge_connections_action` (`_meta.ui.visibility: ['app']` plus per-process `appToken` authorization), which is strictly invisible to the LLM and never returns plaintext secrets.
2. **Optional Standalone Fallback**: You can still run `npm run connections` in an interactive terminal in the plugin folder and open `http://127.0.0.1:47841/` with the terminal session code (or run `npm run connections -- --select-codex` to pin a custom Codex binary). Press **Ctrl+C** in the terminal when finished.
3. **Formal Isolated Verification (v1.2.0+)**: The standalone console also preserves the strict pinned-artifact route verifier (`current-route`, pinned to DSH `0.4.0-rc.2` + WorkBuddy `0.8.8` / Codex `0.180.0`) and isolated loopback relay probes alongside the new real-world read-only live probe (`live-probe`). [Round-six verification](./docs/round6.md) · [Earlier live verification](./docs/round5-plan-a.md)

For DSH Desktop on Windows, keep the physical `profiles/desktop/node_modules` directory and the reviewed plugin under the real DSH home on the same volume. For example, from that home the package directory is `profiles/desktop/node_modules/@huai_xin/dsh-workbuddy`. A supported local entry alias must resolve to the same verified physical file inside that home. A `node_modules` junction pointing outside the home is rejected even when its target is on the same volume. [Deployment and WorkBuddy verification](./docs/workbuddy-home-patch.md)

The API tab's **Test current configuration** contacts only the selected API. **Advanced: dedicated official key (optional)** tests a reviewed official endpoint from the CLI tab using a private scratch workspace and a one-use loopback relay. DSH direct supports `deepseek-official` with `deepseek-flash` or `deepseek-v4-pro`. The Codex direct test uses OpenAI Responses. Each test has its own result. Installation scans, model lists, and official key results provide no evidence about the signed-in route.

Tests start in the protected settings window. Bridge dispatches one short turn for each confirmed account probe. WorkBuddy can continue a stream, resubmit, switch accounts within the selected region, and run scheduled startup work. Codex can declare built-in tools and retry internally. Its read-only sandbox permits reads. The roughly 20-second deadline and Cancel stop the local attempt, and the provider may already have accepted or billed it. Changes to the model or connection invalidate the result.

For authenticated API connections, enter the key in the protected local window. Windows CurrentUser DPAPI encrypts it with a binding to the connection ID, provider and normalized endpoint. Bridge stores settings in `%LOCALAPPDATA%/agy-dsh-bridge/connections` on Windows, and under `$XDG_CONFIG_HOME` or `~/.config` on other platforms. Session codes stay in memory and the terminal. The window only shows whether an API key is configured after save. Authenticated saves fail safely when DPAPI is unavailable. Explicit anonymous loopback remains available. Moving an encrypted configuration to another user or machine can require re-entering keys.

A changed provider or address requires a new binding. Remote services require HTTPS, and HTTP requires explicit loopback selection. Addresses cannot include embedded credentials, queries or fragments. Redirects are rejected. Anonymous loopback requests omit authorization. The protected loopback server checks its host, the browser origin and the session code. MCP tools expose dashboard functions, with no settings mutation or probe capability. Keep the settings terminal and session code private.

A key typed into an open draft stays in that settings page's memory for up to ten minutes. You can test it or fetch models, choose a model, and then **Save only** or **Save and select**. Testing, cancellation and a failed request leave the key available for the same draft without showing it again. Changing the binding, discarding or forgetting it, saving successfully, or leaving the page clears the draft key. When an edited key has been cleared, enter it again or explicitly discard the edits to return to the saved key. See the [draft credential verification](./docs/round4-draft-verification.md).

**Migrating 1.1.x API dispatches.** Create an API connection locally, set its key again, and change AGY's runner arguments to `--engine api --connection <id>` or `--connection default` with `--engine api`. The old `--api-key`, `--api-key-env` and implicit API URL/key environment fallbacks are retired. Explicit `--base-url` and `--model` remain available for anonymous loopback. The runner scopes new API history to the chosen connection revision, address and model. Existing mission records remain readable. Previously saved CLI entries can still dispatch as before. The old `--codex-cmd` argument is replaced by the interactive local selector. Explicit DSH and Codex model arguments remain supported. Default read-only permissions are unchanged.

See the [current route settings guide](./docs/current-route-probe.md), [round-five verification and fictional screenshots](./docs/round5-verification.md), and [round-four verification](./docs/round4-cli-verification.md).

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
