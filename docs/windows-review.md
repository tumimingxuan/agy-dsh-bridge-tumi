# Windows review · cancellation and clean builds

Reviewed at 0e6d3a7 on Windows 11 x64 with Node 26.15.0 in a restricted workspace. This branch documents findings only. No production code was changed. Recheck on an ordinary non-elevated Windows account before classifying either finding as a general Windows regression.

## P0 · Distinguish a stopped runner from confirmed process-tree cleanup

Run the bundled mock suite with npm test. The first eight checks passed, including parallel workers and simulated Codex and API streams. Two runs stopped at scripts/selftest.mjs near line 498 with “cancel left a mock descendant alive”. In the diagnostic rerun, taskkill returned exit code 1 with access denied. The fixture releases its mock leaf during cleanup. No real paid worker was tested. The timeout assertion and later checks were not reached.

Review stopChild in src/runner.mjs around lines 747–755. When Windows tree termination fails, the fallback signals only the direct child. The runner can report cancellation while descendant cleanup remains unconfirmed.

Suggested changes and acceptance criteria

- Preserve the Run / Task ownership checks. Keep cancellation and timeout terminal and blocked. Track cleanup separately as confirmed, failed or unknown. Carry a sanitized reason into the transcript and dashboard without raw commands, secrets or paths.
- Exercise both cancellation and timeout independently so one failure cannot hide the other. With normal permission, verify the owned mock descendants exit. Inject a denied tree-stop result with a controlled fixture and verify the warning, bounded wait, and fixture cleanup. Check that unrelated workers remain untouched.
- Verify exit codes 130 and 124 respectively, exactly one terminal transcript record, correct ownership after reopening the mission, and no automatic retry. Never elevate permissions or stop processes by shared executable name.

## P1 · Verify UI build on a clean checkout

In a fresh checkout, run npm ci --ignore-scripts --no-audit --no-fund, then npm run build:ui and npm test. The dependency step succeeded. esbuild reported access denied on an ancestor directory, then could not resolve src/ui/app.js even though the file existed. This may be specific to the restricted workspace.

Repeat in a normal user-owned checkout and in a path containing spaces. Record Node, npm and esbuild versions, the failing stage and a redacted relative diagnostic. Check that dist/app.html was freshly built and the MCP panel opens. If only the restricted environment fails, document the limitation. Do not weaken host security settings or mark a stale bundle as a successful build.

## 中文交接

优先区分“任务已取消”和“子进程树已确认清理”。受限 Windows 环境两次复现取消后模拟后代仍存活，第二次确认系统拒绝结束进程树。请分别跑取消和超时用例，记录清理结果，核对任务归属、回执唯一性和看板重开状态。再用普通用户目录和含空格路径验证干净构建。两项都要区分受限环境现象与可普遍复现的产品缺陷。只用模拟执行端，不调用真实模型。提交修复时请附前后测试结果和未验证项。
