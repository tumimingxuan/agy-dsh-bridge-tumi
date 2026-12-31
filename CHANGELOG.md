# Changelog

## 1.3.5

### Legacy Stale-UI Upgrade Warning & Permission Documentation Parity

- **Fixed legacy unstamped `dist/app.html` upgrade detection**: `src/server.mjs` now serves a bilingual rebuild guide instead of an incompatible panel whenever `dist/app.html` is missing the version stamp (e.g. upgrading from `v1.3.3` or older without rebuilding), has a mismatched version stamp, or lacks a unique `__DSH_APP_TOKEN__` initialization slot.
- **Aligned `README.md` & `README.zh-CN.md` with actual permission inheritance**: Clearly documented that `--connection default` inherits `read-only` / `workspace-write`, `Full Access` safely falls back to `read-only` unless `--permission-mode danger-full-access` is passed explicitly on CLI, and named connections always default to `read-only`.

## 1.3.4

### Server-Side App Token Authorization, Target-Bound Confirmation, Permission Cap & Effort Fix

- **Independent MCP server-side authorization (`APP_AUTH_REQUIRED`)**: `src/server.mjs` generates a per-process 24-byte random `APP_SESSION_TOKEN` injected strictly into `ui://dsh-bridge/app.html` on `resources/read` and verified via `crypto.timingSafeEqual` on every `bridge_connections_action` call — no longer relying solely on host-level `visibility: ['app']` hiding.
- **Target-bound single-use probe confirmation (`prepare-probe` / `CONFIRMATION_MISMATCH`)**: Clicking Probe issues a 60-second single-use server `confirmNonce` bound to `(engine, provider, model, effort)`. Editing any field before clicking Confirm clears the box on the UI and is strictly rejected by the server if the target drifted.
- **Tightened permission inheritance scope**: Only `--connection default` inherits the panel work mode, capped at `workspace-write` (never silently inheriting `danger-full-access`, which must be passed explicitly via `--permission-mode danger-full-access`); named connections (`--connection <name>`) remain `read-only` unless explicitly overridden.
- **Fixed DSH blank reasoning effort**: Leaving reasoning effort empty (`Default / Follow config`) now omits `reasoningEffort` from `agent-default-model` in both `runner.mjs` and `live-probe` instead of forcing `"high"`.
- **Missing / stale `dist/app.html` detection**: `scripts/build-ui.mjs` stamps the built UI version; `server.mjs` renders a bilingual rebuild guide when `dist/app.html` is missing and injects a visible warning banner when the built UI version lags behind the server version.

## 1.3.3

### Review Hardening: Strict Probe Parser, Schema Parity & Single-Provider Overlay Isolation

- **Eliminated live-probe false positives (`parseLiveCliOutput`)**: Explicit `error`/`turn.failed` events and non-zero exit codes now always fail (classified into fixed error codes without forwarding raw CLI stderr); truncated streams or missing terminal completion (`turn.completed` / `final`) return `UNKNOWN`; non-`OK` replies (e.g. `"request unavailable"`) return `PROTOCOL_ERROR`. Live probe responses now explicitly separate response check from unverified route/billing identity and report subprocess cleanup confirmation on cancel/timeout.
- **Derived MCP tool schema `op.enum` directly from `APP_CONNECTION_OPS`**: Ensures `live-probe` and every app-only connection operation stay strictly synchronized between `ListToolsRequestSchema` and runtime dispatch across strict MCP hosts.
- **Minimized custom `llm-pi-ai` overlay scope (`buildDshProviderOverlay`)**: Unified overlay generation across `runner.mjs` and `connection-checks.mjs` so only the single requested custom provider subsection is extracted into the `0600` temp overlay — never copying sibling providers or unrelated keys.
- **Atomic connection + permission resolution & bounded catalog reads**: Added `store.resolveWithPreferences()` for single-read snapshot consistency in `runner.mjs`, enforced uniform regular-file + root-containment + 4 MiB caps across WorkBuddy/DSH/Codex catalog files, added explicit `--permission-mode read-only` in `SKILL.md` examples, and added a GitHub Actions CI build & release-bundle workflow (`.github/workflows/ci-release.yml`).

## 1.3.2

### Real-World Live Read-Only CLI Probe (DSH All Providers & Codex CLI) + Codex Model Catalog

