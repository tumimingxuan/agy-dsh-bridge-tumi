# AGY × DSH 可视化协同面板 (`agy-dsh-bridge-tumi`)

[English](./README.md) | [简体中文](./README.zh-CN.md)

任务归属、会话恢复、复测方法及升级注意事项见 [变更记录](./CHANGELOG.md)。

多个 worker 共用 API 会话时，遇到会话占用提示，请等本轮结束后重试。长度截断时，可在失败记录中查看部分文本，再选择重试或显式发起续写。不同阶段复用了子任务 ID 时，请同时传入 `--phase` 和 `--task`。固定任务被移除时，在面板下拉框重新选择任务，原草稿仍归原任务。

正常处理的取消返回 `130`，超时返回 `124`，关联子任务保持受阻状态。任务卡片和对话终结记录单独显示进程树清理结果。遇到清理失败或未确认时，后代进程可能仍在运行。再次执行需要显式派发。更新后运行 `npm run build:ui` 生成面板。 [Windows 验证及原因码](./docs/windows-review.md)

> **一句话看懂它是干啥用的**：别人家的桥接大多只是看不见的“消息管道”，而 `agy-dsh-bridge-tumi` 把 **Antigravity（主脑）** 和 **⚡ DeepSeek Harness (DSH)**、**🧬 官方 Codex CLI**、**🔌 任意 OpenAI 兼容 API**（DeepSeek / OpenRouter / 硅基流动 / 本地 Ollama / LM Studio）的多引擎协作做成了看得见的 Swarm 风格实时面板——双端动态像素头像、10 款模型皮肤（含龙娘无额度彩蛋）、分段计划进度条、一键零账号 Demo 演示，以及可点击展开的对话与工具轨迹分栏。

![DSH 协同面板实时联调预览](./assets/preview-v132-swarm.jpg)

## 核心特性

- **面板内直配工作台（零终端 · 免会话码 · v1.3.x 新增）**
  - 点击顶栏 **「连接设置」** 即可在面板右侧抽屉直接配置 **⚡ DSH**、**🧬 Codex CLI** 和 **🔌 OpenAI 兼容 API**，无需再手动开终端输入会话码（同时保留 `npm run connections` 独立设置页作为可选备用）。
  - **本机已配置模型全自动读取（仅展示非敏感元数据）**：自动扫描本机 `~/.dsh` 已配置模型（桌面默认模型、WorkBuddy 中国区/国际区已启用与全目录、桌面自定义 `llm-pi-ai` 服务商、`deepseek-account` 与 `deepseek-official`）以及本机 Codex CLI 模型（`~/.codex/models_cache.json` + `config.toml`），统一限制单文件 ≤ 4 MiB 且不返回任何凭据给前端、模型或日志；运行桌面自定义 `llm-pi-ai` 服务商时，仅提取**当前选中的单个服务商分段**写入 `0600` 临时覆盖文件并在退出后立即清理，绝不复制同级其他服务商配置。
  - **13 个 API 快捷预设 + Windows DPAPI 加密存储**：内置 DeepSeek、OpenAI、OpenRouter、硅基流动、通义千问、智谱 GLM、Kimi、MiniMax、xAI Grok、Gemini API、本地 Ollama、LM Studio 与自定义共 13 个预设，实时预览 `/chat/completions` 端点、支持一键拉取 `/models`；所有配置操作走 **应用私有 MCP 工具** `bridge_connections_action`（`_meta.ui.visibility: ['app']`，对大模型完全不可见），API Key 经 Windows 当前用户 DPAPI 加密落盘。
  - **全渠道严格只读实机测通 + 安全分级工作模式**：支持 WorkBuddy（含 `0.9.0+`）、`deepseek-account`、桌面 `llm-pi-ai`、Codex CLI（含桌面预览版如 `0.180.0-alpha.5.1`）与 API 一键确认后在空临时目录以严格只读模式实测连通——严格校验退出码 `0`、正常终态事件与精确 `OK` 回复（失败/截断/非 `OK` 分别报固定错误码或 `UNKNOWN`，并区分“响应连通”与“账单归属”）；面板工作模式按安全边界与连接快照原子读取：仅 `--connection default` 会自动继承「只读调研（`read-only`）」或「编码+单测（`workspace-write`）」，选「全自动放权」时会安全退回 `read-only`（须在命令行显式传 `--permission-mode danger-full-access` 才放权），所有命名连接（`--connection <name>`）默认保持 `read-only`。

