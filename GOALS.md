# agy-dsh-bridge-tumi · 项目目标与验收标尺（GOALS）

> 维护日期：2026-12-30  
> 基线实测环境：Windows 11 x64 · Node.js v24.22.0（在 `%TEMP%` 隔离副本执行，原仓库 `git status` 全程干净）  
> 关联原则：[PRINCIPLES.md](./PRINCIPLES.md)

---

## 一、项目北极星指标（North Star）

- **指标定义**：隔离副本下完成单文件 UI 构建（与 MCP 资源逐字节一致）并运行默认 `strict` 严格自测全套件，`failed = 0`、`unverified = 0`，覆盖并发所有权、Windows 进程树清理、DPAPI 凭据草稿隔离、NTFS 联接及 MCP 协议。
- **当前基线**：`build:ui EXIT=0 (429 ms, dist/app.html 1,678.8 KiB)` · `SELFTEST strict: 26 passed, 0 failed, 0 unverified, 1 skipped (总耗时 71.5 s)`（实测日期：2026-12-30）
- **阶段目标**：保持 `failed = 0`、`unverified = 0`，在接入本机 Edge/Chromium 路径（`DSH_BRIDGE_TEST_CHROME`）后将全套件推进至 `27 passed, 0 skipped`，并把常规非浏览器自测耗时压至 ≤ `60.0 s`。
- **测量命令**：
  ```powershell
  npm run build:ui
  npm test
  ```

---

## 二、核心子模块硬指标（每模块 1 个）

| 子模块 | 硬指标定义 | 当前基线（实测） | 阶段目标 | 自动测量命令 |
|---|---|---|---|---|
| 看板单文件构建 (`scripts/build-ui.mjs`) | 确定性单文件打包耗时与产物字节一致性（含受限祖先目录兼容） | `EXIT=0 · 耗时 429 ms · 产物 1,678.8 KiB`（2026-12-30） | 保持耗时 ≤ `1,000 ms`、与 MCP 资源逐字节一致 100% | `npm run build:ui` |
| 任务所有权、锁与 MCP 协议 (`src/server.mjs` / runner) | 锁竞争、过期 `runId` 拒绝、孤儿恢复、MCP 握手与游标自测通过数 | `strict 通过（含 mcp / ui-polling / v111-regressions 等全部核心套件 0 失败）`（2026-12-30） | 保持 `0 failed / 0 unverified` | `node scripts/selftest.mjs` |
| 连接凭据与 CLI/API 隔离探测 (`src/settings-server.mjs` / connections) | Windows DPAPI 加密、草稿密钥过期作废、NTFS 联接规范路径与单次中继探测通过率 | `connections-api PASS + connections-cli PASS（含 NTFS 联接物理目标一致校验，0 失败）`（2026-12-30） | 保持 `0 failed`，新增场景均配故障注入回归 | `node scripts/selftest.mjs` |
| Windows 取消与进程树清理 (`cleanup-evidence` / `stop-*`) | 4 类取消/超时/工具拒绝/缺失证据故障注入全部产出正确退出码与分级清理证据 | `4/4 故障注入套件 PASS（stop-denied-timeout / stop-tool-timeout 3,039 ms / stop-missing-exit 1,069 ms / stop-launch-denied 17 ms）`（2026-12-30） | 保持 `4/4` 全通过且无误伤并行 worker | `node scripts/selftest.mjs` |

---

## 三、安全护栏（Guardrails — 不可击穿底线）

| 护栏编号 | 不可退化底线 | 当前基线（实测） | 自动校验命令 |
|---|---|---|---|
| G1 | 严格自测 `failed = 0` 且 `unverified = 0`（严禁跳过项伪装通过） | `0 failed, 0 unverified, 1 skipped`（2026-12-30） | `npm test` |
| G2 | 凭据安全零退化（无明文密钥落盘、草稿过期即失效、远程禁 HTTP 与重定向） | `connections-api PASS · connections-cli PASS`（2026-12-30） | `node scripts/selftest.mjs` |
| G3 | 原仓库工作树与开源安检零污染（无本机硬编码路径/私钥/测试残留） | `git status --short` 输出为空（0 脏文件，2026-12-30） | `git status --short`（在仓库根目录执行） |

---

## 四、基线实测记录摘要

- **实测时间**：2026-12-30 17:27（CST）
- **实测方式**：从仓库根目录使用 `robocopy` 将当前目录（`.`）复制至 `%TEMP%` 独立隔离目录（仅只读联接 `node_modules`），在副本中依次运行 `npm run build:ui` 与 `npm test`，完成后清理临时目录并确认原仓库 `git status --short` 为空。
- **原始关键输出**：
  - `npm run build:ui` → `EXIT=0`，`429 ms`，`Built single-file DSH Bridge Monitor UI -> dist/app.html (1678.8 KiB)`
  - `npm test` → `EXIT=0`，`71,545 ms`，`SELFTEST strict: 26 passed, 0 failed, 0 unverified, 1 skipped`
  - 关键专项：`stop-tool-timeout (3039 ms)`、`stop-missing-exit (1069 ms)`、`stop-launch-denied (17 ms)`、`api-cancel`、`api-termination`、`ui-polling`、`mcp`、`v111-regressions`、`connections-api`、`connections-cli`（含 `physical and junction paths preserve the same canonical Codex executable`）全部 `[PASS]`。
  - 唯一跳过项：`[SKIP] Connection browser requires DSH_BRIDGE_TEST_CHROME`
- **当前已知未测边界**：默认不传 `DSH_BRIDGE_TEST_CHROME` 时跳过 1 项连接设置无头浏览器测试（需显式传入本机 Edge/Chrome 路径复跑以达成 27/27）；真实外部商业 API 服务商与非 Windows 操作系统不在当前离线自测覆盖范围内。
