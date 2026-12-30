# 1.2.0 连接测通补验

独立验收发现的草稿密钥与 NTFS 联接反例见[后续修复与复验](round4-draft-verification.md)。

本轮从本地 main `333d1984c0672da0a5c3b33ab86bd823cc7687be` 继续。验收原文为本地 `origin/review/follow-up` 的 `8582d9c0456fbaddcdeaf58626f57289c4e465e2`。下表行号对应评审分支中的原始文件。上一轮 Windows 过程和基线证据保留在[第四轮复核](round4-verification.md)和[原 Windows 复核](windows-review.md)。

## 哪些条件开放成品的测通按钮

| 引擎 | 可用路径 | 降级条件和操作 |
| --- | --- | --- |
| DSH | 受信任的 `0.4.0-rc.2` CLI、已复核 headless 配置指纹、`deepseek-official`，模型 `deepseek-flash` 或 `deepseek-v4-pro`。勾选专用 API 测通，给该连接单独绑定 DeepSeek API 密钥，核对 Messages 地址和模型后点击 | 未知/不匹配的发行版本或配置、缺少密钥、Desktop 账号与插件路由，或未复核模型，显示相应原因。可检查官方安装或选受支持的直连模型，然后重新检测。原 provider 仍可保存用于正式派单 |
| Codex CLI | `0.180.0`、经检查的非托管 Windows/Linux 安装、可用的受保护存储、明确模型 ID，以及为该连接单独绑定的 OpenAI 平台密钥。用户看到 Responses 地址与费用提示后点击 | ChatGPT 账号与现有自定义 CLI 登录凭据不参与此探测。基于纯帮助和公开文档，不能确认标准 exec 有无条件禁用工具的模式。托管策略、不可判定策略、缺少明确模型或版本不匹配时可重新扫描或由管理员确认支持的环境。正式任务仍可跟随 CLI 配置 |
| API | 已保存在安全存储的目标绑定密钥、当前草稿专用密钥，或明确的匿名回环。兼容 Chat Completions，人工点击发送一次短提示 | 非回环 HTTP、凭据嵌入、重定向与缺少绑定均有相应错误。模型列表不可用时可手填模型 |

CLI 直连测通验证的是**用户明确选定的专用 API 路径**。它不能证明既有 ChatGPT、Desktop 或 DSH 插件登录可用。正式 runner 保留自身认证流程，读取同一已保存连接所指定的 provider、model 和 effort。账户路由之后的方案是等上游提供可证实的零工具、隔离会话和进程权限契约，再新增该登录路由的探测器。生产版本的 API 密钥安全存储仍为 Windows 用户 DPAPI，其他平台可用匿名 API 回环。

### 实际 CLI 查证