> **系统兼容性与费用归属说明**：Windows 11 x64（DPAPI + DSH Desktop + Codex Desktop）已完成端到端实测；macOS / Linux 可正常使用面板与 CLI 执行器，但认证 API 密钥的 DPAPI 加密存储目前面向 Windows（本机匿名回环全平台可用）。各引擎费用均归属你自己的对应账号：WorkBuddy 走 WorkBuddy 免费/积分额度、Codex CLI 走你的 ChatGPT/Codex 订阅额度、独立 API 走对应服务商余额。

![面板内子代理与连接设置工作台](./assets/preview-v132-connections.jpg)

- **双端动态像素头像 + 10 款可切换模型皮肤（含龙娘无额度彩蛋）**
  - Antigravity 与 DSH 各自配备「休眠 / 等待 (`ZZ`)」与「工作中（3 帧雪碧图动画）」双态像素头像，外环颜色与流光动效随状态实时变化（规划、派活、等待、思考、工具调用、生成回复、审查验收、完成、异常），支持系统「减少动态效果」自动降级。
  - 默认使用经典 **🐟 大肥鱼** 头像（DeepSeek 系列模型直接沿用默认大肥鱼，避免重复选项），并内置 **ChatGPT（正常模式）**、**🐉 ChatGPT 龙娘（额度耗尽后只会“阿巴阿巴”的降智形态）**、**Claude、Gemini、GLM、Grok、混元 Hunyuan、Kimi、MiniMax、Qwen** 共 10 款像素皮肤；自动模式下检测到 ChatGPT 剩余额度归零（`0%`）时会自动切换成龙娘彩蛋，也可在顶栏下拉框随时手动切换。
  - 支持多 Worker 并发 Swarm 网格阵列、干净模型名称展示与最新任务自动跟随。
- **三引擎原生接入（`--engine dsh | codex | api`）**
  - **⚡ DSH**：逐行解析 `dsh --json` 流式事件，配合跨进程任务锁稳定支撑 8+ 路并行。
  - **🧬 Codex CLI**：自动探测本机 `codex` CLI 或 Windows/macOS Codex Desktop 客户端（`codex exec --json` / `resume`），让 Antigravity 和 Codex 直接在同一个面板里同屏开发与交叉审查。
  - **🔌 OpenAI 兼容 API**：原生 SSE 流式接入 DeepSeek、OpenRouter、硅基流动、Ollama、LM Studio 等接口（支持推理片段、Token 统计、本地多轮 `sessionId` 续聊与密钥自动脱敏）。
- **一键零账号 Demo 模式（`🎬`）**
  - 点击顶栏 `🎬` 即可直接加载一套包含 DSH + Codex + API 三引擎并发的完整演示任务，没装本地工具也能立刻体验面板。
- **面板内置 `中 / EN` 一键双语切换 & `📌 / 🔄` 固定任务开关**
  - 首次打开自动识别系统语言，顶栏提供 **`中 / EN`** 双语开关与 **`📌 / 🔄`** 固定当前任务 / 自动跟随开关并持久化记忆。
- **总计划分段进度条**
  - 按各阶段子任务权重展示彩色分段总进度，支持可折叠阶段卡片与一键跳转关联的 DSH 对话记录。
- **DSH 实时任务窗口**
  - 通过流式执行器 `src/runner.mjs` 逐行解析 `dsh --json` 事件，实时展示计时、工具调用数、Token 消耗与最近 3 条执行动作。
- **响应式「反重力 ↔ DSH」对话分栏**
  - 点击任意任务卡片、头像或顶栏「对话分栏」即可展开：宽屏 46:54 左右分栏独立滚动，窄侧边栏自动切全宽并带 `← 总览` 返回按钮。
  - 支持 `全部 / 仅对话 / 工具轨迹` 筛选、关键词检索、可折叠工具调用与推理轨迹，以及可选的底部快速跟进指令栏。
