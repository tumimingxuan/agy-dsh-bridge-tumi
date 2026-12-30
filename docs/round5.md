# 第五轮验收 · 连接设置与 Windows 回归

基线 5d552ea，v1.2.0。下轮首要交付为 [WorkBuddy 与 Codex 订阅原路测通](current-route-probe.md)。本轮仅使用隔离工作区、模拟 CLI、回环服务和虚构凭据，无真实订阅请求。

| 检查 | 实测 |
|---|---|
| node scripts/build-ui.mjs | 通过，约 1679 KiB |
| node scripts/selftest.mjs --restricted | 24 通过、2 失败、0 未验证、1 跳过 |
| connections-api | 模拟双服务商、Windows 安全存储、草稿密钥、模型列表、探测、任务、取消、重启通过 |
| connections-cli | 模拟 CLI 门控和中继、两提供商、迟到响应、超时、重启和 NTFS 联接路径通过。不能证明已有订阅可用 |
| stop-cancel / stop-timeout | 实际均 failed / tree_stop_rejected，原套件期望 confirmed / windows_tree_stopped |
| 受限环境语言诊断 | 临时副本只增加中文拒绝信号识别。两项变为 UNVERIFIED，退出码分别 130 / 124。直接进程退出，模拟后代和旁路仍存活，单条终态。不能改记 PASS |
| connections-browser | 默认跳过。指定 Edge 后单跑失败，表面为 Browser.close 超时。临时副本单独捕获清理错误，暴露前置 Runtime.evaluate 超时。未通过页面端到端验收 |

## 修复清单

1. P0 按原路测通任务书实现。现有独立官方密钥路径不得冒充订阅或插件通过。
2. P1 scripts/selftest.mjs 中的受限判定依赖 UTF-8 解码及英文 Reason: Access is denied。优先用可靠的结构化信号；仅有本地化文本时增加中英文及系统编码测试。仅明确权限拒绝可在受限模式记 UNVERIFIED，未知拒绝仍应 FAIL，严格模式不变。保留无关进程与后代存活断言。
3. P1 scripts/connection-browser-test.mjs 的 finally 可能用清理异常覆盖首个错误。保留首次失败阶段和耗时，清理单独限时并汇总错误。不得输出正文、票据、密钥或账号信息。分别演练页面失败、仅清理失败、两者均失败。
4. 普通 Windows 与受限环境分开计数。原版、诊断副本和修复后的结果分别标注。执行构建、完整自测、独立浏览器套件和新路由测试，不用模拟结果冒充实测。
