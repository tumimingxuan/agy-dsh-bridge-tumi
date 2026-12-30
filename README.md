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
  --base-url "https://api.deepseek.com/v1" --api-key-env DEEPSEEK_API_KEY \
  --model deepseek-chat --prompt "Summarize today's commits" --json
```

### 2. Install into Antigravity Plugins

**macOS / Linux (Bash / Zsh):**
```bash
git clone https://github.com/tumimingxuan/agy-dsh-bridge-tumi.git ~/.gemini/config/plugins/agy-dsh-bridge-tumi
cd ~/.gemini/config/plugins/agy-dsh-bridge-tumi
npm install
npm run build:ui
```

**Windows (PowerShell):**
```powershell
git clone https://github.com/tumimingxuan/agy-dsh-bridge-tumi.git "$HOME\.gemini\config\plugins\agy-dsh-bridge-tumi"
Set-Location "$HOME\.gemini\config\plugins\agy-dsh-bridge-tumi"
npm install
npm run build:ui
```

> **Migrating from legacy `dsh-bridge`:** If you previously installed under `~/.gemini/config/plugins/dsh-bridge`, copy your existing `data/` directory into `~/.gemini/config/plugins/agy-dsh-bridge-tumi/data/` before removing the old folder so mission history is preserved.

Antigravity automatically discovers the plugin once installed. Open **DSH 协同面板** from the right sidebar `+` menu (or let the bundled skill `agy-dsh-bridge-tumi` open and drive it automatically whenever you delegate work to DSH).

> **Note on Model Skins:** Built-in skins (including MiniMax, Hunyuan, Claude, ChatGPT, etc.) are visual avatars mapped to whatever models you already configured in your local DSH setup; this plugin does not include third-party API keys or hosted billing.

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