- **Unlocked one-click read-only live probe (`live-probe`) for ALL DSH & Codex models**: Previously, strict v1.2.0 hash/version pinning rejected WorkBuddy `0.9.0` (pinned to `0.8.8`), Codex Desktop `0.180.0-alpha.5.1` (pinned to exact `0.180.0`), and non-WorkBuddy DSH providers (`deepseek-account`, desktop `llm-pi-ai`). Added a dedicated app-only `live-probe` handler (`confirmed: true`, empty temp cwd, strict `--permission-mode read-only` / `--sandbox read-only` and `--approval-policy never` / `-a never`, cancellable via `stopOwnedChild`, zero secret exposure) while preserving all existing v1.2.0 formal security checks unchanged.
- **Auto-discovered local Codex model catalog (`discoverCodexCatalog`)**: Safely reads non-secret model slugs from `~/.codex/models_cache.json` and default model name from `~/.codex/config.toml` so the Codex tab displays all local models and quick-pick chips even on prerelease desktop versions.
- **Disambiguated duplicate model chip names**: Models sharing the same display name (e.g., `hy4.1-flash` vs `hy4.1-flash-paid`) now show their distinguishing ID suffix on quick-pick chips.

## 1.3.1

### Full Local DSH Model Auto-Discovery & Drawer Visibility Fix

- **Fixed CSS `.hidden` scoping bug in `#connectionsDialog`**: `.hidden` was previously scoped to `.app-shell .hidden`, causing API-only fields (presets, Base URL, API Key, `/models`, confirmation prompt) to leak onto the DSH and Codex tabs inside `<dialog id="connectionsDialog">`. Promoted `.hidden, [hidden]` to global `display: none !important`.
- **Full local DSH model catalog auto-discovery (`discoverDshCatalog`)**: Automatically reads ALL non-secret models configured across local DeepSeek Harness (`~/.dsh`), including Desktop active default (`agent-default-model`), WorkBuddy CN/Intl enabled & full catalog models, custom desktop providers under `llm-pi-ai` (strictly ignoring keys/tokens/baseURL), legacy `dsh-connect-workbuddy`, and DeepSeek official account/API models (`deepseek-account`, `deepseek-official`).
- **One-click enabled DSH model chips & smarter probe button**: Displays discovered local model count and quick-pick chips for enabled/default DSH models right under the picker; automatically updates connection name when switching DSH providers; clearly guides non-WorkBuddy DSH providers instead of allowing an unsupported route probe.
- **Runner support for `deepseek-account` & custom desktop `llm-pi-ai` providers**: Headless overlay generation now cleanly supports local `deepseek-account` and desktop `llm-pi-ai` routes (mode `0600`, zero credential logging).

## 1.3.0

### In-Panel Subagent & Connections Workbench (Zero-Terminal Setup)

- Replaced the terminal-only placeholder drawer with a full **in-panel Subagent & Connections workbench** directly inside the MCP App dashboard (inspired by AGY Beautify & AGY-Context), eliminating the need to manually open a terminal or copy session codes.
- Added an **app-only private MCP tool** `bridge_connections_action` (`_meta.ui.visibility: ['app']` — strictly invisible to the LLM) backed by the existing DPAPI-encrypted `src/connections.mjs` and `src/connection-checks.mjs` modules. API keys are encrypted locally on Windows via CurrentUser DPAPI and never enter model context or logs.
- **DSH & Codex CLI tabs**: live CLI readiness badge + rescan, auto-discovered WorkBuddy CN/Intl enabled & catalog models (reads catalog metadata only, never credentials), bundled Codex models, reasoning effort picker, one-click confirmed route probe with cancel support, and a 3-way **Work Mode** selector (`Read-Only` / `Code + Test` / `Full Access`) persisted to local settings and respected by `runner.mjs --connection default` when `--permission-mode` is omitted.
- **API tab**: 13 one-click provider presets (DeepSeek, OpenAI, OpenRouter, SiliconFlow, DashScope Qwen, Zhipu GLM, Kimi, MiniMax, xAI Grok, Google Gemini OpenAI-compatible, Local Ollama, LM Studio, Custom), live `/chat/completions` endpoint preview, one-click `/models` discovery with clickable model chips, one-click API probe, encrypted credential status badge, and saved profile switcher.
- Preserved the standalone `npm run connections` browser console as an optional fallback and kept all existing v1.2.0 security invariants, headless Chrome tests, and bilingual EN/ZH support passing.

## Unreleased

