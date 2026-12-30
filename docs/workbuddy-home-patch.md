# WorkBuddy 主目录补丁与隔离 / WorkBuddy home patches and isolation

**Windows 最小兼容范围。** DSH `0.4.0-rc.2` 与 WorkBuddy `0.8.8` 可以使用带补丁的主目录，但只在生产覆盖层下的完整生效表与空白主目录基准严格等价时派发。选已启用的地区并填写精确模型 ID，无需保存 Bridge 连接。点击 **测试当前路由** 后阅读提示，再点击 **确认测试当前路由**。这一步才由 DSH 本地解释其补丁，验证通过后 Bridge 才提交一次固定短提示。网页加载和重新扫描只看文件状态与 CLI 能力。

**Minimum Windows compatibility.** DSH `0.4.0-rc.2` with the reviewed WorkBuddy `0.8.8` can use a patched home only when the full effective table under the production overlay exactly matches the blank-home baseline. Choose the enabled region and exact model ID in an unsaved draft. **Confirm current route test** starts the local check and authorizes one turn if that check passes. The page does not request a DSH config dump on load or rescan.

**Desktop 依赖目录。** 以实际 DSH 主目录为起点，依赖根为 `profiles/desktop/node_modules`，受审插件包位于 `profiles/desktop/node_modules/@huai_xin/dsh-workbuddy`。推荐将两者部署为实际主目录内同卷的物理目录。入口可使用受支持的本地别名，但解析后的入口必须是实际主目录内同一个已核验的物理文件。若 `node_modules` 联接指向实际主目录外，即使目标同卷也会被拒绝。部署边界符合要求后，仍须通过来源与生效配置检查。

**Desktop dependencies.** Relative to the real DSH home, the dependency root is `profiles/desktop/node_modules` and the reviewed package is `profiles/desktop/node_modules/@huai_xin/dsh-workbuddy`. Keep both physical directories beneath the real home on the same volume. A supported local entry alias must resolve to the same verified physical file inside the home. A `node_modules` junction to a target outside the real home is rejected even on the same volume. Source and effective configuration checks still apply.

## 等价条件 / Equivalence

