# agent-collab 开发进度报告（交接用）

| 项 | 值 |
|---|---|
| 报告时间 | 2026-12-04 13:50，状态更新 14:08 |
| 项目版本 | 0.2.0（package.json） |
| 项目根目录 | `C:\Users\Lenovo\.dsh\agent-collab` |
| 运行环境 | Node v22.22.2（要求 `>=22`）；**零运行时依赖**，无 `node_modules`、无 lockfile |
| 版本控制 | 已初始化 git，5 个提交，39 个跟踪文件；最新 `e543578`（详见 3.R1 的作者异常提示） |
| 测试基线 | `npm test` → 6 个文件 / **277 项** / 全绿（14:00 实测，exit 0） |

## 0. 一句话现状

P0–P3（探针 → 统一接口 + Mock 全链路 → 三因子路由 + 人工批准闸门 → 协作面板 + 企业微信通知）已全部完成并在 Mock 链路上验证通过。**豆包成员已于 14:01 接通并通过真机验证**（真实豆包写出 706B 产物，机器验收 3/3 通过）。当前 `drivers` 探活到 3 个可用成员：2 个 Mock + 豆包。剩下两个 WorkBuddy 成员仍 `enabled: false`，阻塞点不在代码，在两项外部依赖：WorkBuddy CLI 凭据、调试端口 9223。

---

## 1. 已完成的功能与模块（当前状态）

### 1.1 协议与验收层

| 模块 | 文件 | 行数 | 状态 | 说明 |
|---|---|---|---|---|
| 任务协议 | `src/protocol/task.mjs` | 150 | 完成 | `outputPath` 强制绝对路径且必须落在会话目录内（越界抛错）；能力需求支持 `['file-write']` 与 `[{id,weight,minLevel}]` 两种写法归一化 |
| 验收器 | `src/protocol/verifier.mjs` | 95 | 完成 | 支持 `minBytes / mustContain / mustMatch / mustNotContain / requiredKeys`；**只认产物，不认 driver 的自我汇报** |

### 1.2 Driver 层（四方法契约 + 四个实现）

契约：`health() / assign() / readResult() / abort()`，见 `src/drivers/MemberDriver.mjs`（114 行，含 `assertDriver` 契约校验与统一轮询 `sleep` 工具）。

| 成员 id | kind | 文件 | 行数 | 配置状态 | 真机状态 |
|---|---|---|---|---|---|
| `mock-planner` | mock | `MockDriver.mjs` | 160 | **enabled** | 可跑，含故障注入 |
| `mock-writer` | mock | `MockDriver.mjs` | 160 | **enabled** | 可跑 |
| `doubao` | doubao | `DoubaoDriver.mjs` | 311 | **enabled**（14:01 开启） | **已真机验证通过**：`drivers` 报「豆包可驱动（本地电脑已就绪）」；冒烟产物 `D:/agent-collab-test/p1/sessions/20261204060107-doubao-smoke/artifacts/doubao-check.md`（706B） |
| `workbuddy` | workbuddy-cli | `WorkBuddyCliDriver.mjs` | 504 | disabled | **缺凭据**，`.credentials/` 目录不存在，driver 静态判失败、不启子进程 |
| `workbuddy-ui` | workbuddy | `WorkBuddyDriver.mjs` | 266 | disabled | **9223 未监听**；选择器 `_status: "uncalibrated"`，探活即失败 |

支撑件：`cdp.mjs`（236 行，零依赖 CDP 客户端）、`driverUtils.mjs`（60 行公共纯函数）、`credentials.mjs`（180 行，env > 文件，token 仅以 sha256 前 8 位指纹外露）、`factory.mjs`（55 行，按 kind 注册，`enabled:false` 与未知 kind 均归入 `skipped`）。

### 1.3 路由与闸门

| 模块 | 文件 | 行数 | 状态 |
|---|---|---|---|
| 三因子路由 | `src/controller/router.mjs` | 195 | 完成。`fit×0.6 + availability×0.25 + cost×0.15`；四类硬约束（缺能力 / 等级不足 / 探活失败 / 并发已满）先行淘汰，分数只用于合格候选排序 |
| 批准队列 | `src/controller/approvals.mjs` | 153 | 完成。指纹 `sha256(taskId|title|brief|outputPath|permission)` 前 16 位绑定；重复决定拒绝；原子落盘 |

### 1.4 编排与输出

