# 第四轮独立复核与 1.2.0 验证

此页保留首次 1.2.0 复核证据。CLI 专用直连测通与下方截图的更新见[连接测通补验](round4-cli-verification.md)。

## 评审基线

- 本地 `main` 与 `origin/main` 起点均为 `75b9e39`，本地 `origin/review/follow-up` 为 `8582d9c`。两者差异仅为评审的 `docs/round4.md`、`docs/connection-settings.md`。读取两份全文后，在 main 独立实现。保留此前的 [Windows 复核](windows-review.md)。
- 普通用户的 Windows 11 Pro x64，内部版本 `26300`，完整性 `S-1-16-8192`，管理员组为仅拒绝。Node `24.22.0`、npm `11.19.1`、esbuild `0.25.12`、Chromium `159.0.8154.113`。
- 用 `git archive` 在含空格临时目录独立导出 `75b9e39`，离线安装 99 个依赖，干净构建约 1672.6 KiB。未改动基线脚本的正常自测退出 0，实机 Windows 树终止两项为 `confirmed/windows_tree_stopped`，与办公室的原受限环境结果不同。
- 在临时诊断副本把权限拒绝注入旧测试的两条正常清理夹具。生产 runner 未修改。单跑原清理组退出 1，两项均为 `failed/tree_stop_rejected`；其余五个故障夹具通过。
- 在临时诊断副本单独调用旧 MCP 测试，退出 1，首个 transcript 数量断言因缺前置夹具失败。早期并行压力下，原版测试还出现夹具目录清理 `ENOTEMPTY` 覆盖原错误的情况。
- 首次并行验收 `8b2d22a` 时，正序发现锁文件刚释放时的 Windows `EPERM` 读取竞态。同轮逆序另记录八路并发中一项失败。失败保留为非零退出，后续套件继续。修复把已发生锁竞争且文件正在删除的读取视为锁仍忙，保留所有权检查，随后按原锁等待机制重试。新增同路径故障注入回归。

## 最终干净副本回执

代码验证基准为 `1ecdc3d`。三份全新导出开始时均无 `dist/app.html`，分别离线安装 99 个锁定包。

| 副本或运行 | 汇总 | 退出码 |
| --- | --- | ---: |
| 普通临时目录，严格正序，含真实 MCP 和无头 Chromium | 27 PASS，0 FAIL，0 UNVERIFIED，0 SKIP | 0 |
| 含空格目录，严格逆序，含真实 MCP 和无头 Chromium | 27 PASS，0 FAIL，0 UNVERIFIED，0 SKIP | 0 |
| 祖先目录拒绝枚举的临时副本，恢复 ACL 后用可控受限夹具复跑 | 25 PASS，0 FAIL，2 UNVERIFIED，0 SKIP | 0 |
| 受限模式注入意外工具退出 | 1 PASS，1 FAIL，0 UNVERIFIED，0 SKIP | 1（预期） |
| 严格模式注入可识别权限拒绝 | 1 PASS，1 FAIL，0 UNVERIFIED，0 SKIP | 1（预期） |

普通副本的实机取消约 179 ms，超时达到 10 秒后约 176 ms 退出。含空格副本分别约 149 ms、235 ms。两份都确认直属及自有后代退出、旁路存活、单一终态。受限夹具的主任务仍分别退出 130、124，后代均存活至夹具释放。

## 自测整改逐项结果

| 场景 | 预期和证据 |
| --- | --- |
| 原 Windows 树终止，分别取消与超时 | 严格模式下退出 130、124，`confirmed/windows_tree_stopped`，观察直属和自有后代退出，旁路活跃，任务有且仅有一条终态 |
| 系统工具拒绝，分别取消与超时 | 退出 130、124，`failed/tree_stop_rejected`，自有后代在释放夹具前仍存活 |
| 启动工具被拒 | 退出 130，`failed/tree_stop_denied` |
| 工具超时 | 退出 130，`unknown/tree_stop_timeout`，不重试 |
| 工具称成功且直属未退出 | 退出 130，`unknown/direct_exit_unobserved` |
| 明确限制下的两条成功路径 | 显式受限模式与可控拒绝夹具逐项标记 `UNVERIFIED`。主任务退出、直属进程、旁路、终态仍断言 |
| 非预期工具故障 | 受限模式下，注入无权限证据的退出码 17，严格树终止断言失败，随后 Codex 不完整流套件照常执行，汇总退出 1 |
| 严格模式遇到可识别限制 | 注入权限拒绝仍失败，随后 Codex 不完整流套件照常执行，汇总退出 1 |
| 套件独立、逆序、失败继续 | 每套有自己的临时目录。MCP 自建轨迹与清理快照。单套和逆序可运行。Windows 锁候选已删除竞态有独立回归 |
| 原行为及测试 | 实跑八路并发、worker 名为 state、孤儿恢复、旧任务与阶段归属、命令行入口和 Windows junction、API 取消与锁释放、SSE 截断、面板轮询、真实 MCP、B1–B8 |

## 连接设置逐项结果