- Added production WorkBuddy and ChatGPT subscription launchers behind a separate confirmation in protected settings. Bridge dispatches one turn and discloses native client retries, tool limits and possible quota consumption. Preflight can refuse an unsupported environment or incompatible login without starting inference. Account probes, simulations, optional official key probes and the API tab have separate results. Both launchers passed offline fixture checks. The authorized live check recorded one completed Codex attempt with route identity unverified and no WorkBuddy dispatch because a saved DSH default was unavailable. [Round-five route verification](./docs/round5-plan-a.md)
- Allow an explicitly confirmed Windows WorkBuddy probe when the home patch has the same complete effective configuration as the isolated baseline and the plugin matches the reviewed release. Use a bounded local verifier, keep unsafe configurations at zero dispatches, and reuse a unique existing WorkBuddy row. [WorkBuddy isolation verification](./docs/workbuddy-home-patch.md)
- Reuse the verified WorkBuddy module through a Windows home junction while preserving exact comparison of all other effective configuration. Reject unapproved file URIs and a junction that changes target before launch. [Windows junction verification](./docs/workbuddy-home-patch.md)
- Include a redacted source reason in WorkBuddy preflight failures while preserving the outer error code. The settings page distinguishes an outside-home dependency junction, missing or unsupported packages, entry and release checks, and unsupported or unverifiable CLI installations. [WorkBuddy source diagnosis](./docs/workbuddy-home-patch.md)
- Restricted Windows selftests use structured spawn-denial evidence and bounded English or Chinese taskkill diagnostics when the utility supplies only localized text. Strict mode requires the original cleanup proof.
- Headless browser regression reports its first failing stage and elapsed time, alongside independently bounded cleanup failures. The scenarios cover fixtures, draft and route invalidation, case-specific cleanup failures, and the bilingual three-tab layout. [Round-five verification](./docs/round5-verification.md)

## 1.2.0

### Draft credentials and Windows test paths

- Probe and model discovery now preserve the pending key for the same draft until save, expiry or deliberate clearing. Failed and cancelled requests leave the draft available to retry. Saving a replacement uses the key that was tested, and late responses cannot mark a different draft as tested.
- The Codex executable test now checks canonical paths and verifies a disposable NTFS junction against its physical target. The selector keeps its existing path restrictions. See the [draft credential and junction verification](./docs/round4-draft-verification.md).

### Connections

- Added a bilingual Connections drawer and a protected loopback settings window. The window separates DSH, Codex CLI and API. Add, edit, select and remove saved connections without changing task or permission state.
- DSH and Codex local scans report installation and version where available. Codex supports a trusted interactive path selector and autodetection reset. Reviewed direct routes have a separate one-click CLI probe. DSH `0.4.0-rc.2` uses the reviewed headless bundle and the direct DeepSeek Messages API. Codex CLI `0.180.0` uses an ephemeral scratch session and the OpenAI Responses API. The local relay blocks tool instructions and history from the external probe and accepts one request. Ordinary CLI account sign-ins, DSH plugin routes, and unverified installations keep local checks.
- The CLI settings show model choices from the DSH direct catalog and the locally bundled Codex catalog. Dedicated probe credentials are bound separately from API and task credentials.
- API settings support presets, a manual model ID, on-demand model listing, one-shot API probes and explicit selection at dispatch. Probe results are scoped to the request and draft, with cancellation, a 20-second deadline, output limits and sanitized errors.
- Windows CurrentUser DPAPI protects API keys bound to a connection, a provider and an endpoint. Host/origin/session checks gate the loopback settings channel. Explicit anonymous loopback omits authorization, remote endpoints require HTTPS, and redirects are rejected.
- To migrate legacy authenticated API calls, add a connection in the local window and replace `--api-key` / `--api-key-env` with `--connection`. Implicit global keys and addresses are retired. Legacy explicit anonymous loopback remains supported. API history follows the selected connection revision and model.
- Added isolated, selectable selftest suites with strict results by default, explicit restricted mode and Windows fault injection. The suite reports remaining checks after failures. See the [CLI probe follow-up](./docs/round4-cli-verification.md) and the [round-four verification record](./docs/round4-verification.md) for reruns and screenshots.

### Windows cancellation and clean builds

- A graceful cancel returns `130`, and a run timeout returns `124`. The linked task remains blocked under its run ID. The run, single terminal transcript event, CLI JSON, and dashboard carry separate process-tree evidence. The first stop request wins.
- Windows cleanup is `confirmed` when the system utility reports success and the runner observes its direct child exit. A utility rejection is `failed`. A utility timeout or incomplete evidence is `unknown`. The fallback targets the direct child. Cleanup records use fixed reason codes, and recognizable older stop records display unconfirmed evidence. Other workers retain their task links and continue running. A new attempt requires an explicit dispatch.
- The UI build reads explicitly resolved project sources and the MCP Apps SDK's self-contained browser entry. This fixes resolution when the checkout is readable and Windows denies listing an ancestor directory.
- At `0e6d3a7`, both cancellation and timeout preserved the exit code while injected Windows tree-stop rejection left a mock descendant alive with no cleanup evidence. The fix records the rejection and also covers utility timeout, missing direct-exit evidence, and bounded shutdown with inherited stdio. A temporary ancestor listing restriction reproduced the original esbuild error and the revised build succeeded under the same restriction.
- The Windows check used fresh ordinary and space-containing paths with `npm ci --ignore-scripts --no-audit --no-fund`, `npm run build:ui`, and `npm test`. The test compares the new HTML with the MCP resource byte for byte. With `DSH_BRIDGE_TEST_CHROME` set to a Chromium executable, it also loads the resource in a fresh headless profile and checks actual run cards and terminal messages. Results, permission evidence, reproduction commands and remaining limits are in the [Windows 验证报告](./docs/windows-review.md).