- **内置 ChatGPT 额度胶囊**
  - 点击顶栏 `⚡ 额度` 可按需查询本地 DSH ChatGPT SIWC 插件的 5 小时与 7 天剩余额度。

## 安装与使用

### 1. 环境要求
- Google Antigravity（支持 MCP Apps）
- Node.js 20+
- 任选其一后端引擎即可（不装也能先点顶栏 `🎬` 体验 Demo 模式）：
  - **DeepSeek Harness (`dsh`)**，或
  - **官方 OpenAI Codex CLI / Codex Desktop**（`codex exec --json`），或
  - 任意 **OpenAI 兼容 API**（DeepSeek / OpenRouter / 硅基流动 / 本地 Ollama / LM Studio 等）

### 三引擎调用示例

```bash
# 1) DSH 引擎（直接复用面板保存的默认模型与工作模式）
node "$HOME/.gemini/config/plugins/agy-dsh-bridge-tumi/src/runner.mjs" \
  --engine dsh --mission "$MISSION_ID" --worker dev \
  --connection default --prompt "检查 src/store.mjs" --json

# 2) 官方 Codex CLI 引擎（直接复用面板默认模型，自动探测 CLI / Codex Desktop）
node "$HOME/.gemini/config/plugins/agy-dsh-bridge-tumi/src/runner.mjs" \
  --engine codex --mission "$MISSION_ID" --worker reviewer \
  --connection default --prompt "独立审查并发锁与边界问题" --json

# 3) 通用 OpenAI 兼容 API 引擎（DeepSeek / OpenRouter / 硅基流动 / Ollama / LM Studio）
node "$HOME/.gemini/config/plugins/agy-dsh-bridge-tumi/src/runner.mjs" \
  --engine api --mission "$MISSION_ID" --worker writer \
  --connection default --prompt "总结本次发布变更" --json
```

> 仍可随时通过显式参数 `--provider`、`--model`、`--reasoning-effort`、`--permission-mode` 临时覆盖面板默认值。

### 2. 克隆到 Antigravity 插件目录

**macOS / Linux：**
```bash
git clone https://github.com/tumimingxuan/agy-dsh-bridge-tumi.git ~/.gemini/config/plugins/agy-dsh-bridge-tumi
cd ~/.gemini/config/plugins/agy-dsh-bridge-tumi
npm ci
npm run build:ui
```

**Windows (PowerShell)：**
```powershell
git clone https://github.com/tumimingxuan/agy-dsh-bridge-tumi.git "$HOME\.gemini\config\plugins\agy-dsh-bridge-tumi"
Set-Location "$HOME\.gemini\config\plugins\agy-dsh-bridge-tumi"
npm ci
npm run build:ui
```

> **旧版 `dsh-bridge` 目录迁移**：如果你之前安装在 `~/.gemini/config/plugins/dsh-bridge`，可把旧目录下的 `data/` 文件夹复制到新插件目录 `agy-dsh-bridge-tumi/data/` 再移除旧目录，历史任务记录不会丢失。

安装完成后 Antigravity 会自动发现该插件（无需手改 `config.json`）。点击右侧边栏 `+` 菜单选择 **「DSH 协同面板」**，或在左侧导航栏打开即可使用。

> **关于模型头像的说明**：内置的 10 款模型像素头像（含 MiniMax、混元、Claude、ChatGPT 等）仅用于本地 DSH 已配置模型的可视化展示，不包含任何第三方平台 API 密钥或托管计费服务。

### 连接设置（面板内直配 + 可选独立浏览器控制台）

