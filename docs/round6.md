# 第六轮验收 · 首先验证现有 WorkBuddy 和 Codex 订阅

基线 65db9d0。**本轮首要任务是从正在使用的 Antigravity（AGY）环境完成两条真实路线的测通并返回证据。不能以模拟全绿、发现 CLI、登录状态或另外一把官方 API Key 代替。** 请先读 [实机验收单](live-route-acceptance.md)，再核对 [现有设置说明](current-route-probe.md)。以下为桌面独立复核，不是两条实机验收的回执。

## 本轮实测

| 项目 | 结果 |
|---|---|
| 构建 | node scripts/build-ui.mjs 通过 |
| node scripts/selftest.mjs --restricted | 26 通过、2 失败、0 未验证、1 跳过。见 [逐套件结果](round6-results.txt) |
| 两项失败 | stop-cancel、stop-timeout 的实际清理均为 failed / tree_stop_rejected，未证明后代清理成功 |
| 连接相关 | 模拟账号、CLI、API、浏览器异常清理测试通过。不能证明现有订阅或插件已通 |
| 单独指定 Edge 跑 connections-browser | 在 DevToolsActivePort 就绪前浏览器退出，约 99 毫秒。页面交互未验证 |
| 默认版本检测 | 在隔离终端用 createConnectionChecks().inspect 的默认路径策略、无自定义 Codex 路径。npm DSH 0.2.2-rc.5 和 PATH Codex 0.180.0-alpha.5.1 均为 PROBE_VERSION_UNVERIFIED。本轮未发起真实推理 |
| 加载来源 | 默认插件目录元数据为 1.1.1。隔离终端 Codex 状态未登录。两者均不能证明正在使用的 AGY 插件版本或桌面登录情况 |

## 重点复核

1. src/cli-probe.mjs 第 15 行及 src/connection-checks.mjs 第 111 行按精确版本门控，基线支持 DSH 0.4.0-rc.2 和 Codex 0.180.0。请先对比正常派单与设置窗口解析到的安装来源、配置档、登录上下文、模型及版本。提供可理解的差异和受支持路径选择。不要直接移除安全门控或改动原账号配置。
2. 基线 src/cli-probe.mjs 第 513 行真实短回复统一返回 ROUTE_UNVERIFIED。保留诚实的未知状态，增加可核验的路由证据。区分“账号已登录、命令完成、模型确实响应、路由已核实、计费已核实”。Codex 使用 --ignore-user-config 时说明隔离默认模型与日常默认可能不同。
3. 历史材料 docs/round5-plan-a.md 和 docs/workbuddy-home-patch.md 记录 WorkBuddy 预检阻断、Codex 有终态但身份未核实。不要复用旧结果作为这轮实机测试。WorkBuddy 生效配置差异仅输出脱敏字段类别。
4. scripts/windows-stop-diagnostic.mjs 实测“错误: 拒绝访问”“ERROR: Access is denied.”返回 false，而“原因: 拒绝访问。”“Reason: Access is denied.”返回 true。为这些完整行与系统编码补测试，用真实拒绝样例复验；仅可确认的权限拒绝在受限模式标 UNVERIFIED，不把所有退出码 1 当拒绝。严格模式仍需自有后代退出、旁路存活。
5. 恢复浏览器测试并明确区分真实宿主交互和自动化夹具。逐项回执附构建版本、测试状态、错误阶段、修复前后差异。不要上传本机路径、原始会话、令牌、截图中的个人信息。
