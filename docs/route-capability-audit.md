# 当前账号路由能力复核 · 方案 A 前

本文保留前次验收结论和各版本上游行为证据。发起条件已由 [第五轮方案 A](./round5-plan-a.md) 更新，文中的阻塞状态与截图属于旧版。

基线为本地 `main` 的 `c625dadaadc756b5a09167123dc97a781d8371fd`，评审输入为 `838bd56d53bb82564ccdc4db2704b98577cb92cb`。复核以评审第 2 条的失败不自动切号、重试或换模型，第 3 条的禁工具与隔离，以及第 4 条的一次确认至多一条推理为准。建连、输送同一响应和再次提交推理分别判断。

本次两条真实路线仍未通过验收。当前版本未接入可审核的真实启动适配器。生产页禁用 **测试当前路由**，显示具体原因和 **受阻 · 未发出请求**。保护接口也返回 `request: not_sent`，隔离仿真单独显示 **运行模拟**。官方专用 Key 与 API 页保留独立操作和回执。添加 Key 无法解锁账号路线。

## DSH 0.4.0-rc.2 与 WorkBuddy 0.8.8

从公开 npm 归档复核 `providerRetryPolicy()`，其唯一返回值为 `undefined`。它满足宿主接口形状。宿主外层 `llm-retry` 可通过临时 `--patch` 禁用，Bridge 的官方独立测试已有相应检查。真正的单次请求阻塞在 WorkBuddy 自己的代码。

| 路径 | 影响范围与证据 |
|---|---|
| `adapter.js` 的 `stream`、`recoverable` 与 `recovery.js` 的 `continuationMessages` | 单账号也适用。已开始的响应中断为 `TRANSPORT`，或正常收尾但只有思考、没有正文和工具，都会再跑一次 `streamRound`。第二次附带未完成草稿和续写指令，因此是新的模型请求。显式取消和 `max-tokens` 不走插件的这段续写。 |
| `sendAcrossAccounts` 的渠道拒绝 | 正文命中未获批渠道文字时，换会话标识并向原网关重发。同样拒绝且存在第二网关时，再走第二网关。`11128` 是源码记录的该类拒绝示例，分支入口匹配错误正文。国内部署有两个网关，国际部署只有一个。此分支可在单账号、同一模型内发生。 |
| `401` 或 `403` 的鉴权重发 | 渠道拒绝分支未匹配时进入。若强制刷新成功并取到新令牌，向同一网关用同一账号重发。刷新本身是认证操作，后续 POST 是另一次推理提交。 |
| 同地区账号轮换 | 只有存在另一可用账号时才换号。余额不足、账号窗口耗尽、限流和鉴权失败可促使尝试下一账号。按同一地区的账号列表执行，模型参数保持原值。中国区双网关行为独立于账号池。 |
| 插件启动副作用 | `index.js` 中的启动定时器约 8 秒开始续期与目录检查，约 15 秒开始签到。后续还有续期和可用性计划任务。宿主关闭重试不会关闭插件的这些任务。包中没有核实能同时关掉这些行为的公开探测模式。 |

