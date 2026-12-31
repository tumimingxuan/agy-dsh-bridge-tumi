# 第五轮方案 A / Round-five production launchers

方案 A 更新了第五轮评审第 2 和第 4 条中的单次边界。Bridge 在保护设置页每次确认后最多启动一个模型进程、提交一轮固定提示，不重试、换号、换模型或切到付费直连。客户端内建的传输和账户行为按路径披露。此前 [WorkBuddy 和 Codex 版本审计](./route-capability-audit.md)保留了行为归因及旧版结果。离线回归使用虚构回环，单独获准的真机验真结果见下文。

Plan A limits Bridge to one model process and one fixed turn per confirmation. The client may perform its own recovery, retries and account work. Offline regression used fictional CLI processes and loopback. The separately authorized live check is recorded below.

## 发起条件与隔离 / Preflight and isolation

| 路由 / Route | 发起前 / Before dispatch | 边界 / Limits |
|---|---|---|
| DSH `0.4.0-rc.2` + WorkBuddy `0.8.8` | 复用正式 CLI、插件入口和模型解析。临时 headless 配置档只包含两套审核过的核心包和所选地区使用的 WorkBuddy 插件。禁用工具模块、网页、子代理、MCP、无关提供商和宿主重试。工具允许列表为空，通用凭据、存储和会话日志限于临时目录。有主目录补丁时，确认后才对照完整生效表、检查源与状态。有 `.env` 或无法证明等价时零派发。 | WorkBuddy 自管已登录会话，Bridge 不读取凭据。插件可能续写、同账号换会话或网关、刷新后重发、同区换账号或执行启动定时任务。单账号也可能重发。 |
| Codex CLI `0.180.0` | 复用正式 CLI 与模型解析。用官方 `login status` 确认当前登录方式和唯一可用的 ChatGPT 认证来源，再固定文件或系统密钥环后端。拒绝 Key、其他鉴权、未知状态和认证来源歧义。检查托管策略及 `.env`。固定官方 ChatGPT 后端和内建提供商，隔离当前目录和用户设置，禁 MCP、网页、记忆、shell、apps、plugins、hooks、子代理、历史和项目说明。空模型由隔离 CLI 选择，指定模型及强度传入该次执行。 | 不使用可能注销现有账号的 `forced_login_method`。登录方式无法证明实际计费计划、账号或执行模型。CLI 仍可能声明内建工具，只读沙箱允许读取，请求可能内部重试。WebSocket `generate=false` 预热属于建连。 |

