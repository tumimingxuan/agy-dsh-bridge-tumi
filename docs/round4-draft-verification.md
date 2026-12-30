# 第四轮复验 · 草稿密钥与 NTFS 联接

基线为本地 `57b0fc991d5c09710846fe87923613df28a6b9f3`。[连接设置初次复验](round4-cli-verification.md)和[原 Windows 复核](windows-review.md)保留。所有连接、密钥、模型流和派单夹具均为虚构数据。使用本机回环、仿真 CLI、无头 Chromium 和隔离用户目录。

## 修前复现

从基线以 `git archive` 创建临时副本，仅在副本的 `scripts/connection-browser-test.mjs` 插入复现步骤。程序断言并逐条输出观测到的旧行为，因此复现驱动器退出 0 表示成功观察到缺陷。

| 原创反例 | 57b0fc9 观测 |
| --- | --- |
| 新建 API 密钥，点击测通，再保存并选用 | 回环用新密钥响应成功，保存提示 `CREDENTIAL_REQUIRED`，默认项未创建 |
| 新建 API 密钥，先拉列表、选模型，再保存并选用 | 列表返回，保存提示 `CREDENTIAL_REQUIRED` |
| 替换已存 API 密钥，点击测通，再仅保存 | 回环收到新密钥，设置页提示保存成功。独立读取及正式解析仍选旧密钥 |
| DSH、Codex 各新建直连密钥，先测通再保存并选用 | 仿真引擎分别收到新密钥。保存提示成功，但重读凭据状态均为缺失 |
| DSH、Codex 各替换已存直连密钥，先测通再仅保存 | 仿真引擎分别收到替换密钥，保存提示成功。重新解析仍使用原来的专用密钥 |
| 自建 NTFS 联接，将该测试进程的 TEMP/TMP 指向联接，用原 `--suite=connections-cli` | 退出 1。原断言将物理 `...physical test temp...codex.exe` 与联接 `...linked temp...codex.exe` 作字符串比较，实际命中同一个文件 |

原设置页在探测/列表请求复制输入后就清空密码字段，持久化再次读取该字段时已无草稿新值。新连接缺绑定，已有连接可继承已保存绑定，导致成功提示与实际凭据不一致。

## 修复和复验

- 设置页把待提交密钥保存在受保护页面的模块内存，按编辑中的连接、版本、服务商、地址、模式与路由绑定，最多保留十分钟。校验、测通、列表请求和保存提交后都清空密码输入框。仅明确保存才写入既有的 DPAPI 安全存储。
- 同一草稿遇到鉴权失败、取消或切换模型时可继续使用待提交密钥。切换条目、服务商、地址、回环许可、模式或路由，放弃、忘记、保存成功、离页和过期均清除草稿密钥。已有替换意图但没有有效草稿密钥时提醒重新输入，恢复已存密钥要明确放弃编辑。回退浏览器历史时以锁定页面显示。
- 探测和列表仅接纳当前编辑版本与请求 ID 的响应。重新检查、修改或重新保存会清掉旧结果。已取消的成功迟到回包无法变为测通成功。保存和其他配置变更期间禁用竞争操作。
- 无头 Chromium 使用页面按钮、实际本机设置服务和回环上游。API 先拉列表、选模型、测通再保存并选用，随后用未授权响应复现失败后重试，替换密钥后仅保存。正式模拟派单在替换前后分别发送旧、新 API 密钥和已选模型。取消后重试仍使用同草稿密钥，切换服务商、地址和模型后的旧结果不显示为成功。
- DSH 和 Codex 各先测通新密钥再保存并选用，然后测试路由切走又切回、重新录入、先测通再仅保存。重启后两种仿真 CLI 的专用探测分别收到各自替换密钥和模型。正式模拟派单使用保存的新模型，未接收这两枚专用密钥。
- 检查页面 DOM、浏览器存储以及凭据持久文件，无虚构密钥明文回显或持久化。常规 MCP 的连接操作权限和任务解析边界沿用前次验证。浏览器返回设置页时验证输入框清空并重新锁定。
- `connections-cli` 以 `fs.realpathSync` 的物理路径为断言目标。单套同时选中物理路径和自建联接路径，逐次重读，均得到同一个规范化可执行文件。相对路径、UNC 与不存在的可执行文件仍触发路径拒绝。产品的可执行文件选择器保持此前实现。

## 复跑

Windows 11 Pro `26300`，普通用户。Node `24.22.0`、npm `11.19.1`、esbuild `0.25.12`、Chromium `159.0.8154.113`。

在新建的两个临时副本中执行下列命令。常规副本的工作目录及 TEMP/TMP 使用物理路径。联接副本使用自建 NTFS 联接访问同一临时目标。只设置测试进程的环境，且运行前比较 `fs.realpathSync(os.tmpdir())` 与 `os.tmpdir()`，确认是否真的经过联接。