- 隔离环境中实测 DSH `--version` 为 `0.4.0-rc.2`，launcher 帮助列出 `--patch`、`--dump-default-config`/ `--dump-config`。headless 帮助列出 stdin、`--json`、`--permission-mode`、`--approval-policy`，会话续接需显式 ID。上游明确默认模式写会话文件，且配置中有工具。成品在空临时目录之外设置专用临时 home，不续接旧会话。对已复核的出厂组合先做无启动配置转储，再验证合成后的覆盖确实关闭相应工具、原凭据服务与重试，并把直连固定到临时回环闸门。[DSH 纯帮助参考](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/cli-help.md) · [headless 会话和认证](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/bundle/headless/README.md) · [官方直连适配器](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/llm/llm-deepseek/README.md)
- 本机临时目录使用真实 DSH 二进制做无启动转储。原组合摘要为 `588cc0c4a0f0938305a65c07eed009a436cc65a7e13e9b2dff5e627b9ef7b846`，无启动合成复查退出 0，确认 shell、文件工具、重试、认证和项目指令相关条目关闭，转发入口为回环。操作只核对配置结构，不运行 CLI 交互或模型。
- 隔离环境中实测 Codex `0.180.0` 纯帮助。公开选项支持 `exec`、`--ephemeral`、`--ignore-user-config`、`--ignore-rules`、`--no-read-memories`、`--no-subagents`、`--sandbox read-only`；`debug models --help` 明确 `--bundled` 跳过网络刷新。只读和临时模式不能证明所有内置工具都不暴露。成品使用受审的自定义 Responses gateway，跳过用户配置，禁用插件、MCP、搜索及 hooks，使用临时凭据存储，并通过独立回环闸门拒绝传递任何工具声明或工具调用事件。未证实的安装保留本地检查。[Codex 命令行参考](https://learn.chatgpt.com/docs/cli/reference) · [配置与重试选项](https://learn.chatgpt.com/docs/config-file/config-reference) · [零工具上游需求](https://github.com/openai/codex/issues/60069) · [Windows 托管策略位置](https://learn.chatgpt.com/docs/enterprise/windows-deployment)
- 两种 CLI 只获得本次回环闸门的随机票据。生产后端把真正的专用 API 密钥附到固定 HTTPS 目的地，只发送固定短提示与明确模型 ID。外发的请求重新构造，不转发 CLI 的上下文或工具。返回只接受纯文本 OK；工具项、异常、空回复、其他文本或 CLI 缺少成功终态都会失败。探测工作区始终要求为空，CLI 临时 home 允许有自身运行状态并在结束时清理。[OpenAI Responses 参数与事件](https://developers.openai.com/api/reference/python/resources/responses/methods/create) · [DeepSeek 模型 ID](https://api-docs.deepseek.com/api/list-models/) · [Messages 兼容性](https://api-docs.deepseek.com/guides/anthropic_api/)

## 连接设置逐条覆盖

| 原文位置 | 要求 | 本轮实现与证据 |
| --- | --- | --- |
| `connection-settings.md:3,7,9–22` | AGY 主控、看板顶栏、宽抽屉/窄全页、三页签、文字与键盘 | 设置从独立本机窗口打开，关抽屉恢复任务、对话、焦点、固定和滚动。真实 MCP 返回打包看板，Chromium 模拟宿主验证链接消息与面板状态。真实 Antigravity 生产宿主待验收 |
| `:26` | DSH 发现、版本/模型/来源和明确路由 | 现有发现分支，直连与已知插件路由按实际 ID 显示，官方模型可选也可手输；截图、浏览器保存、重启和正式模仿派单均通过。探测只走上表受支持路径 |
| `:27` | Codex 发现、重扫、可信路径、模型与推理设置、登录边界 | 使用本机交互式终端选择二进制和图形恢复；清空其他 home 后读版本和内置模型目录，正式任务可跟随或显式设置模型。不能由文件存在推断真实登录，页面标为未知。仿真 CLI 测试路径含空格、模型保存重启和派单 |
| `:28` | API 多连接、默认、地址规范、能力匹配、在途快照 | Chat Completions 多连接、预设、手填、拉模型、草稿和独立默认。已启动任务保留启动快照，之后任务选新配置。继续覆盖旧匿名与安全拒绝 |
| `:32–33` | 本地检查不推理；用户主动探测；隔离不足时降级 | 上表给出逐引擎成品条件。本地安装/配置及本机目录缓存读取不请求模型。三页签探测都由受保护按钮或测试对等入口触发；外发不含历史、文件、工具或其他引擎凭据 |
| `:34` | 单次/期限、失败分类、请求与配置版本、迟到无效 | 三路径均限制调用和输出。CLI 模拟覆盖成功、未登录、取消、超时、401、404、429、空/回显，以及 Codex 托管和版本降级。CLI 两组在途修改所选模型时旧响应返回 STALE_CONFIG，正式任务重启后读取新值；API 的浏览器夹具在请求中依次更改 provider、地址和模型并释放晚到响应，新草稿保持尚未测通，正式任务用另一个保存的默认配置 |
| `:35` | 自有进程回收、清理结果、无历史和统计污染 | CLI 等待自有子进程证据，未知或失败显示清理告警。API 只确认本机请求中止。结果和请求留在设置进程，测试检查既有假历史不变、没有任务污染，取消后的迟到回包不会产生成功 |
| `:39` | 可信交互、普通模型工具隔离 | stdio MCP 仅提供看板功能。顶栏 `ui/open-link` 只传回环入口，真实敏感操作走交互终端发码的独立页面。后端校验 Host、Origin、Sec-Fetch-Site 和会话码。任意命令、自定义文本、可执行路径和凭据引用不在请求允许字段中。如果生产宿主拒绝链接，应手动打开页面显示的回环地址 |
| `:40–41` | 明确凭据绑定、持久化、无泄漏和删除 | 两个 CLI 专用凭据和普通 API 连接独立绑定到连接 ID、引擎/服务商和地址。复用 Windows DPAPI 与原子写入。不会读取 CLI 认证文件或继承环境密钥。无合规存储时安全报错，尚未实现其他平台的预设安全引用 |
| `:42–43` | 远端 HTTPS、无自动跳转、最小环境、显式派单 | 固定 HTTPS 专用 CLI 目的地；现有 API 路由允许明确选中的匿名回环。子进程只拿本次票据，远端重定向拒绝。模型、provider、effort 和默认项按原权限分离，AGY 用 `--engine ... --connection ...` 显式选择。试探独立密钥不改变正式任务的认证配置 |
| `:47,49–52` | 仿真先行、预算、错误、宽窄双语、验收证据 | 三页签真实设置请求和正式解析由隔离仿真 CLI 与本机回环服务验证。测试真实供应商和登录需要另行授权。测试用临时回环地址与虚构密钥，证据见本页下方 |

## Windows 复核原文覆盖

| 原文位置 | 本轮回执 |
| --- | --- |
| `round4.md:3,9–13` | 基线参见上一轮独立复核。保留原 Windows 文档。普通、含空格和祖先目录拒绝枚举的干净副本从无 dist 开始，锁定依赖均为 99 个，构建产物一致 |
| `:19–25,27,31` | 普通 Windows 两次实际进程树停止场景分别退出 130/124，确认直属、自有后代及旁路。五个故障分别断言 `tree_stop_rejected`、`tree_stop_denied`、`direct_exit_unobserved`、`tree_stop_timeout`、拒绝下超时。一并检查唯一终态。无提权或按名终止 |
| `:32` | 受限模式明确标记两项 UNVERIFIED 仍校验其他不变量。非权限退出模拟仍退出 1，后续 Codex 套件照跑。严格模式对确定权限拒绝也返回 1 |
| `:33` | 保留分套件夹具和失败汇总，正式正序、逆序、选跑 MCP、浏览器和 CLI 套件均用于复核 |
| `:34` | 仅保留脱敏的版本、状态、耗时及下方模拟截图。办公室原受限运行账号和商业服务待独立验收 |

## 复跑与截图

Windows 11 Pro `26300` 普通用户，Node `24.22.0`、npm `11.19.1`、esbuild `0.25.12`、Chromium `159.0.8154.113`。以 `2542f715b1115ae6d61286a625eb25b33bf84353` 在三个干净导出中验证。祖先目录限制时 Node 枚举返回 `EPERM`，入口仍可读，构建成功，之后恢复临时 ACL。三份构建 SHA-256 均为 `C6659FCF9012B35252B86F4F6411A0E5527F818118A83ED58C6F0BAE2227D1D4`。

| 自测 | 回执 | 退出码 |
| --- | --- | ---: |
| 普通目录，严格正序 | 27 PASS，0 FAIL，0 UNVERIFIED，0 SKIP | 0 |
| 含空格目录，严格逆序 | 27 PASS，0 FAIL，0 UNVERIFIED，0 SKIP | 0 |
| 临时受限 ACL 构建后恢复，用可控拒绝跑显式受限模式 | 25 PASS，0 FAIL，2 UNVERIFIED，0 SKIP | 0 |
| 受限模式模拟未知故障 | 1 PASS，1 FAIL，0 UNVERIFIED，0 SKIP | 1（预期） |
| 严格模式模拟已识别的拒绝 | 1 PASS，1 FAIL，0 UNVERIFIED，0 SKIP | 1（预期） |

普通路径的 Windows 实机取消约 183 ms，10 秒超时阈值后约 216 ms 退出。含空格路径分别约 178 ms、245 ms。CLI 仿真取消与超时实测自有进程回收并验证每次只外发一条短请求，CLI 测试用加速限时，生产默认 20 秒。API 默认 20 秒超时在本地回环实测。远端计费与停止执行状态不由本地回收结果断言。

```powershell
npm.cmd ci --offline --ignore-scripts --no-audit --no-fund
npm.cmd run build:ui
$env:DSH_BRIDGE_TEST_CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
npm.cmd test
node scripts/selftest.mjs --reverse
node scripts/selftest.mjs --restricted --simulate=restricted
node scripts/selftest.mjs --restricted --simulate=unexpected --suite=stop-cancel --suite=codex-incomplete
node scripts/selftest.mjs --simulate=restricted --suite=stop-cancel --suite=codex-incomplete
node scripts/selftest.mjs --suite=mcp --suite=connections-cli --suite=connections-browser
```

设置 `DSH_BRIDGE_TEST_SCREENSHOTS` 到输出目录可重新生成截图。 [看板宽屏 EN](evidence/dashboard-drawer-wide-en.png) · [看板窄屏中文](evidence/dashboard-drawer-narrow-zh.png) · [DSH 宽屏中文](evidence/connections-wide-zh.png) · [Codex 窄屏 EN](evidence/connections-narrow-en.png) · [API 宽屏 EN](evidence/connections-wide-en.png) · [API 窄屏中文](evidence/connections-narrow-zh.png)
