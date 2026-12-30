# Windows 取消、超时与干净构建验证

基线是本地 `main` 的 `0e6d3a7`。办公室分支 `origin/review/follow-up` 的 `7e6b3fe` 只新增一份评审文档。使用 `git show origin/review/follow-up:docs/windows-review.md` 核对原报告，并在本地干净副本独立复现。

## 结论

| 场景 | 基线 `0e6d3a7` | 修复后 |
| --- | --- | --- |
| Windows 正常回收，分别取消和超时 | 本机两条路径均通过原自测 | 分别返回 `130`、`124`。两次都确认直属进程和自建后代退出，记录 `confirmed/windows_tree_stopped` |
| 模拟系统拒绝树终止，分别取消和超时 | 分别返回 `130`、`124`。后代仍活着，两条运行记录均缺少清理证据 | 同样保留退出码，记录 `failed/tree_stop_rejected`。直属进程退出，后代存活至测试释放。超时用例让后代继承输出管道，runner 仍在截止时间后及时终结 |
| 启动树终止工具时注入权限拒绝 | 原实现没有独立证据字段 | 返回 `130`，记录 `failed/tree_stop_denied` |
| 树终止工具超时 | 原实现没有独立证据字段 | 返回 `130`，约 3 秒后结束，记录 `unknown/tree_stop_timeout` |
| 注入工具返回成功但直属进程未退出 | 原实现只依据工具退出码 | 返回 `130`，约 1 秒等待后记录 `unknown/direct_exit_unobserved`，直属进程随后由降级路径结束 |
| 可列举的普通路径和含空格路径 | 两个干净副本均通过安装、构建和自测 | 两个全新副本均通过安装、构建、自测和无头 Chromium 界面检查 |
| 只拒绝列举自建临时祖先目录 | Node 能读 `src/ui/app.js`，esbuild 报 `Cannot read directory "..": Access is denied.`，随后无法解析入口 | 权限条件相同，`dist/app.html` 从无到有，正常打包 |

失败原因是原 Windows 回收逻辑在树终止失败后对直属子进程发送终止请求，但丢弃了树终止结果。原超时路径还会等待子进程输出流关闭。现在首次取消或超时进入同一终结流程，任务结果与回收证据分别存储，终结不会依赖后代关闭继承的输出流。构建故障来自 esbuild 的祖先目录扫描。前端通过显式文件路径读取项目模块和 MCP Apps SDK 自带的预打包入口，仍生成单文件面板。

## 证据、状态与兼容

| 状态 | 白名单原因码 | 判定 |
| --- | --- | --- |
| `confirmed` | `windows_tree_stopped` | Windows 对该直属进程 PID 执行树终止返回 0，runner 也观察到直属进程退出。证据范围为系统工具能看到的树 |
| `failed` | `tree_stop_rejected`、`tree_stop_denied` | 工具以非零状态结束，或启动工具返回 `EACCES` / `EPERM`。所有工具输出均丢弃，非零状态采用通用原因 |
| `unknown` | `tree_stop_timeout`、`tree_stop_unavailable`、`direct_exit_unobserved` | 工具达到 3 秒截止时间、未返回可用结果，或报告成功但 1 秒内未观察到直属进程退出 |
| `unknown` | `direct_only`、`child_already_exited`、`child_not_started`、`no_local_child` | 非 Windows 路径只向直属子进程发信号，或无法获取一个活跃的本地直属进程。API 请求取消走本地请求中止 |
| `unknown` | `legacy_no_evidence`、`invalid_evidence` | 面板识别可关联的旧取消或超时记录时显示未确认。未知原因、状态与原因不匹配均显示证据无效 |

Windows 降级仅针对 runner 持有的直属子进程句柄，并最多再等 1 秒观察退出。工具超时时还会结束本轮启动的工具进程。失败或未确认结果表示后代可能继续运行。取消和超时仍以 `error` 终结 run，持有同一 run ID 的子任务进入 `blocked`，再次执行需要显式派发。

