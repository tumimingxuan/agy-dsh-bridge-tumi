# 第四轮复核 · Windows 进程清理及构建

基线 75b9e39，Windows 受限环境。保留 main 上的 [既有修复记录](windows-review.md)。新功能见 [连接设置与测通任务书](connection-settings.md)。本轮仅使用模拟引擎及本机回环服务，未调用真实模型。

## 结果

| 检查 | 观察与结论 |
|---|---|
| 原受限路径 | node scripts/build-ui.mjs 成功，生成约 1672.6 KiB。上次 esbuild 上级目录读取问题在本机已解决 |
| 新建含空格目录 | 独立检出，按锁文件离线安装 99 个依赖后构建成功。未复用旧 dist |
| 原版 node scripts/selftest.mjs | 非零退出。前九项通过，包括流式、八路并发、引擎解析、任务归属与孤儿恢复。五个故障注入检查通过。真实系统终止工具的两条成功路径不满足当前环境预期，详情见下 |
| 临时诊断副本 | 仅把两个成功路径的预期替换为 failed / tree_stop_rejected，未改运行器。其余 API 取消与锁释放、SSE、UI 轮询、MCP、B1–B8 检查跑通。此结果不能代替严格套件通过 |
| 尚未验证 | 非受限 Windows 确认清理、可选真实浏览器看板检查、真实 CLI 或收费 API 联调 |

## 取消与超时逐项结果

| 场景 | 退出码 | 清理证据 | 结果 |
|---|---:|---|---|
| stop-cancel | 130 | failed / tree_stop_rejected | 严格预期 confirmed / windows_tree_stopped，失败 |
| stop-timeout | 124 | failed / tree_stop_rejected | 同上 |
| stop-denied | 130 | failed / tree_stop_rejected | 通过 |
| stop-launch-denied | 130 | failed / tree_stop_denied | 通过 |
| stop-missing-exit | 130 | unknown / direct_exit_unobserved | 通过 |
| stop-tool-timeout | 130 | unknown / tree_stop_timeout | 通过 |
| stop-denied-timeout | 124 | failed / tree_stop_rejected | 通过 |

受限分支能如实显示未确认清理，旁路模拟进程存活。错误状态不代表后代已经停止，也不能由此断言普通 Windows 必然失败。

## 下轮修改建议

1. 保持严格模式默认。独立报告主任务结束、清理证据、后代存活、旁路任务和唯一终态。普通用户 Windows 实测 cancel 与 timeout，均须确认自有后代退出。禁止自动提权、按进程名批量终止或降低系统防护。
2. 增加显式受限模式，使用可控拒绝夹具，不把意外失败自动放行。实机成功路径未验证时单列 UNVERIFIED。不得把本次临时替换写成生产测试默认值。
3. 消除测试顺序依赖。MCP 测试依赖前置生成的 transcript 和 stopCases 快照；仅抽跑尾部会遇到缺少记录的断言。为各套件单独准备夹具，汇总失败后统一退出。单项失败不应遮住后续检查。
4. 在普通 Windows 用户目录、含空格路径和受限环境分别保留构建与测试回执。只报告脱敏相对路径、版本、状态和耗时。
