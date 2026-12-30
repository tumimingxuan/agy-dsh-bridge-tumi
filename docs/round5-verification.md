# 第五轮前次复核 · 当前路由与 Windows 回归

本文记录方案 A 之前的行为和回归结果。当前生产适配器、发起条件及独立复验步骤见 [第五轮方案 A](./round5-plan-a.md)。

后续复核纠正了 WorkBuddy 重发归因，并补充 Codex 工具注册、hooks 和重发的版本证据。当前设置页在发起前禁用真实账号探测。 [路由能力复核](./route-capability-audit.md)

实测日期 2026-12-30。Windows x64、Node.js `v24.22.0`、Edge `159.0.4402.78`。原工作树 `main` 起点为 `f83a0e924b147fa5686798de8993d908b974f49c`。本地记录的 `origin/review/follow-up` 为 `838bd56d53bb82564ccdc4db2704b98577cb92cb`，共同祖先为 `5d552ea66b018691d2ecf5f09e5c4bc4bf20d691`。评审至共同祖先的三次提交只改了文档。逐条以评审 `docs/current-route-probe.md` 的使用入口、实现 1–5 和 A–E，以及 `docs/round5.md` 的两项 P1 和验证矩阵为验收用例。主线 `PRINCIPLES.md`、`GOALS.md` 和原研究、草稿及联接对照保持原文。

## 发起前的能力判定

仅运行隔离目录中的 DSH `--version`、`--help`、`--profile headless --help` 以及 Codex `--version`、`exec --help`。本机插件版本来自安装包清单的名称、版本字段。WorkBuddy 行为复核的是公开 npm `0.8.8` 归档，SHA-256 为 `c8fb4cfa45e730845b9737c3b9bd43288e49cd1359b067ed311747cc27919f9a`。没有启动真实账号、解析或搬运认证材料，也没有跑模型。测试中的 CLI、模型、凭据、服务和请求均为虚构。

| 条件 | DSH 0.4.0-rc.2 + WorkBuddy 0.8.8 | Codex CLI 0.180.0 |
|---|---|---|
| 复用正式入口及目标 | 正式 runner 解析 WorkBuddy 中国或国际 ID，选择 headless、模型和强度。插件注册两个地区的明确 provider。 | 正式 runner 与设置共享官方 CLI 发现、包装器解析、显式模型及强度解析。默认模型不传模型参数。 |
| 空 cwd、新会话、历史隔离 | headless 接受空 cwd、JSON 和只读权限。省略 `--session-id` 启动新任务。`--patch` 可覆盖插件栈，仍需证明各持久化组件和目标插件副作用受到限制。 | `--ephemeral`、`--ignore-rules`、`--no-read-memories`、`--ignore-user-config`、空 cwd 和不使用 `resume` 支持隔离。帮助明确忽略用户配置仍通过原 `CODEX_HOME` 鉴权。 |
| 沿用登录，禁止密钥、代理和计费回退 | WorkBuddy 的数据与账号由插件在 DSH 主目录内管理。清空主目录无法沿用账号。保留主目录并只指定 provider/model 仍允许插件在认证故障后尝试同区其他账号。 | 最小子进程环境可排除 API Key、代理、地址覆写及其他引擎变量。固定内建 `openai` 可避免自定义 provider。官方 `forced_login_method="chatgpt"` 在已有登录类型不符时可能触发退出，尚缺无副作用的强制订阅组合证据。系统凭据库与文件存储两种登录都未实测。 |
| 禁止工具、扩展、后台行为 | 已有专用官方直连测试以经审查的默认 patch 禁用工具和 `llm-retry`，并使用临时主目录。套用该 patch 会移除账号路线所需组件，挂载真实插件又会安装自己的续期和签到定时器。公开 `apply(ctx)` 显示启动后约 8 秒续期、15 秒自动签到。 | `--web-search disabled`、`--no-subagents`、清空 MCP 服务和局部禁用 apps/plugins/hooks 是分项控制。只读沙箱控制执行权限。在 v0.180.0 的 `spec_plan.rs` 中，模型声明 `apply_patch_tool_type` 时仍会注册文件工具。未找到覆盖默认及指定模型的公开 CLI 全工具关闭组合。内部宿主 `ToolPolicy` 的存在不足以证明 CLI 用户可以启用该边界。 |
| 每次确认至多一次推理 | `providerRetryPolicy()` 返回 `undefined`。临时 patch 可以禁用宿主 `llm-retry`。插件自己的截断续写、同账号换会话或刷新后重发、多账号轮换分别独立于该组件。 | WebSocket 预热使用 `generate=false`，属于建连。HTTP 请求重试和输出流断开后的 sampling 重试可以再次提交推理。内建 `openai` 的配置合并只采纳模型目录 URL，无法通过该配置节覆写重试值。 |
| 结论 | **真实 WorkBuddy 阻止发起，未验证。** 需要插件公开的仅目标账号、单次推理、禁用后台活动与额外扩展的运行方式。 | **真实 Codex 订阅阻止发起，未验证。** 需要公开的全工具关闭、无副作用的订阅限定与单次推理保证。安全的纯建连或传输重连可兼容。 |

