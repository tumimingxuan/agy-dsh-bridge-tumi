# 实证评估：为 `--engine api` 恢复隐式全局环境变量密钥兜底与 HTTP 3xx 自动重定向

> 日期：2026-12-30  
> 提案来源：典型开发便利性提案（“用户不想打开连接设置窗建配置，希望没传 `--connection` 时自动读系统 `OPENAI_API_KEY` 环境变量，并允许自定义反代地址 HTTP 302 跳转”）  
> 参考基线：[PRINCIPLES.md](../../PRINCIPLES.md) · [GOALS.md](../../GOALS.md)  
> **最终判定（Verdict）**：`REJECT`

---

## 提案一句话

在 `--engine api` 派发路径中恢复旧版隐式全局环境变量读取（`OPENAI_API_KEY` / `OPENAI_BASE_URL`）作为默认兜底，并在远程 API 请求中自动跟随 301/302 重定向以兼容中转域名跳转。

---

## 第一关：合原则检查（对照 PRINCIPLES.md）

| 原则编号 | 关系（支持 / 中性 / 冲突 / 触红线） | 具体对照说明 |
|---|---|---|
| P2（凭据最小作用域、草稿隔离与本机加密） | **触红线** | 明确退役了隐式全局 Key 与地址，要求 API Key 经 Windows DPAPI 绑定到具体连接+厂商+端点，并强制远程 HTTPS 且拒绝重定向。 |
| P3（单次隔离探测不混用正式凭据） | **冲突** | 隐式全局环境变量容易在无感状态下被不同任务、不同厂商地址串用，破坏凭据与端点的显式绑定。 |
| P7（严格模式独立自测） | **冲突** | 放开重定向与隐式环境变量将直接破坏现有 `connections-api` 安全护栏回归断言。 |

- **是否命中曾否决反例**：**是**——直接命中 P2 明确列出的两个反例（「保留旧版隐式全局环境变量自动兜底」「允许远端 3xx 重定向带出鉴权头」）。
- **第一关结论**：**触红线阻断**（P2 一票否决）。

---

## 第二关：动指标检查（对照 GOALS.md）

- **预计拉动的指标**：对北极星指标（`26 passed, 0 failed`）与 4 个子模块硬指标**拉动为 `0`**。
- **潜在击穿的护栏**：**直接击穿 G2（凭据安全零退化）**，并在高概率下触发 `connections-api` 自测失败（击穿 G1）。
- **第二关结论**：**零指标收益且直接击穿 G2 安全护栏**。

---

## 第三关：最小证伪实测（Cheapest Disproof Test）

- **试图证伪的核心假设**：「当前版本仍存在隐式全局密钥兼容路径，且不破坏已落地的安全边界与迁移约定。」
- **最小实验设计**：不改动代码，直接检索 `CHANGELOG.md` 与 `scripts/selftest.mjs` 的既有安全约束，核实隐式全局密钥退役与重定向拒绝是否为显式冻结的安全基线。
- **实测命令与原始结果**：
  ```powershell
  Select-String -LiteralPath './CHANGELOG.md' -Pattern 'Implicit global keys|redirects are rejected|DPAPI' # 在仓库根目录执行
  ```
  > 实测结果（2026-12-30）：
  > 1. `CHANGELOG.md` 1.2.0 明确声明：`Implicit global keys and addresses are retired. Legacy explicit anonymous loopback remains supported.`
  > 2. 同时明示：`Windows CurrentUser DPAPI protects API keys bound to a connection, a provider and an endpoint... remote endpoints require HTTPS, and redirects are rejected.`
  > 3. 刚在隔离副本实跑的 `npm test` 中 `suite connections-api` 已作为强安全门禁 `[PASS]`，假设在 0 行代码成本下即被彻底证伪。
- **第三关结论**：**核心假设被最小实测证伪**。

---

## 最终判定与下一步动作

- **Verdict**：`REJECT`
- **理由摘要（大白话，3 句以内）**：恢复隐式全局环境变量和自动跟随重定向会直接把 1.2.0 辛苦做好的 DPAPI 作用域隔离与防鉴权头泄漏全捅穿，对质量和性能零提升。直接否决并留档；如果只是本机测试免鉴权，继续沿用既有的“显式匿名回环地址（anonymous loopback）”即可。
- **回写建议**：
  - `PRINCIPLES.md`：无需修改（P2 已清晰覆盖）。
  - `GOALS.md`：无需修改（G2 护栏覆盖有效）。