1. **推荐方式（零终端直配 · v1.3.2+）**：直接在看板顶栏点击 **「连接设置」** 打开右侧抽屉，在 **⚡ DSH** / **🧬 Codex** / **🔌 API** 三个页签完成全部操作：
   - **DSH 页签**：自动读取本机 `~/.dsh` 已配置的全部非敏感模型（桌面当前默认、WorkBuddy CN/Intl 已启用与全目录、桌面 `llm-pi-ai` 自定义服务商、`deepseek-account`、`deepseek-official`），点快捷标签即可切换模型，点击 **「⚡ 测通 → 确认测通」** 在空临时目录以严格只读模式实测连通。
   - **Codex 页签**：自动读取本机 `~/.codex/models_cache.json` 与 `config.toml` 模型列表，支持各版本 Codex CLI / Codex Desktop 只读实机测通。
   - **API 页签**：提供 13 个主流服务商快捷预设、`/chat/completions` 请求端点实时预览、一键拉取 `/models`、一键测通 API 与 Windows DPAPI 加密保存。
   - 点击 **「💾 保存连接并选用」** 设为对应引擎默认方案；在面板选择工作模式时，仅 `--connection default` 自动继承 `read-only` 或 `workspace-write`，选「全自动放权」会自动安全退回 `read-only`（需命令行显式传 `--permission-mode danger-full-access` 才生效），命名连接默认保持 `read-only`。
   - 面板内配置全程通过应用私有 MCP 工具 `bridge_connections_action`（`_meta.ui.visibility: ['app']` 叠加进程内 `appToken` 校验）完成，对大模型完全不可见，且绝不向前端或日志回传明文密钥。
2. **可选备用方式（独立终端控制台）**：仍可在插件目录终端运行 `npm run connections` 并于本机浏览器打开 `http://127.0.0.1:47841/` 输入终端会话码（或运行 `npm run connections -- --select-codex` 指定自定义 Codex 路径），结束后按 **Ctrl+C**。
3. **严格静态基线核验（v1.2.0 保留）**：独立控制台完整保留原有固化版本/哈希隔离校验（`current-route`，基线 DSH `0.4.0-rc.2` + WorkBuddy `0.8.8` / Codex `0.180.0`）与独立官方密钥回环中继测通；日常实机测通由新版 `live-probe` 负责。 [第六轮复核](./docs/round6.md) · [历史实机验真](./docs/round5-plan-a.md)

Windows 上的 DSH Desktop 应将 `profiles/desktop/node_modules` 实体依赖目录和受审插件置于实际 DSH 主目录内的同一卷。例如，从该主目录出发，插件包目录为 `profiles/desktop/node_modules/@huai_xin/dsh-workbuddy`。受支持的本地入口别名必须解析到主目录内同一个已核验的物理文件。`node_modules` 联接的实际目标若在主目录外，即使同卷也会被拒绝。 [部署与 WorkBuddy 验真说明](./docs/workbuddy-home-patch.md)

API 页的 **测试当前配置** 仅请求选中的 API。CLI 页的 **高级：独立官方密钥测试（可选）** 在私有临时工作区和单次回环中继中测试已复核的官方地址。DSH 直连支持 `deepseek-official` 下的 `deepseek-flash` 和 `deepseek-v4-pro`，Codex 直连使用 OpenAI Responses。各入口单独显示结果。本地安装、模型列表和官方密钥测通均无法证明账号路由测通。

测试由用户在受保护的本机设置页发起。每次确认后 Bridge 只派发一轮固定短提示。WorkBuddy 可能续写、重发、切换同地区账号或执行启动定时任务。Codex 可能声明内建工具及在传输失败后内部重试，只读沙箱仍允许读取。约 20 秒时限内可取消本机尝试，供应商可能已经接收请求或计费。更换连接或模型后旧结果失效。

认证 API 密钥只在受保护的本机窗口录入。Windows 当前用户 DPAPI 加密保存，按连接 ID、服务商和规范化地址绑定。配置目录为 Windows 的 `%LOCALAPPDATA%/agy-dsh-bridge/connections`，其他系统为 `$XDG_CONFIG_HOME` 或 `~/.config` 下的同名目录。会话码保留在终端和页面内存，保存后页面只显示密钥是否已配置。DPAPI 不可用时认证保存会报错，本机匿名模式仍可用。迁移到其他系统用户或机器时可能需要重新录入密钥。

改服务商或地址须重新绑定。远端仅用 HTTPS，HTTP 须明确选择回环地址。地址禁止嵌入凭据、查询参数或片段。服务端跳转会被拒绝，匿名回环不附授权头。设置通道校验 Host、浏览器 Origin 和本机终端发放的会话码，常规 MCP 工具没有配置写入和探测能力。请妥善保管设置终端和会话码。

