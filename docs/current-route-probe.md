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