| 模块 | 文件 | 行数 | 状态 | 说明 |
|---|---|---|---|---|
| 控制器 | `src/controller/CollabController.mjs` | 715 | 完成 | 讨论 → 拆解 → 路由 → 执行 → 验收 → 汇总 → 通知；含 `resume`（只跑已批准未执行的，其余从 `results.json` 合并，不重跑整场） |
| 讨论桥 | `src/debateBridge.mjs` | 124 | 完成但**恒 mock** | 复用 `dsh-debate` 的 `dist`，`mock: true` 写死（见 R3） |
| 通知 | `src/notify/channels.mjs` | 183 | 完成 | `json`（落 `sessions/outbox.jsonl`）/ `console` / `wecom`；失败降级 + 标注 `deliveryFailed`；UTF-8 字节截断 3800 不切半个汉字；仅 `approval` 类 @ 人 |
| 面板后端 | `src/panel/server.mjs` | 366 | 完成 | 零依赖 `node:http`，默认 `127.0.0.1:7788`，占用自动顺延（先 `net` 探测后绑定）；目录穿越防护；同会话串行锁 |
| 面板前端 | `src/panel/index.html` | 513 | 完成 | 单页，四区域：待审批队列 / 会话列表 / 会话详情 / 路由预览；5s 轮询，页面隐藏时停拉 |
| CLI | `src/cli.mjs` | 460 | 完成 | 10 个子命令：`drivers / route / discuss / mock / approvals / resume / approve / reject / panel / demo` |

面板接口实测 **7 个**（`server.mjs` 194–325 行）：`GET /api/health`、`/api/sessions`、`/api/approvals`、`/api/drivers`、`/api/session`、`/api/route`、`POST /api/decide`。

### 1.5 测试（全部为 mock / 假进程，见 R7）

| 文件 | 项数 | 覆盖 |
|---|---|---|
| `tests/mock-e2e.mjs` | 21 | P1 全链路 + 失败路径（含「driver 说完成但没产物 → 验收不通过」） |
| `tests/p2-routing-approval.mjs` | 29 | 路由打分、硬约束淘汰、批准指纹、续跑 |
| `tests/p3-panel-notify.mjs` | 54 | 面板 7 接口、目录穿越、串行锁（断言 `assign` 增量为 1）、通知降级 |
| `tests/workbuddy-driver.mjs` | 26 | 成员契约、校准闸门、路由淘汰 |
| `tests/workbuddy-cli-driver.mjs` | 87 | CLI 参数拼装、输出解析、中止/超时、路由淘汰 |
| `tests/credentials.mjs` | 60 | 凭据优先级、多键解析、不泄露 token |
| **合计** | **277** | 全绿 |

未纳入 `npm test` 的手工测试：`tests/doubao-smoke.mjs`（79 行，**有真实副作用**：驱动豆包并落盘到 `D:/agent-collab-test/p1`）。

### 1.6 运维脚本

| 脚本 | 作用 | 状态 |
|---|---|---|
| `scripts/diagnose-wb.mjs`（218） | WorkBuddy 五段诊断：构建产物 / 凭据 / 命令表 / 探活 / 端口 | 完成 |
| `scripts/set-token.mjs`（222） | 凭据写入 / 查看 / 清除，raw mode 逐字符读、不回显、不进 shell 历史 | 完成 |
| `scripts/probe-ui.mjs`（197） | 通用 Electron CDP 界面探测器，输出建议选择器 | 完成 |
| `scripts/verify-workbuddy-real.mjs`（104） | 真任务端到端验证（探活 → 派单 → 机器验收 → 汇总） | 完成，**未跑过真模型** |
| `wb-diagnose.cmd` / `wb-debug-restart.cmd` | 双击入口；后者先确认进程退干净再带端口启动并自检 | 完成，9223 未成功（R6） |

### 1.7 端到端证据

`sessions/` 下 4 个自包含会话目录（`20261204024147-mock-demo`、`20261204025409-demo`、`20261204025808-demo`、`20261204030144-demo`），产物齐全：`meta.json / plan.md / transcript.json / tasks.json / results.json / approvals.json / ledger.jsonl / artifacts/ / summary.md`。`ledger.jsonl` 逐条记录 `ranked`（全部候选分数与算式）与 `rejected`（淘汰原因），可完整复盘「为什么派给他」。

---

## 2. 未完成 / 待办（含优先级与验收标准）

### P0 — 阻塞真实运行，必须最先做

> 状态更正：T1 已于 14:01 完成（非本次报告作者执行，见 R1）。T2 与 T3 是**二选一**，不是都要做。