```powershell
npm.cmd ci --offline --ignore-scripts --no-audit --no-fund
npm.cmd run build:ui
$env:DSH_BRIDGE_TEST_CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
node scripts/selftest.mjs
node scripts/selftest.mjs --reverse
node scripts/selftest.mjs --restricted --simulate=restricted
node scripts/selftest.mjs --restricted --simulate=unexpected --suite=stop-cancel --suite=codex-incomplete --suite=connections-browser
node scripts/selftest.mjs --suite=connections-browser --suite=connections-cli
```

复现联接环境时，在一次性 PowerShell 子进程创建自己的临时根，并且只对这次测试设置 TEMP/TMP。如下示例适用于已导出代码的目录。常规副本可把 TEMP/TMP 设为同样创建且未经过联接的物理目录。

```powershell
$caseRoot = Join-Path ([IO.Path]::GetTempPath()) ('bridge-draft-case-' + [guid]::NewGuid().ToString('N'))
$physical = Join-Path $caseRoot 'physical temp'
$link = Join-Path $caseRoot 'junction temp'
New-Item -ItemType Directory -Path $physical | Out-Null
New-Item -ItemType Junction -Path $link -Target $physical | Out-Null
$env:TEMP = $link
$env:TMP = $link
node -e "const fs=require('fs'), os=require('os'); console.log(fs.realpathSync(os.tmpdir()) !== os.tmpdir())"
node scripts/selftest.mjs --suite=connections-cli
```

验证原反例可在干净的 `57b0fc9` 副本使用同样的联接环境，执行原连接 CLI 套件。浏览器的修复用例位于 [connection-browser-test.mjs](../scripts/connection-browser-test.mjs)，路径用例在 [connection-test.mjs](../scripts/connection-test.mjs)。

设置 `DSH_BRIDGE_TEST_SCREENSHOTS` 可重拍。截图均为模拟连接。[DSH 中文宽屏](evidence/connections-wide-zh.png) · [Codex 英文窄屏](evidence/connections-narrow-en.png) · [API 英文宽屏](evidence/connections-wide-en.png) · [API 中文窄屏](evidence/connections-narrow-zh.png)

## 干净构建与回执

验证代码为 `17efbc94427e2369d60c93ed6ca7794696dc7bd6`。基线副本与最终两个副本均在初始无 dist 的目录离线安装 99 个锁定依赖。基线、物理目录和 NTFS 联接目录的构建产物 SHA-256 均为 `C6659FCF9012B35252B86F4F6411A0E5527F818118A83ED58C6F0BAE2227D1D4`。主 MCP 看板的打包 HTML 逐字节一致。独立设置页的 `settings.js` 由本机设置服务直接读取，其草稿逻辑有本轮变更。

| 运行 | 物理目录 | 经 NTFS 联接的目录 |
| --- | --- | --- |
| TEMP/TMP 实际走联接 | 否 | 是 |
| 干净构建 | 99 个依赖，退出 0 | 99 个依赖，退出 0 |
| 严格正序 | 27 PASS，退出 0 | 27 PASS，退出 0 |
| 严格逆序 | 27 PASS，退出 0 | 27 PASS，退出 0 |
| 受限模式注入有证据的拒绝 | 25 PASS，2 UNVERIFIED，退出 0 | 25 PASS，2 UNVERIFIED，退出 0 |
| 受限模式注入意外退出 | 2 PASS，1 FAIL，退出 1（预期） | 2 PASS，1 FAIL，退出 1（预期） |

严格正逆各含真实 MCP、无头看板和三页签草稿回归，零 FAIL、零 UNVERIFIED、零跳过。物理目录严格正序及逆序取消分别约 132 ms 和 143 ms，逆序超时达到阈值后约 186 ms 退出。联接目录分别约 93 ms 和 141 ms，逆序超时达到阈值后约 236 ms 退出。严格模式均观测到直属与自有后代退出，旁路存活，以及唯一终态。

受限模式的两项 UNVERIFIED 均为 Windows 树清理成功路径，分别对应取消与超时。模拟拒绝时仍观测到直属退出、后代及旁路存活和唯一终态。意外故障由 `stop-cancel` 正确判为失败，后续 `codex-incomplete` 和 `connections-browser` 继续通过。两种环境、四种执行方式的实际跳过数均为 0。

## 未测边界

真实登录、生产模型、外部付费服务、生产 Antigravity 宿主和系统级 TEMP/TMP 变更未执行。受限树终止用例继续报告两项未验证，已在普通 Windows 路径独立观测的清理结论与受限夹具分开记录。