运行记录与 CLI JSON 增加 `cleanup: { status, reason }`。唯一的终结 `error` transcript 记录在 `meta` 中携带 `exitCode` 和同一 `cleanup`。面板在任务卡及终结消息分别展示任务结果与树证据。旧磁盘记录原样可读，旧 transcript 通过仍可读取的 run ID 关联。终结证据只使用固定消息和白名单原因码。模拟命令行、路径和凭据标记通过 CLI、worker 持久化、任务状态、MCP transcript 和浏览器 DOM 的泄漏检查。

## 复跑干净验证

在任意两个新建的用户临时副本执行下列命令，一个路径含空格。可从本地仓库用 `git archive --format=tar --output=<临时文件> HEAD` 导出，再用 `tar.exe -xf <临时文件> -C <新目录>` 解包。对基线把 `HEAD` 换成 `0e6d3a7`。使用 PowerShell 时可通过 `npm.cmd` 直接调用 npm。

```powershell
whoami /groups | Select-String 'S-1-5-32-544|S-1-16-'
node -v
npm.cmd -v
npm.cmd ci --ignore-scripts --no-audit --no-fund
node -p "require('esbuild').version"
Test-Path dist/app.html
npm.cmd run build:ui
Get-FileHash dist/app.html
$env:DSH_BRIDGE_TEST_CHROME = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
npm.cmd test
```

测试环境为 Windows 11 Pro x64，内部版本 `26300`，中等完整性级别 `S-1-16-8192`，管理员组标记为仅用于拒绝。版本为 Node `24.22.0`、npm `11.19.1`、esbuild `0.25.12`、Chromium `159.0.8154.113`。普通与空格路径各安装 99 个包，各阶段退出码均为 0。两份新生成 HTML 的 SHA-256 均为 `A6AEF720D7BDE0B37507763561F31DE8319778B2D4BB0E54533113DA6A25B260`。基线生成文件的 SHA-256 为 `62D14CDF422377A8F2A6D8B35BAD6A46C97988806911539B329A4560F3E9848B`。

第三份新副本在临时限制下构建，产物 SHA-256 与前两份一致，恢复祖先 ACL 后全量自测和无头面板检查通过。三轮中，模拟正常取消从发信号到退出约 0.21–0.31 秒，正常超时在 10 秒截止后约 0.31–0.33 秒退出。拒绝回收且后代继承管道的超时用例在截止后约 0.19–0.24 秒退出。工具超时用例约 3.03–3.05 秒退出。

目标进程及后代使用各自独有的 PID 文件与释放标记，只保留短时自退的合成进程。每组的旁观 worker 在同一任务计划的另一个子任务执行。runner 终结后验证旁观进程和旁观 runner 存活，归属及 `in_progress` 保持，再释放夹具并验明退出。任务重开时再次用实际 MCP `bridge_get_state` 核对归属、受阻、单条终结记录、脱敏和无重试。API 取消用本机回环 responder 检查请求中止、会话锁释放和 `unknown/no_local_child`。

无头测试由回环模拟宿主加载实际 MCP `resources/read` 返回的 HTML，并将真实 MCP 状态快照转给面板。逐项打开任务卡并检查任务链接、终结消息、清理说明、双语和脱敏。自测逐字节比较 MCP 返回的 HTML 与 `dist/app.html`。Chrome 使用独立临时配置，测试只通过脚本点击夹具中的页面。

## 复现基线树回收缺证

在 `0e6d3a7` 的新临时副本中完成安装和构建，再运行下面的 PowerShell。它只生成一份临时自测脚本，使用原自测的两个自退模拟树。生产 runner 仍是基线。挂钩只在 runner 试图调用 Windows 树终止工具时替换返回值。