| # | 事项 | 具体动作 | 验收标准 |
|---|---|---|---|
| ~~T1~~ | ~~豆包真成员回归~~ **已完成 14:01** | `doubao.enabled: true` + `tests/doubao-smoke.mjs` | 已达成：真实产物 706B，3 项校验通过，`drivers` 探活正常 |
| T2 | WorkBuddy CLI 凭据注入 | 取 key（`https://copilot.tencent.com/profile/`）→ `npm run wb:set-token`（自动写入 `CODEBUDDY_INTERNET_ENVIRONMENT=internal`）→ `npm run wb:check` → `workbuddy.enabled: true` → `npm run verify:wb` | `wb:check` 返回已认证 + 指纹；`verify:wb` 真模型写出文件并通过验收 |
| T3 | WorkBuddy CDP 回退路线（T2 失败的备选） | 托盘退出 → `wb-debug-restart.cmd`（确认 9223 通）→ `probe-ui.mjs --port 9223` → 填 `workbuddy-selectors.json` → `_status: "calibrated"` → `workbuddy-ui.enabled: true` | `drivers` 中 workbuddy-ui 探活通过；单任务派单成功 |

### P1 — 影响可用性与可维护性

| # | 事项 | 说明 | 验收标准 |
|---|---|---|---|
| T4 | **初始化 git 并提交基线** | 当前无版本控制（R1） | `git log` 有首个提交；`.gitignore` 已排除 `.credentials/`、`sessions/` 可选 |
| T5 | 硬编码路径参数化 | 3 处绝对路径（R2） | 换环境变量或配置项后，在非 `Lenovo` 用户名下能跑通 `npm test` |
| T6 | 启用企业微信通道 | `notify.channels` 中 `wecom.enabled: true` + 设 `WECOM_WEBHOOK_URL` + 填 `mentionOnApproval` | 收到待批准通知，深链可点开对应会话 |
| T7 | 并行调度 | `maxConcurrent` 目前只作硬上限，控制器仍逐条 `await`（R8） | 两个无依赖任务的实际耗时明显小于串行之和；`#inFlight` 计数正确 |

### P2 — 增强，不阻塞

| # | 事项 | 说明 |
|---|---|---|
| T8 | 讨论接真模型 | `debateBridge.mjs` 第 79 行 `mock: true` 写死，目前终稿不来自真实模型 |
| T9 | 面板鉴权 + SSE | 现仅靠「只监听回环」这一假设；轮询 5s 无 SSE |
| T10 | 豆包 `abort()` 真中断 | 现在只能停止跟踪，客户端内任务可能仍在跑 |
| T11 | 成本模型接真实计费 | `cost` 只是相对指数，仅用于排序 |
| T12 | `sessions/` 生命周期管理 | 无清理策略，会无限增长 |

---

## 3. 已知问题与风险

### 高

- **R1 版本控制已建立，但有两笔提交来源不明。** 仓库于 14:00:16 由署名 `agent-collab-local <agent-collab@local.invalid>` 的进程初始化，并产生两笔提交：`8f72666`（baseline，含本报告）与 `5a002d0`（开启豆包 + 声称冒烟通过）。作者身份不是本报告作者，**该进程未在报告中登记**。经独立复核，`5a002d0` 陈述的成果属实（产物文件存在、706B、`drivers` 探活正常），但审计时需知道：这两笔提交的执行者未知，不排除是并行会话或人工脚本所为。后续提交请使用真实身份配置（`git config user.name/user.email`），避免继续混入 `local.invalid`。
- **R2 三处硬编码绝对路径，换机即断。**
  - `src/debateBridge.mjs:18` → `DEFAULT_DEBATE_PLUGIN = 'C:/Users/Lenovo/.dsh/plugins-src/dsh-debate'`
  - `src/drivers/WorkBuddyCliDriver.mjs:31` → codebuddy CLI 路径 `C:/Users/Lenovo/AppData/Local/Programs/WorkBuddy/resources/app.asar.unpacked/cli/bin/codebuddy`
  - `scripts/diagnose-wb.mjs:24` → 同上
  
  三项均无环境变量覆盖入口，迁移到其他用户名/安装路径必须先改代码。
- **R3 讨论恒定 mock。** `debateBridge.mjs:79` 的 `mock: true` 是 P1 阶段为了让链路不依赖密钥而写死的，**至今未改**。含义：`plan.md` 与 `transcript.json` 里的「讨论结论」不来自任何真实模型，不能当作分析质量证据。做真实讨论必须先改这一行并配模型密钥。

### 中

