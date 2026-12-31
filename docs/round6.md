# 第六轮离线复核 / Round-six offline verification

公开基线 `65db9d0220917647bbb304ff9d88ea230ce9e86d` 与原本地主线的树均为 `8981125a4fc0e096a541e76776a242355d058a23`，共同祖先为 `5d552ea`。评审来源为 `origin/review/follow-up` 的 `52760bf646b5d9d0099d05ff73addeae092bbef5`。旧回执与防重状态延续。 [本轮实机表](./live-route-acceptance.md) · [历史回执](./round5-plan-a.md)

The public base and prior local main had identical trees and different histories. The follow-up review was read at `52760bf`. Both account routes have zero live confirmations and dispatches this round. [Live acceptance table](./live-route-acceptance.md)

## Windows 进程清理 / Windows process cleanup

桌面评审记录两项 `tree_stop_rejected`，原分类器漏掉简体中文 `错误: 拒绝访问` 与英文 `ERROR: Access is denied.`。复核按完整的英文或中文错误及原因行识别，覆盖 UTF‑8、Windows 中英文代码页及 UTF‑16。测试仅要求验证由测试启动的进程：严格模式中直系及后代都退出，旁路任务继续运行。受限模式只有操作系统明确拒绝权限时才能标 `UNVERIFIED`。其他退出码 1 仍失败。原生权限样例来自为自身禁止终止的短命夹具，系统工具仅针对该夹具；测试确认权限诊断及其自行退出。

The review recorded two `tree_stop_rejected` failures and two dropped, complete English and Simplified Chinese error lines. The parser recognizes the complete error or reason lines across common Windows encodings. Strict runs require the owned direct process and descendant to exit while the bystander survives. Restricted runs can report `UNVERIFIED` for explicit permission denial. An owned fixture applied a termination restriction to itself so the tests could classify real `taskkill` output and confirm the fixture's self-exit.

## 安装、设置与证据 / Installations, settings and evidence

受保护的设置页对照同环境下的正常派单与设置试验，展示安装来源、CLI 版本、配置档、登录上下文、模型选择与可信入口设置方法。Windows Codex Desktop 后备入口可能取决于普通用户配置，设置页无法确定时显示未知。Codex 隔离试验忽略普通用户配置，默认模型可能与正常派单不同。受审 DSH、WorkBuddy 和 Codex 版本、路径来源、策略、只读隔离及确认门控仍适用。

设置页与回执分别表示登录预检、命令完成、CLI 报告的模型响应、可信路由核实和计费核实。HTTP 200 仅代表设置请求成功返回。模拟、客户端输出和有效短回复均不提供可信路由或计费证明。离线浏览器使用虚构 CLI、回环设置服务和临时浏览器配置档。 [中英文操作说明](./current-route-probe.md)

The protected page compares normal dispatch with the settings probe in the same environment and shows the CLI source and version, profile, login context, model selection, and supported path. The Codex isolated default may differ from the ordinary dispatch default because the probe ignores user configuration. CLI sign-in, command completion, CLI-reported response, trusted route verification and billing are separate evidence fields. An HTTP 200 and a synthetic or client-reported reply leave trusted identity and billing unknown. [Fictional WorkBuddy screenshot in Chinese](./evidence/round6-workbuddy-zh.png) · [Fictional Codex screenshot in English](./evidence/round6-codex-en.png)

## WorkBuddy 生效配置差异 / WorkBuddy effective configuration differences

`WORKBUDDY_CONFIG_MISMATCH` 可附加固定类别，例如基准入口、生效插件入口、行增减或行顺序，以及插件、工具、模型与路由、鉴权或运行配置。夹具验证只返回类别、保留零派发并维持完整表等价比较。重复 ID、异常格式和不明来源转储保持未核实。归档与回执不含原始配置、路径、账号、模型清单或转储。

上次恢复实体依赖根后的脱敏回执只记录了等价检查失败。现有真实主目录转储无法保证避开凭据、认证文件和账户状态，因此本轮在该步停止。实际差异类别仍未知。没有实施兼容变更。本轮原生对照使用 DSH Desktop 的配置查看模式、虚构主目录和网络拦截，只载入待比较的配置数据。

`WORKBUDDY_CONFIG_MISMATCH` can carry fixed categories for baseline or effective plugin entry, row membership or order, and plugin, routing, tool, auth, runtime or other configuration. Fixtures cover category-only receipts and zero-dispatch rejection. The previous real mismatch receipt contains no category. Examining the real home would require a verified boundary excluding credentials and sign-in state, so the local category remains unknown. The native contrast uses a fictional home, network guard and view-only DSH commands.

## 复跑 / Replay

在两个干净归档中从 npm 离线缓存安装锁定的依赖，分别将 `TEMP` 和 `TMP` 指向测试创建的物理目录与其 NTFS 联接。用 `node scripts/build-ui.mjs` 构建，并指定本机测试浏览器 `DSH_BRIDGE_TEST_CHROME`。使用 `node scripts/selftest.mjs`、`--reverse`、`--restricted` 复跑 29 项。异常注入在 `stop-cancel` 和 `stop-timeout` 上使用 `--simulate=restricted`、`--simulate=restricted-zh` 和 `--simulate=unexpected`。原生离线对照运行 `node docs/evidence/route-home-patch-offline.mjs "<受审 DSH Desktop 安装目录>"`，配置夹具由脚本自行创建。 [逐项结果与构建摘要](./round6-results.txt)

Install locked dependencies from an offline cache in clean source archives. Build with `node scripts/build-ui.mjs`. Run the self-test in normal order, with `--reverse`, and with `--restricted`, using a physical scratch directory and an owned Windows junction for `TEMP` and `TMP`. Set `DSH_BRIDGE_TEST_CHROME` to the trusted test browser. The settings interactions exercise the real UI and protected local server against fixture clients. The host-specific AGY workflow and the live providers remain untested this round. [Per-suite results](./round6-results.txt)