### Task ownership and recovery

| Case | Previous behavior | Current behavior and regression |
| --- | --- | --- |
| F1 · API session | Concurrent workers loaded the same history. A late successful response could overwrite a newer one. | A session lock covers reading, requesting, and atomically replacing history. A conflicting turn is rejected before the POST. Retry after the current turn finishes. The mock verifies the rejected request never arrives and the next request sees the confirmed history. |
| F2 · Review | A late stage review could complete a stage owned by a newer run and record its stale note. | Stage and task reviews compare the supplied execution ID under the mission lock. A stale review changes neither progress nor notes. |
| F3 · Dispatch | A task ID shared by two stages could cause one dispatch to bind both. | The runner resolves exactly one task under the mission lock before creating a run or transcript entry. Specify `--phase` for a task ID reused in different stages. |
| F4 · Legacy recovery | A stale top-level run could stay active indefinitely when modern worker files were present. | Recovery checks legacy runs without an authoritative worker record. A reconciled error blocks only the plan item that still owns its ID. |
| F5 · Terminal history | A forcibly stopped runner could leave a prompt with no terminal transcript entry. | Reading mission state records an idempotent terminal error for recovered orphans. Repeated reads and restarts keep a single terminal entry. |
| F8 · Plan edits | Replacing a stage title while a run was active could lose its execution link. | Replacing a plan preserves stage ownership for matching stage IDs. A subsequent error can still block the stage. |
| F10 · Lock publication | A peer could observe an empty lock during publication and start the same worker twice. | A complete candidate is linked atomically to the lock path. Release compares the ownership token and stale-owner recovery is serialized. Mission locks keep live owners regardless of age. |

Failure and cancellation keep the current run ID on the linked task. A superseded run cannot replace the new link or set its status.

### Engine responses

- SSE frames whose payload is `null`, an array, a scalar, or malformed JSON are skipped. Previously a literal `null` aborted the turn before later valid frames could arrive. A stream with only skipped frames and `[DONE]` reports no deliverable text. A later valid `end_turn` with text still succeeds. Provider errors and incomplete streams still fail without updating confirmed history.

- F9. Codex native events require a completed turn with nonempty final content. A progress item followed by EOF remains a failed run even when the process exits zero.
- HTTP 200 JSON errors, filtered or failed terminal reasons, and responses without nonblank text fail at engine and CLI level. Successful text responses support `stop`, `end_turn`, and SSE `[DONE]` without a finish reason. An error preceding `[DONE]` remains an error.
- `length` keeps the available text in the failed run's transcript and adds `partial: true` to CLI JSON. Review the partial text and continue explicitly or retry. Confirmed session history excludes the partial turn.

### Dashboard

- F6. Run cards and follow-ups require the selected mission to match the loaded mission. Drafts stay in memory by mission and a sent follow-up identifies the originating mission.
- F7. Once the host connects, polling starts even when the first mission-list request fails. The list is retried automatically.
- A confirmed missing mission clears its pin and pauses requests for that ID until another mission is selected. Transient errors retain the selection. The dashboard displays the missing mission reason and keeps available missions selectable.
- Windows runner entry supports launching through a directory junction. Equivalent paths work on Node versions without `import.meta.main`. Module imports leave the CLI idle.
- A client can send the server's optional `transcriptCursor` with `sinceLine` to detect an equal-length or longer rewrite. The server sends a reset only when needed. Clients that only send a line number keep their existing behavior.

### Verification and upgrade notes

From a clean test copy, run `npm ci --ignore-scripts`, `npm run build:ui`, then `npm test`. The tests create synthetic data and loopback responders. They cover cross-worker history conflicts, invalid or incomplete JSON and SSE, Codex without a terminal event, stale or ambiguous plan operations, orphan recovery and duplicate records, lock ownership, and transcript cursors.

Windows development verification also used a headless browser with a fresh profile and a local simulated host loading the MCP HTML resource. It exercised rapid selection, stale card and draft protection, initial list recovery, deletion and re-selection, and log replacement. A separate mock delayed writing the private lock candidate and verified that only one competing dispatch became visible. Browser and lock fault-injection fixtures use synthetic inputs. Real providers, a real IDE host, and other operating systems remain outside this verification.

Rebuild the UI and update the MCP server together to enable structured missing-mission handling. Keep the data directory on a local filesystem supporting hard links, such as NTFS. Stop old bridge processes before upgrading if multiple versions share the same data directory. Unrecognizable lock records and an interrupted reclamation guard fail closed. Investigate these files only after confirming their owning processes have exited.