1. 该版 DSH 的 `renderConfigDump` 和启动时的 `prepareProfilePatches` 使用同一套有序 `applyPatches`。实际启动再解析模块，并执行兼容性检查。临时档案明确使用启动时加载，覆盖层关闭 HMR，防止在任务期间重载原补丁。配置档和源检查也拒绝新出现的兼容性授权文件。 [DSH CLI 配置文档](https://github.com/deepseek-ai/deepseek-harness/blob/master/apps/cli/reference/README.md)
2. 两个临时配置档使用同一档案名、发布版 CLI、内置包和生产设置。校验完整有序生效表，要求所有行有唯一 ID，仅去掉当前渲染器在行边界生成且路径来源已知的分组标注。字段、模块名、空行和嵌套内容都参加比较。完整生产覆盖仍固定目标地区、模型、只读权限和空工具允许列表。额外模块、未覆盖的核心字段、不同来源、重复生效 ID、无法解析的转储和诊断内容均拒绝。已有一个完全相同的 WorkBuddy 入口时使用不插入该行的覆盖文件。
3. 预先校验 WorkBuddy 真实入口位于同一主目录内，校验发布包清单及其 20 个运行源码文件的内容指纹，再使用该入口的真实 URI。临时配置和 CLI 可执行文件或启动包的文件标识、大小和改动时间在启动前重查。带补丁的路线要求可定位受信的 Desktop 或 npm 启动入口，拒绝无法识别的包装器。现有 `.env` 一律拒绝。 [WorkBuddy 0.8.8 公共发布包](https://registry.npmjs.org/@huai_xin/dsh-workbuddy/-/dsh-workbuddy-0.8.8.tgz)

The verifier compares ordered effective rows, including fields on disabled rows, and rejects duplicate effective IDs. It skips only the known renderer provenance headers at row boundaries. The actual plugin entry must resolve within the DSH home and match the reviewed release content. Existing matching insertion is reused. An existing `.env`, unknown installation, stderr diagnostic, discrepancy or timeout refuses dispatch. [DSH CLI behavior](https://github.com/deepseek-ai/deepseek-harness/blob/master/apps/cli/reference/README.md)

## 隔离边界 / Isolation limits

Bridge 不读取主目录补丁正文或 WorkBuddy 账户文件。独立短时子进程在有界内存管道中接收官方 DSH 的转储，回给 Bridge 的只有判定枚举。认证仍由原 CLI 和插件在现有主目录自管。专用官方密钥测试与独立 API 页保留各自入口和结果。

Windows 在读取有效配置期间持有补丁的共享只读句柄，拒绝写入或改名。句柄随验证结束释放。派发前重新检查补丁、环境文件、配置档、覆盖文件及模块来源。校验后的同权限文件替换、目录变化或新建 `.env` 仍有进程外竞态。无补丁路径也受同类本地文件变化影响。测试无法证明真实路由身份，除非提供商给出可信回执。

DSH alone interprets the home patch. A short-lived verifier processes bounded dumps in memory and exposes only a verdict. Its Windows read lock covers the patch during comparison. The launcher rechecks state before spawning the same installed CLI. These checks detect ordinary changes and preserve a residual race with same-user writers after the check. They do not attest provider identity or actual charges.

## 验证 / Verification

- 原先 `WORKBUDDY_DEFAULT_UNAVAILABLE` 来自操作者预检，真实 WorkBuddy 仍未确认或派发。上一轮仅查看文件元数据发现主目录补丁。原生离线反例表明，重复的**原始**更新可能被 DSH 完全折叠，重复的**生效**插件行则会留下。上一轮关于原始次数和路径字符串的证据保留，当前验收使用完整生效表、发布内容校验和文件稳定性校验。
- 在 Windows 仓库根目录运行 `node docs/evidence/route-home-patch-offline.mjs "<受信任的 DSH Desktop 安装目录>"`。只使用虚构主目录。原生 CLI 执行帮助、版本和配置转储。生产启动计划的模型阶段被夹具接管。覆盖良性默认模型、已有唯一插件、额外扩展、不同来源、重复生效插件、既有环境文件的边界及 Windows 文件共享行为。
- 配置账号流程用 `node scripts/selftest.mjs --suite=connections-current-route --suite=connections-browser`。使用虚构 CLI 和回环检验良性补丁确认后派发一次，以及来源、重复、核心差异、工具改动、环境文件、取消、超时和在途改动的拒绝。 [知情确认](./evidence/route-patched-confirm-zh.png) [差异拒绝零派发](./evidence/route-patched-rejected-zh.png) [良性补丁回环回执](./evidence/route-patched-synthetic-zh.png)

Windows x64 / Node.js 24.22.0。干净构建 1,678.7 KiB。原生离线及共享锁 15 项、CLI 和中英宽窄屏等聚焦 5 项、严格正序、严格逆序及受限各 29 项通过。正序、逆序和受限分别耗时 143.977 s、143.379 s、144.666 s。在虚构目录展开的公开 WorkBuddy 归档与生产源码指纹一致。本轮未运行真实配置检查或真机推理。此前 Codex 一次派发与 WorkBuddy 零派发的记录保留。

## Windows TEMP/TMP 联接 / Windows TEMP/TMP junctions

含空格的物理目录通过原版 `connections-current-route`。同一虚构环境经 NTFS 联接时，原版在复用已有插件的检查中返回 `WORKBUDDY_CONFIG_MISMATCH`。已有条目使用联接路径的本地 file URI，生产基准使用已核验的物理入口 URI。

只归一化唯一 `dsh-workbuddy` 行的 `name`。接受已批准主目录内模块的原始和规范路径两种拼法。URI 必须是无主机、无查询或片段的标准本地盘符形式，且能按 Node 的文件 URI 规则原样往返。网络或设备形式、异常编码和其他路径在查文件前即拒绝。通过 `fileURLToPath` 解析后，`realpath` 必须精确指向已通过 21 文件指纹校验的入口，并处在真实主目录内。其余行、字段和顺序照常逐字比较。启动前再次核对物理主目录及插件来源。校验后与 CLI 实际启动之间仍有同权限进程改动文件的窗口。

The verifier normalizes only the unique WorkBuddy row's `name`. It accepts the approved logical or physical spelling of the same local module. The URI must round-trip exactly, and `realpath` must identify the fingerprinted file inside the real home. Other rows, fields and order still compare exactly. Retargeting the home junction during verification blocks dispatch, with the previously documented race remaining after the final check.

复跑时在 Windows 的专用临时根下建一个含空格的目录和仅指向该目录的 NTFS 联接，两次分别把 `TEMP` 与 `TMP` 同时指向物理目录和联接目录。用 `node scripts/selftest.mjs --suite=connections-current-route` 复查正式入口和回环，用本页原生脚本复查实际配置输出。夹具自行创建、移除其专用联接，不接触用户已有联接。真实 WorkBuddy、已记录一次派发的 Codex、其他 DSH 版本和非 Windows 文件系统不在本轮验证范围内。

| 验证 / Verification | 物理路径 / Physical | NTFS 联接 / Junction |
|---|---:|---:|
| 修前聚焦复现 | 1/1 | 0/1，`WORKBUDDY_CONFIG_MISMATCH` |
| 修后聚焦，含三页签浏览器及清理 | 5/5 | 5/5 |
| 修后严格正序 | 29/29，158.248 s | 29/29，159.692 s |
| 修后严格逆序 | 29/29，158.497 s | 29/29，160.067 s |
| 修后受限 | 29/29，158.787 s | 29/29，160.421 s |
| 原生离线 | 16/16 | 16/16 |
| 干净构建，1,678.7 KiB | 291 ms | 167 ms |

两侧干净构建的 SHA-256 一致。两侧的已知英文拒绝和 GBK 拒绝分别记 1 项及 2 项 UNVERIFIED，未知拒绝记两项 FAIL，严格模式已知拒绝记一项 FAIL，退出码均符合预期。回环验证同源联接复用派发一次，同名异源、越界、无效 URI、其他字段改动和在途联接改指均零派发。修前独立全量复验曾在联接环境得到正序和逆序各 28/29，本次修前本地复跑使用聚焦用例。

## 2026-12-31 WorkBuddy 单次真机验收 / One-time WorkBuddy live acceptance

在验收树 `497c6db1683e8f3642187a2c503d7f35faabf760` 上，通过独立无头浏览器打开正式受保护设置页。按授权选择指定 WorkBuddy 中国区路线与模型，保持默认强度，使用未保存草稿。旧 WorkBuddy 回执仍为操作者预检、未确认、零派发。本次确认前建立唯一防重标记，页面确认一次，保护后端仅处理一次该草稿请求。

| 证据 / Evidence | 结果 / Result |
|---|---|
| 状态 / Code | `WORKBUDDY_SOURCE_UNVERIFIED`，HTTP 200 |
| 确认与派发 / Confirmation and dispatch | `confirmed: true`，`request: not_sent`，`dispatches: 0` |
| 终态与路由身份 / Terminal and route identity | `terminal: not_observed`，路由身份未核实 |
| 产品耗时 / Product duration | 1,588 ms |
| 清理 / Cleanup | 临时目录 `confirmed`。回执未提供进程树或临时配置档清理字段。独立后台设置服务已关闭，浏览器临时目录已清理。 |

来源检查阶段已阻断。该脱敏回执没有区分插件内容、路径解析或 CLI 启动入口的具体原因。确认机会已消费，防重标记与旧回执原样保留。没有补发，也没有再次调用 Codex。原 Codex 一次派发及其未核实身份的结果仍见第五轮报告。没有记录原始输出、真实配置、认证资料或屏幕，也未测量供应商扣额和内部重试。 [历史验真记录](./round5-plan-a.md)

The authorized WorkBuddy confirmation reached the protected backend once. It returned `WORKBUDDY_SOURCE_UNVERIFIED` before model dispatch, with a confirmed scratch-directory cleanup. The receipt did not identify which source check failed and did not attest a route or a process tree. The claim is spent. The earlier Codex receipt remains separate, and this run did not call either model route.

## 来源阻断后的离线定位 / Offline source diagnosis

已定位本机阻断在 **WorkBuddy 安装目录边界**。只读元数据表明，Desktop profile 的依赖根 `node_modules` 是跨卷 NTFS 联接。沿正式入口解析至该组件时已离开实际 DSH 主目录。校验在打开发行清单或任何 WorkBuddy 文件之前返回。因此旧回执的 `WORKBUDDY_SOURCE_UNVERIFIED` 对应这一步，无法据此判断已安装插件版本、源文件字节、换行或打包差异。

对照核查使用了 CLI 安装元数据和公开发布包。实际解析到 DSH Desktop，静态安装元数据为 `0.4.0-rc.2`，预期的 ASAR 入口存在，CLI 文件快照通过。已审核的 WorkBuddy `0.8.8` 公开归档摘要与记录一致。归档可供虚构夹具复跑，真实主目录外的联接目标和其中的发布文件均未打开。没有运行 CLI、插件、配置转储或真机探测。

正式回执保留外层 `WORKBUDDY_SOURCE_UNVERIFIED`，新增可选的非敏感 `sourceReason`。这一安装在相同目录布局下会对应 `WORKBUDDY_PLUGIN_OUTSIDE_HOME`。独立原因还区分插件未找到、未经审核的版本、入口或包声明无法确认、发行文件完整性无法核实、CLI 启动方式不支持、CLI 安装文件无法核实。设置页显示相应原因，不展示文件路径。旧真机回执未增加此字段。

可支持的处理方式是使用官方 DSH 部署，将 Desktop profile 的实际依赖根及 WorkBuddy 发行文件保留在该环境的真实 DSH 主目录下，并使用受审版本。指向主目录外的联接在跨卷和同卷情况下都被拒绝。无需提交账号信息或复制凭据。该次离线诊断没有迁移、修改安装或重新授权。历史单次确认已消费，后续任何真机验真需另有明确授权。

The offline check located an NTFS junction at the Desktop profile dependency root. It resolves to another volume outside the real DSH home. The source check stops at that boundary before opening any installed WorkBuddy release files. The DSH Desktop CLI installation snapshot passed, and static metadata identified version `0.4.0-rc.2`. The installed WorkBuddy version and bytes remain unverified. Future receipts in the same layout keep the outer code and add `sourceReason: WORKBUDDY_PLUGIN_OUTSIDE_HOME`. A supported deployment keeps the physical dependency root and reviewed release beneath its DSH home. The confirmed live attempt remains closed.

用 `node scripts/selftest.mjs --suite=connections-current-route --suite=connections-browser` 可复跑虚构依赖根跨界、来源原因码和双语设置页。夹具中跨界包与基准文件字节相同，仍返回零派发。Windows x64 / Node.js 24.22.0 的干净构建为 1,678.7 KiB。物理及联接 TEMP/TMP 的聚焦回归各 5/5，严格正序、逆序和受限各 29/29。本轮真实确认及派发均为零。

## 依赖恢复后的单次验真 / One live confirmation after dependency restoration

另行授权后，在验收树 `51e24e2f172f40f01163a08de9936db65cab7ddc` 上只读确认 Desktop 依赖根为实际 DSH 主目录内同卷的物理目录，WorkBuddy 包实际位于该依赖根下。旧 WorkBuddy 零派发回执和 Codex 一次完成、身份未核实的回执保留。正式受保护设置页在独立无头浏览器中打开，仅使用未保存草稿，选择获准的 WorkBuddy 大陆版路线与精确模型，保持默认强度。第二次点击前原子领取此次机会。设置页随后确认一次，后端处理一次，无其他路线确认。

| 证据 / Evidence | 结果 / Result |
|---|---|
| 错误分类 / Classification | `WORKBUDDY_CONFIG_MISMATCH`，HTTP 200，无 `sourceReason` |
| 确认、请求、派发 / Confirmation, request and dispatch | `confirmed: true` / `request: not_sent` / `dispatches: 0` |
| 终态与路由身份 / Terminal and route identity | `terminal: not_observed`，路由身份未核实 / route identity unverified |
| 耗时 / Duration | 产品回执 2,053 ms，浏览器观察 2,100 ms / product 2,053 ms, browser 2,100 ms |
| 进程树与临时目录 / Process tree and scratch directories | 回执未提供进程树状态或原因 / no process-tree status or reason in the receipt. `directoryCleanup: confirmed`，`profileCleanup: confirmed` |
| 设置服务与浏览器 / Settings server and browser | 后台设置服务已关闭，独立浏览器临时目录已清理 / local settings service closed and the isolated browser directory removed |

这次通过了原先的来源阻断位置，停在生效表等价检查。公开回执只能定位到这一阶段，无法区分预期入口无法规范化或生效表内容不等价，也没有具体差异行。未取用转储、私密配置、认证资料、原始回复或屏幕。该次确认机会已用，未补发或调用其他路线。WorkBuddy 实际额度、客户端内部重试和路由身份无可验证证据。旧 Codex 回执的未核实边界保持原义。

The separately authorized WorkBuddy confirmation passed the earlier source boundary and stopped at the effective configuration equivalence check. The sanitized receipt does not identify a differing row or distinguish an expected entry that could not be canonicalized from a table mismatch. The protected backend handled one confirmation and launched zero model requests. Both scratch cleanup fields were confirmed. There was no retry or Codex call. No raw reply, dump, private configuration, authentication material or live screenshot was retained. Billing, upstream retries and route identity remain undetermined.

说明更新后的隔离回归使用虚构 CLI、回环服务和无头 Chrome。`connections-current-route`、`connections-browser-cleanup`、`connections-browser` 严格模式 3/3 通过。该回归覆盖成品入口和浏览器清理，未复现上述机器的有效配置差异。

The documentation-only follow-up passed the three strict suites `connections-current-route`, `connections-browser-cleanup`, and `connections-browser` using fictional CLIs, loopback services, and headless Chrome. These suites cover the product entry point and browser cleanup. The live configuration mismatch was observed only in the protected live check.