The DSH session uses a disposable named profile with the reviewed WorkBuddy version. A global patch, home environment file, different bundle, or unavailable plugin can block launch. The Codex launcher pins the built-in provider to the official ChatGPT backend and uses CLI login status to select a unique active ChatGPT credential source. Managed policy, a wrong login mode, an ambiguous or unreadable credential source, or a home environment file can block launch. The capability checks do not open either environment file. Neither route needs an independent API key. [DSH profile reference](https://github.com/deepseek-ai/deepseek-harness/blob/master/apps/cli/reference/README.md) [Codex login implementation](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/cli/src/login.rs) [Codex environment loader](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/arg0/src/lib.rs) [Codex 0.180.0 settings schema](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/core/config.schema.json)

两路使用空临时 cwd、新会话、只读沙箱、固定短提示和约 20 秒时限。子进程环境白名单排除注入的 Key、代理和端点。Windows 上取消或超时触发进程树停止，目录和 DSH 配置档独立记录清理。回执中的 `dispatches` 是 Bridge 模型进程启动计数，`request: launched` 表示已交给 CLI，客户端或供应商的实际接收次数未知。缺乏证据时不要将直接子进程退出解释成整树清理成功。Bridge 不回显原始输出、账号或认证资料，不创建正式任务，也不保存测试回执。

**Simulation passed** is a fixture result. **Call succeeded, route unverified** requires a valid terminal and the expected short reply. The reviewed NDJSON formats provide no trusted per-run provider or subscription attestation the adapter can use. A live result would also require trusted evidence for the selected route. Model text and user-supplied fields cannot supply that evidence. Preflight rejection reports **No request sent** and zero model launches. The optional official Key probe and API tab retain their own results.

## 独立复验 / Independent replay

从隔离副本的仓库根目录运行以下命令。设置 `DSH_BRIDGE_TEST_CHROME` 为受信任的 Edge 可执行文件，若需要截图，将 `DSH_BRIDGE_TEST_SCREENSHOTS` 设为新的临时目录。使用隔离数据和浏览器档案。浏览器测试禁止外部解析，CLI 夹具只向本机回环发送虚构数据。

| 2026-12-31 命令 / Run | Windows x64, Node.js 24.22.0 |
|---|---|
| `node scripts/build-ui.mjs` | 干净构建 1,678.7 KiB，149 ms。 |
| `node scripts/selftest.mjs` | 严格正序 29 通过，114.937 s。 |
| `node scripts/selftest.mjs --reverse` | 严格逆序 29 通过，116.560 s。 |
| `node scripts/selftest.mjs --restricted` | 普通权限主机的受限模式 29 通过，115.564 s。 |
| `node scripts/selftest.mjs --suite=connections-current-route --suite=connections-cli --suite=connections-browser --suite=connections-browser-cleanup --suite=cleanup-evidence` | 5 通过。三页签、中英宽窄屏、无未捕获页面异常。 |

| 评审用例 | 同一生产路径的验证 |
|---|---|
| A | 无 API 条目，WorkBuddy 中国和国际、已选模型、每次确认一次回环派发。换模型使旧结果失效。 |
| B | Codex 默认和指定模型及强度，使用正式 CLI 解析，校验发给进程的官方 ChatGPT 后端与临时配置。 |
| C | 预置虚构环境 Key、代理、端点和专用 Key。模型进程不接收这些环境值。账号路线计数与官方 Key、匿名及绑定 API 的回环计数分列。 |
| D | 无登录、错误鉴权、未知登录、双认证来源歧义、托管策略、DSH 补丁和环境文件拒绝。回环模拟插件不可用、额度不足、无模型权限、认证失效、限流、错误短回复、缺终态、并发、重放、取消、超时及启动前后的旧修订。伪造身份事件不能触发已核实状态。 |
| E | 两页点击、确认、取消并重启，确认前零派发。保存后的草稿 Key、默认连接、NTFS 联接对照和正式派单仍由全量回归覆盖。MCP 无设置和探测权限。 |

仿真通过真实设置后端和生产启动计划，替换 CLI 边界并接入本地回环。没有注入成功回执。仅标记仿真模式和替换策略检查，以免读取宿主注册表。原生 DSH 只在虚构主目录运行 `--dump-default-config` 和临时档 `--dump-config`，接受实际补丁并通过配置校验，模型启动步骤被替身拦截。Codex 只做同版本命令帮助和公开 schema 核对。`--web-search disabled` 是实际禁用命令，`tools.web_search` 在此版严格 schema 中是对象，传布尔值会破坏兼容性。

两项 P1 保持通过。受限英文拒绝得到 1 项 UNVERIFIED，GBK 拒绝得到 2 项 UNVERIFIED，二者退出 0。受限未知拒绝得到 2 项 FAIL，严格英文拒绝得到 1 项 FAIL，二者按预期退出 1。浏览器诊断覆盖页面失败、仅清理失败、两者均失败及清理超时，仍保留首错阶段并分别计时。

- [中文宽屏 WorkBuddy 确认](./evidence/route-confirm-dsh-zh.png)
- [英文窄屏 Codex 确认](./evidence/route-confirm-codex-en.png)
- [中文 WorkBuddy 终态与身份未核实](./evidence/route-unverified-dsh-zh.png)
- [英文 Codex 终态与身份未核实](./evidence/route-unverified-codex-en.png)
- [虚构 API Key 登录被拒，未发出请求](./evidence/route-preflight-codex-en.png)
- [中文宽屏 WorkBuddy 模拟通过](./evidence/route-simulated-dsh-zh.png)
- [英文宽屏独立 API 页](./evidence/route-independent-api-en.png)

## 2026-12-31 真机验真 / Live verification

在独立复验后，使用生产适配器所在的已验树 `5695e0a4c4aca727ab056b60328148b3a24334df` 开启独立后台回环设置服务和无头浏览器。仅从保护设置页操作。Codex 在第二次点击前写入本地防重复标记。两路串行，WorkBuddy 确认计数为 0、Codex 为 1，其他探测操作为 0。关闭了本次设置监听和独立浏览器，浏览器临时目录已清理。

| 路由 / Route | 分类 / Code | `dispatches` / `request` / `terminal` | 身份 / Identity | 耗时及清理 / Duration and cleanup |
|---|---|---|---|---|
| WorkBuddy | `WORKBUDDY_DEFAULT_UNAVAILABLE`，操作者预检 | `0` / `not_sent` / `not_observed` | 未核实 | 保护设置页没有已保存的 DSH 默认连接，无法确认在用地区和模型组合。未点击确认，无产品耗时、进程树、工作目录或临时配置档回执。 |
| Codex，隔离 CLI 默认模型 | `ROUTE_UNVERIFIED`，HTTP 200 | `1` / `launched` / `completed` | 未核实 | 服务端 9,120 ms。产品确认临时目录已清理，未返回进程树证据，无 DSH 配置档字段。 |

Codex completed the fixed short-reply probe on the live machine. Its receipt did not attest the subscription used for that inference, the account, or the default model ID. WorkBuddy sent no request because the protected settings page had no saved DSH default from which to confirm the region and model. Actual charges and upstream retries remain unknown for the Codex attempt. No account details, raw reply, session code, or live screenshot were retained. The authorized run is closed with no further dispatch.

后续两次 WorkBuddy 确认各有独立授权，均为零派发。第一次阻断于安装来源检查；将 Desktop 依赖根恢复为实际 DSH 主目录内的物理目录后，第二次阻断于生效配置等价检查。Codex 沿用上表的一次派发回执。 [WorkBuddy 两次回执与部署约束](./workbuddy-home-patch.md)

Two later WorkBuddy confirmations were separately authorized and both stopped before model dispatch. The first stopped at source validation. After the Desktop dependency root was restored physically inside the real DSH home, the second stopped at the effective configuration equivalence check. The Codex receipt above remains the only Codex dispatch. [WorkBuddy live receipts and deployment requirements](./workbuddy-home-patch.md)

## 单次验真流程 / One attempt per authorized live route

1. 独立复验通过后，由指定操作者从批准的构建运行 `npm run connections`。使用私人后台终端和独立无头浏览器档案，打开命令公布的回环地址。从该终端输入会话码，避免记录地址以外的访问材料。保持其他设置服务和前台窗口独立。
2. 从对应页签核对目标。DSH 可沿用 Bridge 连接，也可在未保存的草稿中选择已启用的 WorkBuddy 地区并填写精确模型 ID。已有主目录补丁时，确认后先验证完整生效配置，等价才派发。Codex 沿用已有 ChatGPT 登录，已知指定设置时选对应模型及强度，只有默认路由已确认时才使用隔离 CLI 默认模型。无法确认合适的路由时停止，保留当前设置。 [WorkBuddy 主目录补丁复核](./workbuddy-home-patch.md)
3. 对每条已确认的路线点击 **测试当前路由**，核对额度与客户端提示后确认一次。查看保护接口的脱敏回执，记录路由、模型标签、耗时、`code`、`terminal`、`request`、`dispatches` 和可用清理状态。不要保存请求头、会话码、原始 CLI 输出或请求身份材料。模型进程已启动或结果不确定时结束该路线，不补发，不测试官方 Key 作为替代。关闭本次终端与浏览器档案。
4. 结果分开写明 WorkBuddy、Codex 和证据状态。成功短回复但身份未核实时按原样记录。客户端内部重试、供应商身份归属和实际账单都需要各自的证据。再次验真须另有明确授权。