```powershell
$baseline = [IO.File]::ReadAllText((Join-Path $PWD 'scripts/selftest.mjs'))
$original = '  fs.writeFileSync(signalPreload, "process.on(''message'', () => process.emit(''SIGTERM''));");'
$injected = @'
  fs.writeFileSync(signalPreload, `
    import cp from 'node:child_process';
    import path from 'node:path';
    import { syncBuiltinESMExports } from 'node:module';
    const spawnSync = cp.spawnSync;
    cp.spawnSync = (file, args, options) =>
      path.basename(file).toLowerCase() === 'taskkill.exe' && args.slice(2).join(' ') === '/T /F'
        ? { status: 1, stderr: Buffer.from('Access is denied SYNTHETIC_BASELINE') }
        : spawnSync(file, args, options);
    syncBuiltinESMExports();
    process.on('message', () => process.emit('SIGTERM'));
  `);
'@
$oldCheck = 'await waitFor(() => !isPidAlive(leafPid), mode + '' left a mock descendant alive'');'
$reproCheck = @'
assert.ok(isPidAlive(leafPid));
        assert.equal(st.runs[0].cleanup, undefined);
        console.log('[REPRO 0e6d3a7] ' + mode + ' exit=' + code + ' mock descendant alive, no cleanup evidence');
'@
if (!$baseline.Contains($original) -or !$baseline.Contains($oldCheck)) { throw 'Expected 0e6d3a7 fixture' }
$repro = Join-Path $PWD 'scripts/selftest-baseline.mjs'
[IO.File]::WriteAllText($repro, $baseline.Replace($original, $injected).Replace($oldCheck, $reproCheck))
node $repro
```

预期出现两条 `REPRO 0e6d3a7`，分别显示取消 `130` 和超时 `124`。继续保留原夹具的释放过程。修复版自测会分别注入工具非零状态、工具启动权限错误、工具超时和工具假成功四类故障。

## 复现祖先目录列举限制

只对本轮自建的临时祖先目录使用以下方法。将基线和修复各导入一份新的 `$env:TEMP/<新临时根>/checkout`，进入各自的 `checkout`，正常安装依赖，保留 `dist/app.html` 尚未生成的状态。分别执行下面的脚本。它仅修改该临时根的 ACL，不继承给 checkout，并在 `finally` 中恢复原 ACL。

```powershell
$checkout = (Get-Location).Path
$fixture = Split-Path -Parent $checkout
$tempRoot = [IO.Path]::GetFullPath($env:TEMP).TrimEnd('\') + '\'
if (!$fixture.StartsWith($tempRoot, [StringComparison]::OrdinalIgnoreCase)) { throw 'Expected a disposable temp ancestor' }
if (Test-Path dist/app.html) { throw 'Expected no pre-existing UI bundle' }
$saved = Get-Acl -LiteralPath $fixture
$restricted = Get-Acl -LiteralPath $fixture
$sid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User
$rule = [System.Security.AccessControl.FileSystemAccessRule]::new($sid, 'ListDirectory', 'None', 'None', 'Deny')
$restricted.AddAccessRule($rule)
Set-Acl -LiteralPath $fixture -AclObject $restricted -ErrorAction Stop
try {
    node -e "const fs=require('fs'); try {fs.readdirSync('..')} catch(e) {console.log(e.code)}; console.log(!!fs.readFileSync('src/ui/app.js').length)"
    npm.cmd run build:ui
    Write-Output "BUILD_EXIT=$LASTEXITCODE"
    if (Test-Path dist/app.html) { Get-FileHash dist/app.html }
} finally {
    Set-Acl -LiteralPath $fixture -AclObject $saved -ErrorAction Stop
}
```

实测 Node 列目录返回 `EPERM`，读取入口返回 `true`。基线构建退出 1，修复退出 0。单独设置 esbuild 工作目录、改用相对入口、传空 `tsconfigRaw` 或只用 `stdin` 输入入口，仍会在解析入口或 MCP SDK 时扫描祖先目录。

## 验证边界

办公室环境报告的自然 `taskkill` 权限拒绝和 Node `26.15.0` 组合未在本机重现。回收失败、工具超时和工具假成功用故障注入覆盖。构建限制用本机临时目录权限独立复现，无法推断办公室环境中所有沙箱规则。

测试范围为本机 Windows、模拟引擎、回环 HTTP 与无头 MCP 模拟宿主。生产 IDE 宿主、实体控制台信号、真实模型、其他 OS 和高权限或已脱离系统可见树的后代均超出这轮实测范围。强制结束 runner 或其主机故障可走原有 orphan 恢复流程。它能处理任务状态与缺失终结记录，但无法补发树清理证据。Windows 树终止依赖系统的 PID 和树快照，确认范围限于调用时工具可见的树及观察到的直属退出。