- **R4 外部硬依赖 `dsh-debate` 的 `dist`。** 通过 `createRequire` 加载 `plugins-src/dsh-debate/dist/index.js`（CJS 产物）。该插件处于**共存观察期**，`scripts/coexist.mjs` 存在——**不要执行 `coexist.mjs remove`**，否则 agent-collab 的讨论环节立即失效。同时 dist 是构建产物，若上游重新构建导致 API 变动，这里会静默崩。
- **R5 WorkBuddy CLI 无自助登录能力。** 该安装包（v2.176.0）`cli/dist/` 只有 `codebuddy-lite-wb.mjs`，`codebuddy.js`/`lazy/`/`lazy-headless/` 全缺，命令表无 `login` 子命令。裸跑 `codebuddy` 报 `Cannot find module '../dist/codebuddy'` 后进程直接退出，窗口掉回 cmd，用户输入的 `/login` 会打在 cmd 上。**结论：此路必经外部凭据注入，不要再尝试扫码登录。** 相关文案已改为「该 CLI 未认证，配一个即可」，不再误导。
- **R6 9223 未监听。** 上一轮尝试带 `--remote-debugging-port=9223` 重启未生效，进程命令行里无该参数——WorkBuddy 有单实例锁，若托盘未真正退出，新参数会被静默丢弃。`wb-debug-restart.cmd` 已针对此加了「先确认进程退干净 + 启动后自检端口」，但仍需人工确保先退出。
- **R7 277 项测试证明的是「链路正确」，不是「产物正确」。** 全部使用 Mock 或假子进程。豆包已补上一次真机验证（706B 真实产物 + 机器验收），可证明「控制器 + 真 GUI 成员」这条链路成立；但 **WorkBuddy 两个 route 至今零真机验证**。不要用「测试全绿」代替真机验证。
- **R8 并发状态是进程内状态。** `#load` / `#inFlight` 重启即清零，不跨进程共享。面板有同会话串行锁，批准队列用原子落盘 + 状态校验兜底（重复决定会被拒），但**CLI 与面板同时操作同一会话时没有跨进程文件锁**，极端时序下有重复派单的窗口期。

### 低

- **R9 面板无鉴权。** 只监听 `127.0.0.1`，靠「本机可信」假设。放局域网前必须加鉴权——它能批准不可逆动作。
- **R10 企微限频。** 返回 `errcode != 0`（常见 `45009`）或 8s 超时判失败，消息降级写入 `outbox.jsonl` 并标 `meta.deliveryFailed`，不会静默丢。
- **R11 选择器依赖 UI。** 豆包/WorkBuddy 改版需更新对应 `*-selectors.json`；WorkBuddy 未校准时的硬闸门会直接淘汰该成员，不会误点界面（`tests/workbuddy-driver.mjs` 第 5 组有断言）。
- **R12 Mock 产物无实质内容。** 文件头已标注，仅用于验证链路。

---

## 4. 正在进行中的工作

**当前没有活跃进程。** 但 14:00–14:01 之间有一个未登记的会话执行了 T1（建库 → 基线提交 → 开启豆包 → 冒烟），随后自行结束，无驻留。

- 无自动化任务在跑；面板未启动（`cli.mjs demo` 是前台阻塞进程，未驻留）。
- 该外部会话的产出已复核为真：仓库 5 笔提交、`doubao.enabled: true`、冒烟产物 706B。
- 14:08 实测环境状态：`9222` 监听中（豆包 CDP，真实会话页）、`9223` 未监听、`.credentials/` 不存在、`wb:status` 报「未配置凭据」、`cli drivers` 探到 **3 个可用成员**（2 mock + 豆包），`workbuddy` 与 `workbuddy-ui` 因 `enabled:false` 被跳过。
- **下一步的唯一阻塞点**：WorkBuddy 凭据（需账号持有人操作，见 T2）。

**注意**：配置里 `enabled: false` 的成员是被 `factory.mjs` 主动跳过的，`drivers` 命令不会提示「已禁用」，容易误判成「成员不存在」。

---

## 5. 关键代码 / 文档位置指引

### 入口

| 目标 | 位置 |
|---|---|
| 一条命令看全部（跑链路 + 开面板） | `node src/cli.mjs demo` |
| 只开面板 | `node src/cli.mjs panel --port 7788` |
| 预览路由（谁接单、为什么、谁被淘汰） | `node src/cli.mjs route` |
| 成员探活 | `node src/cli.mjs drivers` |
| 全链路 mock | `node src/cli.mjs mock [--no-discussion] [--with-approval] [--approve]` |
| 批准 / 拒绝 / 续跑 | `node src/cli.mjs approve\|reject\|resume <会话目录> <taskId...>` |

