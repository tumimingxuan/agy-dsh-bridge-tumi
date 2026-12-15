# DSH 协同面板 (`dsh-bridge`)

> **一句话看懂它是干啥用的**：当你让 **Antigravity（主脑）** 把任务派给本地的 **DeepSeek Harness (DSH，打工子代理)** 去干活时，这个插件会在界面里弹出一个「协同总览面板」，让你像看任务进度表一样实时看到：谁在干活、谁在睡觉、总计划完成了多少、DSH 正在调什么工具、以及两边完整的对话记录。

基于 **Antigravity 原生 MCP App** 架构打造的社区可视化协同插件（界面布局灵感源自多 Agent 协同总览），让你在使用 Antigravity 遥控本地 **DeepSeek Harness (DSH)** 模型时，实时看见双端工作状态、总计划分段进度、DSH 任务执行窗口以及完整对话与工具调用分栏。

![DSH 协同面板预览](./assets/preview.jpg)

## 核心特性

- **双端动态像素头像 + 实时信号连线**
  - Antigravity 与 DSH 各自配备「休眠 / 等待 (`ZZ`)」与「工作中（3 帧汗滴雪碧图动画）」双态像素头像，外环颜色与流光动效随状态实时变化（规划、派活、等待、思考、工具调用、生成回复、审查验收、完成、异常），支持系统「减少动态效果」自动降级。
  - 实时展示当前 DSH 正在使用的模型名称（如 `gpt-6.2-sol`、`DeepSeek V4.1 Flash` 等），随调用参数自动更新。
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

```bash
git clone https://github.com/tumimingxuan/dsh-bridge.git ~/.gemini/config/plugins/dsh-bridge
cd ~/.gemini/config/plugins/dsh-bridge
npm install
npm run build:ui
```

安装完成后 Antigravity 会自动发现该插件（无需手改 `config.json`）。点击右侧边栏 `+` 菜单选择 **「DSH 协同面板」**，或在左侧导航栏打开 **「DSH 桥接总览」** 即可使用。

### 3. 可选环境变量

| 环境变量 | 说明 | 默认行为 |
| --- | --- | --- |
| `DSH_INSTALL_DIR` | 指定本地 DeepSeek Harness 安装根目录 | 自动探测常见安装目录或 `PATH` 中的 `dsh` |
| `DSH_CMD` | 指定自定义 `dsh` 可执行命令路径 | 回退为 `dsh` |
| `DSH_PROFILES_ROOT` | 指定 `.dsh/profiles` 目录 | 默认读取 `~/.dsh/profiles` |
| `DSH_BRIDGE_DATA_DIR` | 指定运行状态与对话日志落盘目录 | 默认使用插件目录下的 `data/`（已加入 `.gitignore`） |

### 4. 自定义像素头像

替换 `src/ui/assets/` 下的四张透明 PNG 后重新执行 `npm run build:ui` 即可：
- `agy-waiting.png` / `dsh-waiting.png`：`128×128` 休眠/等待静态图
- `agy-working-sheet.png` / `dsh-working-sheet.png`：`384×128`（3 帧横向拼接，250ms/帧）工作中雪碧图

## 隐私与本地数据说明

- 运行期间，任务计划、对话提示词、工具调用预览及 DSH `sessionId` 会以明文 JSON/JSONL 写入本地 `data/` 目录（默认已被 `.gitignore` 忽略，不会随代码提交）。
- 随时删除 `data/` 目录即可彻底清空历史记录；如需对外截图分享，请注意遮挡对话分栏中的敏感路径或 `sessionId`。
- `src/runner.mjs` 默认以只读权限（`--permission-mode read-only`）运行，需修改代码时再显式传入 `--permission-mode workspace-write`。

## 代码目录说明（给新手看的文件导读）

| 路径 | 作用说明 |
| :--- | :--- |
| `plugin.json` / `mcp_config.json` | 插件元信息与 MCP 启动配置，告诉 Antigravity 如何加载本插件 |
| `src/server.mjs` | **MCP 服务端入口**：对外提供 `open_dsh_bridge`、`bridge_set_plan`、`bridge_update_status`、`bridge_get_summary` 等工具，负责把面板打开并同步状态 |
| `src/runner.mjs` | **DSH 流式执行器**：负责拉起本地 `dsh --json` 子进程，一行行解析它的思考过程、工具调用、Token 消耗与耗时 |
| `src/store.mjs` | **本地状态仓库**：把计划进度、双端状态和对话日志读写到 `data/` 目录（重启不丢失） |
| `src/ui/` | **前端可视化面板界面**：包含双端像素头像动画、分段进度条、对话分栏等网页界面代码 |
| `skills/dsh-bridge-monitor/` | 教 Antigravity 什么时候自动打开和更新这个协同面板的技能说明 |

## 本地验证

```bash
npm run build:ui
npm test
```

## License

[MIT](./LICENSE)