离线夹具从已校验的 npm 归档提取实际适配器方法，替换所有网络、凭据与写盘边界。它测得正常 1 次，截断或纯思考后各 2 次，渠道拒绝换会话 2 次，持续拒绝且存在备用网关 3 次，401 与 403 刷新成功后各 2 次。单账号余额不足只发 1 次，双账号同一场景转第二账号共 2 次。取消及输出达上限各只发 1 次。这里的计数是模拟 POST，无法说明供应商受理或计费。 [WorkBuddy 0.8.8 公开归档](https://registry.npmjs.org/@huai_xin/dsh-workbuddy/-/dsh-workbuddy-0.8.8.tgz) [离线复跑脚本](./evidence/route-audit-workbuddy-fixture.mjs)

解锁需要受支持的 WorkBuddy 单次模式沿用现有账号，同时固定地区、账号、网关和模型。还须隔离插件后台活动、续写和重发，以及宿主工具、历史和外层重试。单账号限制只能消除换号，仍无法满足其他条件。

## Codex CLI 0.180.0

- **鉴权。** `forced_login_method="chatgpt"` 是支持的配置字段。该枚举接受多种 ChatGPT 类鉴权，包括 PAT 和 headers。`exec` 的本地限制校验在已有鉴权类型不匹配时可调用 `logout_with_message`。去掉环境 Key、代理和端点覆写，并固定内建 `openai`，可以收敛外部注入面。它们无法证明选中的请求使用已登录的 ChatGPT 订阅，也无法保证错误的现有鉴权状态只被拒绝而保持不变。 [鉴权实现](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/login/src/auth/manager.rs) [官方鉴权说明](https://learn.chatgpt.com/docs/auth)
- **正式 `exec` 的工具。** 空 cwd、`--ephemeral`、`--ignore-user-config`、`--ignore-rules`、禁网页和子代理，以及关闭 MCP、apps、plugins 和 shell，分别约束对应能力。模型能力声明、注册到本机路由的可调用工具、以及运行时权限是三层。`spec_plan.rs` 对模型声明了 `apply_patch_tool_type` 的情况仍注册处理器。只读沙箱约束文件权限，单靠它无法关闭注册、调用或其它执行路径。未核实适用于默认及指定模型的 `exec` 全工具禁用开关。 [工具注册和动态工具分支](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/core/src/tools/spec_plan.rs) [配置 schema](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/core/config.schema.json)
- **非受管 hooks。** 支持的单次 `--disable hooks` 转换为 `features.hooks=false`。该配置在没有插件 hook 源时关闭普通生命周期 hook 的登记。普通线程的旧 `notify` 命令走独立配置，启用插件时还要考虑其内建 hook。仅凭这一开关无法证明所有 hooks 和工具均关闭。 [CLI 特性开关](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/cli/src/main.rs) [Hook 引擎](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/hooks/src/engine/mod.rs) [普通与隔离会话的 hook 配置](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/core/src/session/mod.rs)
- **受管 hooks 与 App Server。** 实验性的 `isolatedDynamicTools` 配合新建临时线程、空环境、显式指令和空 `dynamicTools`，在版本源码会注册动态工具独占的空目录。客户端要先核实线程返回的隔离回执。公开协议保留受管 hooks，关闭必需 hooks 或加载失败可使启动被拒。受管约束也可限制临时配置。这个候选具备工具隔离能力，但没有证明所需的无 hooks、订阅限定及单次推理组合。没有运行 App Server 或调用 `account/read`。 [隔离协议](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/app-server/README.md#isolated-dynamic-tools-experimental) [线程初始化](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/app-server/src/request_processors/thread_processor.rs)
- **建连和推理。** WebSocket `generate=false` 预热不生成推理。HTTP 客户端的 5xx/传输故障重试可重新提交请求。另外，已产生输出但未完成的流也可以进入 `Sampling` 重试循环。循环会在重试条件满足时重新运行 sampling，可能从 WebSocket 切到 HTTPS。内建 `openai` 在 `model_providers.openai` 只采纳模型目录 URL，不能靠该配置节关闭重发。这里没有以纯建连重试或缺少事后身份回执作为阻塞。 [预热和请求构建](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/core/src/client.rs) [推理循环](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/core/src/session/turn.rs) [流重试](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/core/src/responses_retry.rs) [HTTP 重试](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/codex-client/src/retry.rs) [内建提供商合并](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/model-provider-info/src/lib.rs)

解锁需要受支持的工具执行与 hooks 禁用证明，遇到相冲突的策略须拒绝发起。还需要保留既有订阅的鉴权限制和可验证的单次推理提交约束。能够保证同一响应延续的重连可以保留。若这些发起条件得到验证，仅缺事后可信路由身份时，可报告「调用成功，路由未核实」。

## 复跑与证据

2026-12-30 在物理依赖副本和独立临时数据目录运行，Windows x64、Node.js `v24.22.0`、无头 Edge `159.0.4402.78`。生产界面场景以虚构 CLI 元数据启动设置服务且不注入模拟适配器。测试证明按钮禁用、Key 控件默认隐藏、保护接口返回未发出请求、账号/官方/API 三类回环计数不变，并且设置未写入。仿真场景使用明确的模拟动作和结果。

| 命令 | 结果 |
|---|---|
| `node scripts/build-ui.mjs` | 干净构建，292 ms，1,719,020 字节。 |
| `node scripts/selftest.mjs` | 严格正序 29 通过，119.064 s。 |
| `node scripts/selftest.mjs --reverse` | 严格逆序 29 通过，117.195 s。 |
| `node scripts/selftest.mjs --restricted` | 普通权限宿主的受限模式 29 通过，119.355 s。 |
| `node scripts/selftest.mjs --suite=connections-browser` | 19.202 s，三页签中英宽窄矩阵、真实入口的阻塞状态和模拟入口均通过，零未捕获页面异常。 |
| `node scripts/selftest.mjs --suite=connections-current-route --suite=connections-browser-cleanup --suite=cleanup-evidence` | 3 项通过。 |
| `node docs/evidence/route-audit-workbuddy-fixture.mjs <public-archive>` | 11 个虚构 I/O 用例通过。 |

复拍用 `DSH_BRIDGE_TEST_CHROME` 指定本机 Edge，`DSH_BRIDGE_TEST_SCREENSHOTS` 指定隔离输出目录。P1 的英文拒绝保持 1 项未验证，GBK 拒绝保持 2 项未验证。未知拒绝与严格模式下的英文拒绝分别按预期退出 1。未运行真实订阅或模型，未接入真实 WorkBuddy 账号或读其配置和凭据，未验证其它 CLI 版本。

- [中文宽屏 WorkBuddy 生产阻塞](./evidence/route-audit-dsh-blocked-zh.png)
- [英文窄屏 Codex 生产阻塞](./evidence/route-audit-codex-blocked-en.png)
- [中文宽屏 WorkBuddy 仿真](./evidence/route-audit-dsh-simulated-zh.png)
- [英文窄屏 Codex 仿真](./evidence/route-audit-codex-simulated-en.png)

## 上次临时副本残留

上轮 `exec_command` 在启动 PowerShell 之前拒绝针对单个已验证临时根的 `Remove-Item -LiteralPath … -Recurse -Force`。工具给出的理由原文只有 `rejected: blocked by policy`，未提供更细的策略归因。该拒绝没有运行删除命令。

本轮只读确认 `%TEMP%/bridge-round5-<fixture>` 仍在，顶层为 26 个目录和 13 个文件，包括隔离源码与构建副本、诊断夹具、假 home、浏览器取证、脱敏摘要之外的本地运行日志及已下载的公开源码/归档。上轮已单独解除任务创建的依赖联接和两条临时浏览器兼容联接。常用工作树和宿主目录不在该残留范围内。
