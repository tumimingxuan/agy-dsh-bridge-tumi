# 当前路由设置 / Current route settings

从看板打开本机连接设置，输入运行 `npm run connections` 的终端显示的会话码。选择连接后点击 **测试当前路由**，阅读额度和客户端行为，再点击 **确认测试当前路由**。重扫、保存、切换页签和重启均不运行推理。

| 页签 | 操作 | 额度和结果 |
|---|---|---|
| DSH | 选择 DSH 已启用的 WorkBuddy 中国或国际提供商，选用或填入模型 ID | 可能消耗 WorkBuddy 积分。插件可能续写、在所选地区内换渠道或账号、刷新凭据后重发、执行启动定时任务。单账号也可能重发。 |
| Codex CLI | 使用已登录的 ChatGPT 订阅，选择隔离 CLI 默认模型或指定模型及推理强度 | 可能消耗订阅额度。CLI 仍可声明内建工具，只读沙箱允许读取，客户端可能在传输失败后重发。 |
| API | 选择独立 API 连接，按需拉取模型或点击 **测试当前配置** | 仅测试页面显示的 API，可能产生 API 调用费用。 |

账号路线无需独立 API Key。**高级：独立官方密钥测试（可选）** 单独测试已复核的官方直连。安装检查、模型列表、官方密钥与 API 页均单独显示。连接或模型改变后旧结果失效，保存后的条目不包含测通记录。

WorkBuddy 可在草稿中选择地区并填写精确模型 ID。已有主目录补丁时，确认后先进行本地等价检查，只有安全的生效配置才会派发。 [WorkBuddy 主目录补丁说明](./workbuddy-home-patch.md)

Bridge 每次确认只派发一轮，账号路线始终和付费直连分离。**模拟通过** 来自虚构 CLI 和回环。**调用成功，路由未核实** 表示 CLI 完成有效短回复，缺少可信路由证据。真实 WorkBuddy 或真实 Codex 订阅需要同时核实身份、终态和短回复。兼容性、鉴权或配置预检无法通过时，显示原因和 **受阻 · 未发出请求**。取消时单列进程树和临时资源清理证据，供应商可能已接受或计费。

Open the loopback Connections window and enter the session code from `npm run connections`. Click **Test current route**, review the client and quota notice, then select **Confirm current route test**. Rescanning, saving, switching tabs, and restarting never start inference.

- Select the existing WorkBuddy China or international provider and model in **DSH**. WorkBuddy can consume credits, continue an interrupted stream, resubmit after auth refresh or channel rejection, switch accounts within the same region, and run startup timers. Even a single account can resubmit.
- You can test a WorkBuddy draft without saving it. With a home patch present, confirmation runs a local equivalence check before any dispatch. [WorkBuddy home patches](./workbuddy-home-patch.md)
- In **Codex CLI**, use the existing ChatGPT sign-in with the isolated CLI default or an explicit model and effort. Codex can use subscription allowance, declare built-in tools and retry internally. The read-only sandbox permits reads. Bridge starts one short turn per confirmation.
- **API** tests only the selected API connection. **Advanced: dedicated official key (optional)** is a separate CLI test for reviewed official endpoints. Account routes require no independent key. Each test has its own result.
- **Simulation passed** uses fictional CLI data. **Call succeeded, route unverified** means the short reply reached a valid terminal state without verified route identity. Live verification requires trusted route evidence, a terminal state and the short reply. Incompatible sign-in, unsupported configuration or unconfirmed isolation can give **Blocked · No request sent**. Editing the tested selection clears the result. Cancelling may occur after the provider has accepted or billed the request.

版本、证据和复跑命令 / Versions, evidence and replay commands. [Round-five production launchers](./round5-plan-a.md)

## 对照与回执 / Comparison and receipts

在 **当前路由** 中，把当前设置进程解析的入口与同环境下的正常派单策略对照。独立启动的 AGY 可能使用不同环境。正常派单优先级命中相同入口时，显示设置页隔离预检读到的 CLI 版本。Windows 的 Codex Desktop 后备发现可能取决于日常用户配置，因此设置页无法安全确定对应的正常派单入口时显示未知。DSH 优先使用可信的 Desktop 或 npm 安装，选定后重新检测。Codex 可在本机终端运行 `npm run connections -- --select-codex` 来选用可信的 Desktop 内置 CLI 或独立 CLI。准确的版本、能力和来源检查仍适用。

The comparison uses the current settings process's environment. An independently launched AGY host may resolve a different installation. When the same entry takes precedence for both, the version comes from the isolated CLI check. On Windows, normal Codex Desktop discovery can depend on user configuration. Settings shows an unknown dispatch source when it cannot resolve that fallback safely. Choose a trusted Desktop or npm installation for DSH and rescan. For Codex, use `npm run connections -- --select-codex` to select a trusted Desktop-bundled or standalone CLI. Version, capability, and source gates still apply.

| 证据 / Evidence | 回执含义 / Receipt meaning |
|---|---|
| 登录 / Login | Codex 本机 CLI 的独立订阅登录预检。WorkBuddy 登录保持未知。 / The Codex CLI's separate subscription sign-in preflight. WorkBuddy sign-in remains unknown. |
| 命令完成 / Command completion | 分别显示未启动、退出码 0、失败和中断。 / Shows whether the model command never started, exited zero, failed, or was interrupted. |
| 模型响应 / Model response | CLI 结构化终态和有效短回复只形成 CLI 报告。夹具回复标明模拟。 / A structured terminal event and valid short reply are reported as CLI observations. Fixture responses carry a simulation label. |
| 可信路由 / Trusted route | 本机请求参数、登录预检、回复文本及 HTTP 200 无法建立供应商或订阅证明，回执显示未知。 / The receipt shows unknown without independent provider or subscription evidence. |
| 计费 / Billing | 无可信扣费或额度记录时为未知。 / Unknown without trusted billing or allowance records. |

Codex 测试使用 `--ignore-user-config`。隔离默认模型可能不同于日常默认。需要比较请求的模型时，在同一环境显式选用同一模型 ID。此选择只确定输入，响应中的实际模型身份仍需证据。

Codex probes use `--ignore-user-config`, so the isolated default model may differ from the normal default. Selecting the same explicit model ID aligns the request inputs. Actual model identity requires separate evidence. [Round-six results](./round6.md)

回执中的 `dispatches` 统计 Bridge 启动的模型命令。客户端是否发送、重试或计费属于独立证据。 / The receipt's `dispatches` counts model commands started by Bridge. Upstream requests, retries and charges require separate evidence.