| 验收项 | 实证 |
| --- | --- |
| 顶栏、安全入口、响应式 | 真实 stdio MCP 提供构建后的资源，回环模拟宿主在无头 Chromium 加载并交互。对照中英顶栏入口、三页签、已选运行、对话、固定、焦点与滚动位置 |
| DSH 安装和显式派单 | 隔离模拟 CLI 覆盖未安装、含空格路径、版本、已保存的 provider/model、只读派单及独立引擎数据。按明确 provider ID 标识已知插件路由 |
| Codex 安装和显式派单 | 隔离模拟 CLI 覆盖未安装、含空格路径、版本、跟随配置或显式模型、推理强度、可信二进制选择和恢复自动发现。真实登录状态显示未知 |
| CLI 试探 | 两套隔离测试适配器分别覆盖模拟成功、未登录、模型无效、取消和超时。发行设置对真实 CLI 仅开放本地检查，因为无法证明工具、历史和工作区访问已隔离 |
| API 增删改选与重启 | 图形保存、保存并选用、独立切换默认、重名、编辑放弃、替换、清除、删除和默认置空。用真实 Windows DPAPI 加密两枚虚构密钥。重启设置服务及独立 runner 后仍用同一解析路径。正在运行的任务用启动时快照 |
| API 地址和模型 | 预设、规范化尾斜杠和端点、明示本机回环、远端 HTTPS 校验。按点击拉模型，模拟 404 后可手填。保存或本地校验时服务没有请求 |
| API 测通 | 单次固定短提示、空临时目录、无工具/历史/正式任务、响应大小与输出限制。跑通 401、429、404、空回复、SSE 截断、重复点击、并发取消和默认约 20 秒超时。过期配置结果和跨引擎结果分别隔离 |
| API 密钥边界 | A/B 假凭据分别绑定连接、服务商、地址。单改服务商、单改地址和同时更改均失效，探测、模型列表和正式任务没有继承环境或其他连接密钥。匿名回环在全局假密钥存在时仍不带授权头。拒绝重定向并检查目标未收到请求。错误内容不透传，SSE 成功回复拆帧回显的假密钥也脱敏 |
| 权限与输入 | 保护通道拒绝错误 Origin、跨域来源、缺少会话码、任意命令和路径参数、注入的 credentialRef。真实 MCP 工具清单不提供配置写入或测通，调用拟造的测通工具会失败。终端交互式路径选择只允许可信 Codex 二进制 |
| 兼容与隐私 | 旧 DSH/Codex 显式模型、read-only 和 approve-never 路径照常覆盖。旧式显式匿名回环继续可用。旧认证参数返回迁移错误。页面、URL、本机浏览器存储、普通 MCP、runner 输出与持久文件中检查假密钥边界 |

## 安装与复跑

在普通用户的新临时副本运行。以下命令只用本机 CLI 模拟、回环模拟服务、虚构输入和无头 Chromium。下载 Chromium 或真实服务联调不属于本轮复跑。

```powershell
npm.cmd ci --offline --ignore-scripts --no-audit --no-fund
npm.cmd run build:ui
$env:DSH_BRIDGE_TEST_CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
npm.cmd test
node scripts/selftest.mjs --reverse
node scripts/selftest.mjs --suite=mcp
node scripts/selftest.mjs --suite=windows-lock-release-race
node scripts/selftest.mjs --restricted --simulate=restricted
node scripts/selftest.mjs --restricted --simulate=unexpected --suite=stop-cancel --suite=codex-incomplete
node scripts/selftest.mjs --simulate=restricted --suite=stop-cancel --suite=codex-incomplete
```

可用 `--list` 列出套件，重复 `--suite=...` 按给定顺序选择。设置 `DSH_BRIDGE_TEST_SCREENSHOTS` 为本次测试输出目录后，`mcp` 与 `connections-browser` 生成下列 PNG。含空格、祖先目录限制的临时副本可按[原 Windows 复核](windows-review.md)的 ACL 命令复跑，恢复临时 ACL 后执行受限自测。祖先受限时 Node 对父目录枚举报 `EPERM`，入口可读，构建成功。三份新构建用同一锁文件，产物约 1679.0 KiB，SHA-256 均为 `C6659FCF9012B35252B86F4F6411A0E5527F818118A83ED58C6F0BAE2227D1D4`。

## 截图

| 用途 | 宽屏 | 窄屏 |
| --- | --- | --- |
| 看板入口 | [英文抽屉](evidence/dashboard-drawer-wide-en.png) | [中文全页](evidence/dashboard-drawer-narrow-zh.png) |
| 专用设置窗口 | [英文 API，含测通结果](evidence/connections-wide-en.png)、[中文 DSH](evidence/connections-wide-zh.png) | [中文 API](evidence/connections-narrow-zh.png)、[英文 Codex](evidence/connections-narrow-en.png) |

## 验收边界

- 实机确认范围为普通 Windows 用户能看到的自有进程树。本轮用合成拒绝验证了受限策略，没有直接进入办公室的原受限账号或系统环境。
- Chromium 测试加载真 MCP 资源，并用模拟宿主实现消息传递。Antigravity 生产宿主允许打开本机地址的行为待独立验收。如果宿主拦截，可在本机浏览器手动输入看板显示的回环地址。
- 生产 DSH 和 Codex CLI 登录及推理、外部 HTTPS 提供商、真实额度和账单、非 Windows 凭据库均未实测。Windows DPAPI 不可用时页面提供安全失败，其他系统的认证模式尚无本机安全存储实现，匿名回环可用。
- 连接探测的清理证据限本机请求或测试子进程。取消不能证明远端停止执行或停止计费。