### 配置（改这里，不改代码）

| 文件 | 改什么 |
|---|---|
| `config/collab.json` | 成员开关（`enabled`）、能力表与等级、`cost`、路由权重、`maxConcurrent`、面板端口、通知通道 |
| `src/drivers/doubao-selectors.json` | 豆包 UI 选择器 |
| `src/drivers/workbuddy-selectors.json` | WorkBuddy UI 选择器 + `_status` 校准开关 + `endpoint`（9223） |

### 文档

| 文件 | 内容 |
|---|---|
| `README.md`（396 行） | 完整设计说明：路由公式与硬约束、批准指纹、面板四区域与三个安全设计、通知降级、**加新成员的四步**、WorkBuddy 两条路线的实测结论、豆包四个关键锚点、已知限制清单 |
| 本文件 `HANDOVER.md` | 进度快照与交接清单 |
| 代码内注释 | 每个模块头部都有「为什么这么写」的说明（尤其 `server.mjs` 的端口先探后绑、`approvals.mjs` 的指纹动机），改之前请先读 |

### 扩展点（加新成员）

1. 继承 `MemberBase`，实现四方法（模板见 README「加一个新成员」）。
2. `src/drivers/factory.mjs` 的 `REGISTRY` 加一行。
3. `config/collab.json` 的 `drivers` 加一条（`capabilities` 支持 `{能力: 等级}` 或数组）。
4. 控制器**一行都不用改**；`tests/mock-e2e.mjs` 第 8 组已断言这一点。

---

## 6. 交接注意事项

**必做**

1. 先 `npm test` 跑一遍拿基线（应 277 项全绿），任何后续改动以它为对照。
2. 仓库已建立（5 笔提交），接手先 `git log` 看清 `8f72666` / `5a002d0` 两笔外部提交的内容，并配置真实 `user.name/user.email`（R1）。
3. 改任何 driver 前先读 `MemberDriver.mjs` 的四方法契约与 `assertDriver` 校验，契约不满足会被 `factory` 直接跳过且只在 `skipped` 里出现。
4. 改 UI 交互只改 `*-selectors.json`，不要在选择器里写位置启发式——豆包的发送按钮若按位置猜会误点模型选择器（README 已记录此坑）。
5. 真机验证与单测分开做：单测证明参数拼装正确，`verify:wb` / `doubao-smoke` 证明产物正确。

**禁止**

1. **不要执行 `dsh-debate` 的 `coexist.mjs remove`**（R4），会直接断掉讨论能力。
2. **不要删除 `sessions/`**：4 个 demo 会话是当前唯一的端到端运行证据；`outbox.jsonl` 是通知降级的兜底记录。
3. **不要提交 `.credentials/`**，也不要把 token 写进日志、账本、面板输出。核对凭据只用 `npm run wb:status` 看指纹。
4. **不要再尝试 WorkBuddy CLI 扫码登录**（R5），没有界面。
5. 不要把面板暴露到 `0.0.0.0`（R9）。
6. 不要用「测试全绿」作为「真实成员可用」的结论（R7）。

---

## 7. 建议推进顺序

**第一步（已完成 14:01）：建立安全底座 + 拿下第一个真实成员**
1. ~~`git init` + 提交基线~~ 已完成（T4）。
2. ~~豆包真跑~~ 已完成（T1），真实产物 706B / 3 项校验通过。抽象层「Mock 与真成员可互换」这一点已被证实——同一套 controller 代码驱动了真实 GUI。

**第二步（当前唯一步骤，需账号持有人操作）：接通 WorkBuddy**
3. 拿到 key 走 T2（15 分钟）；拿不到则走 T3（CDP 校准，需人工退出托盘，30–60 分钟）。
4. 成功后跑 `npm run verify:wb`，确认路由能在 mock / 豆包 / WorkBuddy 三者间按 `cost` 做出「便宜的干粗活、贵的干细活」的选择。**这是本项目最初的核心命题，至今仍未在 WorkBuddy 上验证**（豆包只证明了单成员可用，未证明跨成员择优）。

**第三步：补齐工程化短板**
5. T5 路径参数化（为换机/交付做准备）、T6 企微通道、T7 并行调度。
6. T8 之后再考虑接真讨论模型——一旦 `mock: true` 改成真实调用，讨论成本与耗时结构都会变，建议先有并行调度与超时兜底。

**判断依据**：T1/T2 完成前，任何关于「多成员协同效果」的结论都不成立；在此之前不建议投入 T8–T12 的增强工作。