公开证据见 [WorkBuddy 0.8.8 公开包](https://registry.npmjs.org/@huai_xin/dsh-workbuddy/-/dsh-workbuddy-0.8.8.tgz)、[WorkBuddy 数据结构说明](https://github.com/2424830124/dsh-workbuddy#数据存在哪)、[Codex 官方鉴权文档](https://learn.chatgpt.com/docs/auth)、[Codex 0.180.0 配置 schema](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/core/config.schema.json)、[工具注册](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/core/src/tools/spec_plan.rs)、[内建提供商合并和重试策略](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/model-provider-info/src/lib.rs)、[HTTP/SSE 推理请求](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/codex-api/src/endpoint/responses.rs)及[连接预热](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/core/src/client.rs)。

Codex 0.180.0 的另一个候选是实验性的 App Server `isolatedDynamicTools`。公开契约支持空环境、临时线程、显式指令和发起前隔离回执，同时保留受管 hooks。版本源码的原始 `thread/start` 可用空 `dynamicTools` 初始化动态工具独占注册表。`account/read` 可提供账号类型，但返回信息还可能含身份字段，受管账号场景也可能触发路由发现。这个模式与正式派单的 `exec` 不同。本轮只审阅协议和源码，未启动 App Server。采用该模式仍需验证无 hooks 或其他非模型操作、只用订阅、且推理不会重发。 [Codex 0.180.0 App Server 隔离与鉴权协议](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/app-server/README.md#isolated-dynamic-tools-experimental)

评审第 2 条要求「未登录、插件不可用、积分耗尽、限流或模型无权限时给出针对性提示，不能自动切号、重试或换模型」。第 4 条要求「每次确认至多一条推理请求」。Bridge 使用活动请求门控和请求 ID 防止重复派发。建连、输送同一次响应和重新发送一次推理分别判断。当前阻塞基于工具、鉴权和插件行为的证据，以及推理重发边界无法确认。它随审核过的运行能力解锁，无固定版号黑名单、设置开关或独立 Key 替代。发起条件与回执独立。兼容环境完成短回复但缺少可信身份时，界面应显示「调用成功，路由未核实」。

生产与仿真共用 `settings-server` 鉴权、`connections` 请求解析和版本、runner/engines 的 CLI 和模型解析、`connection-checks` 的生命周期及 `cli-probe` 的固定提示、输出上限、取消、清理和终态校验。虚构夹具独有本机回环、受限 CLI 启动计划和身份回执。适配器注入只在测试构造中使用。设置 RPC、MCP、配置文件和环境变量均不能启用仿真。真实设置进程没有已审核的账号启动适配器。

## A–E 与脱敏回执

| 项 | 验证结果 |
|---|---|
| A | 没有 API 条目即可发起 WorkBuddy 夹具。选择明确的地区、模型，插件通道计数恰为一次。换模型后，新测试使用新模型，旧结果失效。 |
| B | 没有 API 条目即可发起 Codex 夹具。默认与明确模型均验证，正式测试入口和设置解析使用同一 CLI。 |
| C | 同存虚构环境 Key、官方专用 Key 及订阅夹具，账号路线的 API 和官方中继计数不变。子进程拒收无关环境 Key，回环不带授权头。原绑定 Key 与匿名 API 用例通过。 |
| D | 覆盖未登录、插件禁用、额度耗尽、模型无权限、认证过期、限流、缺终态、短回复不符、身份缺失或错误、重复请求 ID、取消、超时、启动准备和已发出请求期间改配置、改模型和迟到回复。 |
| E | 受保护网页实际点击两条模拟路线，页上不要求 API Key。验证两条 route 的切换与迟到回复、重启状态、12 组布局及无未捕获脚本错误。MCP 工具表没有连接配置或探测权限。 |

| 回执 | 脱敏路线与模型 | 耗时 | 终态 | 回退 |
|---|---|---:|---|---|
| 模拟 WorkBuddy | `@huai_xin/dsh-workbuddy/cn` · `fictional-wb` | 312 ms | completed | 禁用，回环记录 1 次 |
| 模拟 Codex 默认 | `codex-cli` · `fixture-default` | 849 ms | completed | 禁用，回环记录 1 次 |
| 模拟 Codex 指定 | `codex-cli` · `mock-codex` | 257 ms | completed | 禁用，回环记录 1 次 |
| 真实 WorkBuddy | 已选地区和模型 · 未运行 | 未知 | 未观察 | 启动阻止 |
| 真实 Codex 订阅 | 默认或指定模型 · 未运行 | 未知 | 未观察 | 启动阻止 |

## 修前、修后与复跑

原版隔离副本的普通权限 Windows 取消和超时通过，原版 Edge 三页签也通过。评审环境中的受限进程树拒绝与 CDP 超时没有在普通运行中自然出现。用诊断副本重现了两项机制问题。

| 场景 | 修前诊断 | 修后 |
|---|---|---|
| 本地化权限拒绝 | 将 `restricted` 夹具改为 taskkill 替身，向 stderr 写 GBK `原因: 拒绝访问。` 且返回 1。去掉原夹具直接生成的拒绝标记。旧版读不到有效标记，取消期望 `confirmed`，实际 `failed/tree_stop_rejected`。 | 同样 GBK 诊断使取消 130、超时 124 正确记为 2 项 UNVERIFIED。直接子进程退出，后代及旁路存活，单条终态。英文拒绝也是 UNVERIFIED。UTF-8、GBK、Big5、UTF-16、结构化 `EACCES` 与未知诊断有回归。未知仍 FAIL，严格模式的明确拒绝仍 FAIL。 |
| 页面首错与清理 | 在原浏览器脚本首个布局操作后注入页面异常，在实际关闭后注入清理异常。旧 `finally` 只报告清理失败。 | 独立检查页面失败、仅清理失败、两者均失败与清理超时。首错阶段和耗时在前，逐项清理结果在后，去掉异常正文、票据、账号与内部路径。 |

以下命令在独立副本执行。完整回归使用单独的临时数据目录，Edge 使用自己的临时用户目录和回环地址。干净构建副本含空格路径，复制既有依赖并重新生成单文件。全量计时为本机三次回归并发执行的墙钟时间。

| 命令 | 结果 |
|---|---|
| `node scripts/build-ui.mjs` | 退出 0，209 ms，1,719,020 字节。MCP 逐字节比较通过。 |
| `node scripts/selftest.mjs` | 29 通过，0 失败，0 未验证，0 跳过，94.990 s |
| `node scripts/selftest.mjs --reverse` | 29 通过，0 失败，0 未验证，0 跳过，93.808 s |
| `node scripts/selftest.mjs --restricted` | 普通权限本机运行受限模式，29 通过，0 失败，0 未验证，0 跳过，95.032 s |
| `--restricted --simulate=restricted --suite=stop-cancel` | 英文拒绝，退出 0，1 UNVERIFIED |
| `--restricted --simulate=restricted-zh --suite=stop-cancel --suite=stop-timeout` | GBK 拒绝，退出 0，2 UNVERIFIED |
| `--restricted --simulate=unexpected --suite=stop-cancel --suite=stop-timeout` | 未知原因，预期退出 1，2 FAIL |
| `--simulate=restricted --suite=stop-cancel` | 严格模式已知拒绝，预期退出 1，1 FAIL |
| `--suite=connections-current-route --suite=connections-browser-cleanup --suite=cleanup-evidence` | 3 通过 |
| `--suite=connections-browser` | 1 通过，中英 × 宽窄 × 三页签，0 未捕获脚本错误 |

表内参数以 `node scripts/selftest.mjs` 开头。浏览器验证前设置 `$env:DSH_BRIDGE_TEST_CHROME` 为可信本机 Edge 可执行文件路径。重拍则设置 `$env:DSH_BRIDGE_TEST_SCREENSHOTS` 为新的临时目录。清除整套 Windows 用户环境的额外尝试中，Edge 未在期限内开放 CDP。通过的浏览器运行使用普通 Windows 运行环境和新建用户目录，无真实账户或业务页面。真实账号、外部服务商请求和其他操作系统仍未验证。

原草稿和 NTFS 联接对照见[第四轮草稿与联接复核](./round4-draft-verification.md)。本轮证据只含虚构设置与回环结果。 [脱敏自测摘要](./evidence/round5-selftest.txt)

- [中文宽屏 · WorkBuddy 模拟通过](./evidence/round5-connections-wide-zh.png)
- [英文窄屏 · Codex 默认模型模拟通过](./evidence/round5-connections-narrow-en.png)
- [英文宽屏 · 独立 API](./evidence/round5-connections-wide-en.png)
- [中文窄屏 · 独立 API](./evidence/round5-connections-narrow-zh.png)