草稿的新密钥只在受保护的本机设置页内存中保留，最长十分钟。可以先测通或拉取列表，再选模型并点 **仅保存** 或 **保存并选用**。测通、取消或请求失败后，同一绑定可继续使用草稿密钥，输入框不会回显。切换连接或绑定、放弃、忘记、保存成功或离开页面都会清除草稿密钥。已编辑的密钥被清除后，可重新录入，或明确放弃修改以恢复已保存的密钥。参见[草稿凭据复验记录](./docs/round4-draft-verification.md)。

**从 1.1.x 迁移 API 派单。** 在本机设置窗新建 API 连接并重新录入密钥，然后让 AGY 使用 `--engine api --connection <id>` 或 `--engine api --connection default`。旧版 `--api-key`、`--api-key-env` 和隐式地址、密钥环境变量已停用。匿名回环仍可显式使用 `--base-url` 和 `--model`。新 API 历史按连接版本、地址和模型隔离，旧任务记录仍可查看。旧的 CLI 条目继续可用于派单。原 `--codex-cmd` 由交互式本机路径选择替代。DSH 和 Codex 既有的显式模型参数及默认只读权限仍可用。

参见[当前路由设置说明](./docs/current-route-probe.md)、[第五轮复核与虚构截图](./docs/round5-verification.md)及[第四轮复核记录](./docs/round4-cli-verification.md)。

### 3. 可选环境变量

| 环境变量 | 说明 | 默认行为 |
| --- | --- | --- |
| `DSH_INSTALL_DIR` | 指定本地 DeepSeek Harness 安装根目录 | 自动探测常见安装目录或 `PATH` 中的 `dsh` |
| `DSH_CMD` | 指定自定义 `dsh` 可执行命令路径 | 回退为 `dsh` |
| `DSH_PROFILES_ROOT` | 指定 `.dsh/profiles` 目录 | 默认读取 `~/.dsh/profiles` |
| `DSH_BRIDGE_DATA_DIR` | 指定运行状态与对话日志落盘目录 | 默认使用插件目录下的 `data/`（已加入 `.gitignore`） |

### 4. 自定义像素头像

替换 `src/ui/assets/` 下的透明 PNG，或在 `src/ui/assets/models/` 下新增 `<模型名>-waiting.png` 与 `<模型名>-working-sheet.png` 后重新执行 `npm run build:ui` 即可自动识别：
- `*-waiting.png`：`128×128` 休眠/等待静态图
- `*-working-sheet.png`：`384×128`（3 帧横向拼接，250ms/帧）工作中雪碧图

## 隐私与本地数据说明

- 运行期间，任务计划、对话提示词、工具调用预览及 DSH `sessionId` 会以明文 JSON/JSONL 写入本地 `data/` 目录（默认已被 `.gitignore` 忽略，不会随代码提交）。
- 随时删除 `data/` 目录即可彻底清空历史记录；如需对外截图分享，请注意遮挡对话分栏中的敏感路径或 `sessionId`。
- `src/runner.mjs` 默认以只读权限（`--permission-mode read-only`）运行，需修改代码时再显式传入 `--permission-mode workspace-write`。

## 代码目录说明

| 路径 | 作用说明 |
| :--- | :--- |
| `plugin.json` / `mcp_config.json` | 插件元信息与 MCP 启动配置，告诉 Antigravity 如何加载本插件 |
| `src/server.mjs` | **MCP 服务端入口**：对外提供 `open_dsh_bridge`、`bridge_set_plan`、`bridge_update_status`、`bridge_get_summary` 等工具 |
| `src/runner.mjs` | **DSH 流式执行器**：拉起本地 `dsh --json` 子进程，逐行解析思考过程、工具调用、Token 消耗与耗时 |
| `src/store.mjs` | **本地状态仓库**：把计划进度、双端状态和对话日志原子读写到 `data/` 目录 |
| `src/ui/` | **前端可视化面板界面**：包含双端像素头像动画、10 款模型皮肤、分段进度条与对话分栏 |
| `skills/agy-dsh-bridge-tumi/` | 教 Antigravity 什么时候自动打开和更新这个协同面板的技能说明 |

## 本地验证

```bash
npm run build:ui
npm test
```

## License

[MIT](./LICENSE)
