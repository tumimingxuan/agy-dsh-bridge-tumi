# AGY × DSH 可视化协同面板 (`agy-dsh-bridge-tumi`)

[English](./README.md) | [简体中文](./README.zh-CN.md)

> **一句话看懂它是干啥用的**：别人家的 DSH 桥接大多只是看不见的“消息管道”，而 `agy-dsh-bridge-tumi` 把 **Antigravity（主脑）** 和本地 **DeepSeek Harness (DSH，打工子代理)** 的协作做成了看得见的 Swarm 风格实时面板——双端动态像素头像、10 款模型皮肤 + 默认大肥鱼、分段计划进度条、DSH 实时任务窗，以及可点击展开的对话与工具轨迹分栏。

![DSH 协同面板预览](./assets/preview.jpg)

## 核心特性

- **双端动态像素头像 + 10 款可切换模型皮肤（含龙娘无额度彩蛋）**
  - Antigravity 与 DSH 各自配备「休眠 / 等待 (`ZZ`)」与「工作中（3 帧雪碧图动画）」双态像素头像，外环颜色与流光动效随状态实时变化（规划、派活、等待、思考、工具调用、生成回复、审查验收、完成、异常），支持系统「减少动态效果」自动降级。
  - 默认使用经典 **🐟 大肥鱼** 头像（DeepSeek 系列模型直接沿用默认大肥鱼，避免重复选项），并内置 **ChatGPT（正常模式）**、**🐉 ChatGPT 龙娘（额度耗尽后只会“阿巴阿巴”的降智形态）**、**Claude、Gemini、GLM、Grok、混元 Hunyuan、Kimi、MiniMax、Qwen** 共 10 款像素皮肤；自动模式下检测到 ChatGPT 剩余额度归零（`0%`）时会自动切换成龙娘彩蛋，也可在顶栏下拉框随时手动切换。
  - 支持多 Worker 并发 Swarm 网格阵列、干净模型名称展示与最新任务自动跟随。
- **面板内置 `中 / EN` 一键双语切换**
  - 首次打开自动识别系统/界面语言，顶栏提供 **`中 / EN`** 开关随时无缝切换并记忆偏好。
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
- 已安装并完成登录的本地 DeepSeek Harness (DSH)

### 2. 克隆到 Antigravity 插件目录

**macOS / Linux：**
```bash
git clone https://github.com/tumimingxuan/agy-dsh-bridge-tumi.git ~/.gemini/config/plugins/agy-dsh-bridge-tumi
cd ~/.gemini/config/plugins/agy-dsh-bridge-tumi
npm install
npm run build:ui
```

**Windows (PowerShell)：**
```powershell
git clone https://github.com/tumimingxuan/agy-dsh-bridge-tumi.git "$HOME\.gemini\config\plugins\agy-dsh-bridge-tumi"
Set-Location "$HOME\.gemini\config\plugins\agy-dsh-bridge-tumi"
npm install
npm run build:ui
```

> **旧版 `dsh-bridge` 目录迁移**：如果你之前安装在 `~/.gemini/config/plugins/dsh-bridge`，可把旧目录下的 `data/` 文件夹复制到新插件目录 `agy-dsh-bridge-tumi/data/` 再移除旧目录，历史任务记录不会丢失。

安装完成后 Antigravity 会自动发现该插件（无需手改 `config.json`）。点击右侧边栏 `+` 菜单选择 **「DSH 协同面板」**，或在左侧导航栏打开即可使用。

> **关于模型头像的说明**：内置的 10 款模型像素头像（含 MiniMax、混元、Claude、ChatGPT 等）仅用于本地 DSH 已配置模型的可视化展示，不包含任何第三方平台 API 密钥或托管计费服务。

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
