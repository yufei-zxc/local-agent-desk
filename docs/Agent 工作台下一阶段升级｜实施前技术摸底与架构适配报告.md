# Agent 工作台下一阶段升级｜实施前技术摸底与架构适配报告

> 调查版本：PRE-V2.4　｜　调查时间：2026-12-18（北京时间）　｜　性质：只读调查
> 调查对象：Windows 本机（YUFEI）、`C:\Users\Lenovo\.dsh\agent-collab`（V2.2/V2.3）、现网 7788 面板、Watchdog、MCP、各 Agent 客户端
> 证据等级：**E1** 代码/配置原文 · **E2** 自动化测试 · **E3** 真实运行证据 · **E4** 未验证推测/理论估计
> 本次未改动任何代码、配置、服务，未安装依赖，未执行 Git 写操作，未运行真实生产任务。仅新增本报告文件。

---

## A. 正式新方案核对结果

**结论：方案文件未提供，本报告不做逐项方案映射（E1：用户明确说明“方案你不用管我没给你”）。**

- 已检查的候选目录：`docs/`、`docs/V2.3/`、`sessions/`、项目根目录、启动脚本与日志目录。`docs/` 最新文件为《工作台项目进度.md》（2026-12-18 08:41）及 V2.3 的 P0/P1 验收报告，没有名为 V2.4 / 下一阶段 / 架构优化方案的文档。
- 因此第十一节“新方案逐项技术映射”改为：**按任务书§1“下一阶段八大目标”与§6“目标架构适配项”逐条对照现有实现**，标注差距与实施分类（见 J 节）。该映射是适配性基线，不代表对未提供方案的解读。
- 正式方案拿到后，可沿用本报告的 J 节表格结构，把行替换为方案事项即可。

---

## B. 电脑软硬件环境

### B.1 硬件现状（E1，2026-12-18 09:0x 实测）

| 项目 | 实测值 |
| --- | --- |
| 系统 | Microsoft Windows 11 家庭版 中文版，10.0.26200，Build 26200，64 位 |
| CPU | AMD Ryzen 7 8845H w/ Radeon 780M Graphics，8 核 16 线程，最高 3801 MHz |
| 内存 | 物理内存 27.75 GB；采样时可用约 **9.99 GB** |
| 磁盘 | C: 400 GB（剩余 **164.7 GB**）；D: 551.6 GB（剩余 191.4 GB）；物理盘 UMIS RPJYJ1T24MLR1HWY，NVMe SSD 953.9 GB |
| GPU | 核显 AMD Radeon 780M（共享内存，非独立显存）；驱动 32.0.23017.1001，状态 OK。当前 Agent 工具链全部走 CDP/Node，无 CUDA/GPU 推理占用 |
| 进程总量 | 采样时 319 个进程 |

采样时内存占用前列：`dwm` 1.77 GB、`Memory Compression` 1.39 GB、Doubao 主进程(PID 26204) 655 MB（累计 CPU 12510 s）、WorkBuddy-app 551 MB、DeepSeek Harness 472 MB、其他 Doubao 进程 447/313 MB、WorkBuddy-app 394 MB、DeepSeek Harness 426/381 MB。
（未采样瞬时 CPU 利用率曲线 → 标 E4，见 B.3 验证方法。）

### B.2 软件环境（E1）

| 项目 | 版本/状态 |
| --- | --- |
| Node.js / npm | v22.23.2 / 10.9.8 |
| Python | 3.13.16 |
| Git | 2.55.0.windows.5 |
| WSL | 存在（`wsl.exe` 可用，列表未细查） |
| Docker | 未安装 |
| 项目依赖 | `package.json` 声明 `dependencies` / `devDependencies` 为空（零依赖设计），`node_modules` 仅 3 个目录 |
| Git 状态 | 分支 `v2.3-dynamic`，最近提交 `62665fb`；工作区 1 个已修改文件（`docs/工作台项目进度.md` 文档） |
| 浏览器/自动化 | 无独立 Chrome 自动化进程；走三端 Electron 内置 CDP：Doubao 9222、WorkBuddy 9223；另常驻 Playwright MCP（npx `@playwright/mcp@latest`，PID 28124/23868）与两个 qq-bridge MCP |
| Node 常驻进程 | 面板 `node cli.mjs panel --port 7788`（PID 30764）；MCP stdio `src/mcp/mcp-server.mjs`（PID 8824）；WorkBuddy edge-sync；Doubao gcu_runtime worker |
| Agent 相关进程采样 | Doubao ×23（Electron 全家桶）、WorkBuddy-app ×10、DeepSeek Harness ×9、dsh-cua-windows ×2、workbuddy-cu ×1；**无 Qwen/QwenWork 进程，9225/9224 端口未监听** |
| 项目环境变量 | 未发现 NODE_OPTIONS/AGENT_COLLAB_* 等全局环境变量依赖；面板 URL/端口通过 `sessions/.panel-port.json` 与环境变量兜底（mcp-server.mjs:22-33） |

### B.3 承载能力评估（**全部为 E4 理论估计，未做压力测试**）

现状前提（E1/E3）：
- 声明的成员：`mock-planner`、`mock-writer`、`doubao`、`workbuddy`（CLI，disabled）、`workbuddy-ui`、`qwenwork-ui`、`dsh`（disabled）。
- 真实并发上限**不是资源，而是代码**：`TaskEngine.concurrency` 默认 1（`task-engine.mjs:146`，`/api/formation/engine/stats` 返回 `concurrency:1`）；`GuiLock` 全局同一时刻只允许 1 个 GUI 成员占桌面；`routePolicy.maxConcurrent:1`、`scheduler.parallel:false`。**当前“同时跑 3/5/10 个 Agent”在架构上是被串行化的，不存在并行执行。**

| 场景 | CPU（8C/16T） | 内存 | 浏览器/进程 | 任务队列 | 磁盘 I/O | 理论结论（E4） |
| --- | --- | --- | --- | --- | --- | --- |
| 现状（0 并发，配置 3 个真实成员但逐个跑） | 低 | 三套 Electron 常驻约 3.5–4 GB，可用 10 GB | 约 60–70 个 GUI 相关进程 | 0–1 | tasks.json 每次状态迁移整文件重写（94.5 KB/20 任务） | 稳定但闲置大量算力 |
| 3 个并行 GUI 成员（放开锁后） | 3 个 CDP 轮询 + 截图 + 打字，估计吃掉 3–6 核 | 若各开 1 个实例，每实例 0.5–1.5 GB，合计 +1.5–4.5 GB | 每端 Electron 10–25 进程 | 队列可积压 | 截图/产物写入增多 | 理论上可撑，但需要拆 GuiLock 并验证窗口抢焦 |
| 5 个并行 GUI | 接近 8 核上限，打字/截图互相抢焦点 | 需 +3–6 GB，可用余量会被吃光或触发换页 | 进程 100+ | 同步整文件写 + 单事件循环成为瓶颈 | 会话目录膨胀 | 不推荐在现架构直接上；仅“1–2 GUI + 3–5 CLI”组合更现实 |
| 10 个并行 GUI | 明显过载 | 大概率 OOM/换页抖动 | 无法在同一桌面同时操作 10 个窗口（GUI 锁本质） | 同左 | 同左 | **当前架构不可行**，必须 CLI/沙箱化后另谈 |
| 10 个 CLI/无头成员（假设未来有） | 乐观（每个 Node 子进程 + LLM 网络等待） | 每子进程约 50–150 MB | 无 GUI | 队列需持久化 + 背压 | 结果文件增长 | 理论上可行，但需先把并发调度从 1 打开，并抽出存储层 |

后续验证方法（供实施前补做，只读隔离环境）：① 用 `MockDriver` 在临时 `sessionsRoot` 下把 `concurrency` 设为 3/5/10 跑 200 单，记录吞吐与面板 RSS；② 真实桌面按 1→2→3 GUI 逐级加，PerfMon 采 CPU/RAM/句柄；③ 面板进程 24h 空转与 100 单压测前后 RSS/句柄对比，验证内存泄漏；④ 同步写盘导致的 SSE 延迟用事件循环延迟监测（perf_hooks.monitorEventLoopDelay）。

---

## C. 当前项目完整架构

### C.1 项目目录与核心模块（E1）

仓库 `C:\Users\Lenovo\.dsh\agent-collab`（约 90 个 `.mjs` 源码文件 + 7 个 HTML 页面 + 54 个测试脚本）。

| 目录/文件 | 体量 | 职责 |
| --- | --- | --- |
| `src/panel/server.mjs` | 2479 行 / 149.6 KB | 唯一 HTTP 服务：97 处路由判定；`createPanelServer` 一个 902 行的闭包函数（server.mjs:689）装配所有模块并直接内联业务逻辑 |
| `src/panel/index.html` | 5820 行 / 312.6 KB | 主工作台 SPA，内联全部 CSS/JS（108 个 `function` 声明） |
| `src/panel/formation-center.html` / `formation.html` / `workflow.html` / `room.html` / `fleet.html` / `boot-demo.html` | 1135 / 282 / 169 / 1802 / 253 / 402 行 | 其余 6 个独立页面，各自内联脚本 |
| `src/panel/workbench.mjs` | 1007 行 | 面板派单服务：`GuiLock`（全局 GUI 锁，`.gui-lock.json` + 互斥目录）、`SseHub`、`JobRegistry`、`dispatch`（268 行） |
| `src/panel/{presets,agentTasks,activity,autoReview,memberBindings,fleet,conversations-usage}.mjs` | 132–602 行 | 预设方案、面板任务、活动账本、自动审查、成员绑定、车队、用量 |
| `src/formation/agent-registry.mjs` | 211 行 | Agent Registry：成员 CRUD、能力、状态、持久化 `config/…` |
| `src/formation/role-manager.mjs` | 236 行 | Role Registry：预设/自定义职位 |
| `src/formation/team-manager.mjs` + `formation-validator.mjs` | 213 + 173 行 | 固定编队模板与铁律校验 |
| `src/formation/formation-snapshot.mjs` | 176 行 | 任务级编队快照（队长/职位槽/成员冻结） |
| `src/formation/task-engine.mjs` | 738 行 | V2.3 任务引擎：`ask/approve/cancel/retry/getResult/recordQualityEvidence`；单文件 `sessions/.formation/tasks.json` + `results/` + `formation-tasks.jsonl` |
| `src/formation/workflow-manager.mjs` + `stage6.mjs` + `machine-check.mjs` + `acceptance-sandbox.mjs` | 502 + 201 + 318 + 78 行 | V2 工作流（模式 A–D）、独立审查/统计、机器验收（白名单命令）、验收快照 |
| `src/formation/help-request.mjs` | 317 行 | V2.3 WP-01 求助请求：契约、去重指纹、次数限制、状态机、`requests.json` |
| `src/formation/collaborator-matcher.mjs` | — | WP-02 能力匹配 |
| `src/formation/invitation-manager.mjs` | 264 行 | WP-03 邀请、TTR、自动接受策略、`invitations.json` |
| `src/formation/dynamic-formation.mjs` | 307 行 | WP-04 动态临时编队：`DYNAMIC` 类型、临时权限模板、预算、TTL、撤销，`formations.json` |
| `src/formation/dynamic-subtask.mjs` | 552 行 | WP-05 动态子任务：派发前权限检查、幂等、结构化结果、验证、返工、超时，`subtasks.json` |
| `src/formation/dynamic-collab.mjs` | 510 行 | WP-06 闭环编排器：把 WP-01~05 串起来 + `tick()` 周期推进 + 审计 |
| `src/formation/{collab-modes,workflow-manager,…}` | — | 协作门禁、工作流 |
| `src/mcp/mcp-server.mjs` | 495 行 | 零依赖 STDIO MCP Server：11 个工具（含 V2.3 6 个），全部转发 HTTP 到 7788；审计 `logs/mcp-calls.jsonl` |
| `src/panel/room.html` + `src/room/*` + `rulesets/*` | 约 4000 行 | “会议厅”多 Agent 讨论/狼人杀等玩法，`workbenchClient` 调 `/api/dispatch` |
| `src/controller/CollabController.mjs` + `Scheduler.mjs` + `router.mjs` + `approvals.mjs` + `circuitBreaker.mjs` | 1083 + 170 + 267 + 154 + 143 行 | V2 批任务执行器（另一套调度/重试/熔断/审批） |
| `src/drivers/*` | DoubaoDriver 497、WorkBuddyDriver 800、WorkBuddyCliDriver 506、MemberDriver 123、MockDriver 161、cdp 274、credentials 181、factory | 执行驱动：CDP 操 GUI / CLI 子进程 / mock |
| `src/notify/*` | feishu-approval 443、channels 238 | 通知与审批通道（json/console/wecom/wecom-cli 启用；feishu disabled） |
| `src/configSchema.mjs`、`src/cli.mjs` | 130 + 636 行 | 配置 schema 校验、CLI 入口（panel / run / ask 等） |
| `agent-collab.single.mjs` | 1,544,023 B | 构建产物：内嵌 assets 的单文件分发版本（`scripts/build-single.mjs` 生成） |

### C.2 当前架构图（必交图 1）

```mermaid
flowchart TB
  subgraph EXT["外部（真实桌面/浏览器）"]
    DB["豆包工作模式 (CDP 9222)"]
    WB["WorkBuddy (CDP 9223)"]
    QW["QwenWork (CDP 9225, 当前离线)"]
    WX["企业微信机器人 (wecom-cli)"]
  end

  subgraph MCP["MCP 进程（stdio，每个连接器/会话各起一个，无鉴权）"]
    M1["mcp-server.mjs\n11 tools: ask_agent/get_result/cancel_task\nrequest_help/dynamic_status/respond_invitation\ndispatch_dynamic_subtask/verify_dynamic_subtask/cancel_dynamic_collab\nlist_agents/hello_workspace"]
  end

  subgraph PANEL["7788 面板（单 Node 进程 PID 30764，单事件循环）"]
    direction TB
    SRV["server.mjs\nHTTP 路由 + checkRequestSource(Host/Origin/Content-Type)\n无 token 鉴权"]
    WBK["workbench.mjs\nGuiLock / SseHub / JobRegistry / dispatch"]
    CC["CollabController + Scheduler + router + approvals + circuitBreaker"]
    WF["workflowManager + stage6 + machine-check + acceptance-sandbox"]
    TE["TaskEngine\ntasks.json + results/*.txt"]
    DC["dynamic-collab\nhelp-request → matcher → invitation → dynamic-formation → dynamic-subtask"]
    REG["agent-registry / role-manager / team-manager / formation-snapshot"]
    ROOM["room runner + rulesets"]
    UI["index.html + 6 个独立页面 (静态资源)"]
  end

  subgraph FS["持久化（全部本地 JSON/JSONL，无 DB/无事务/无进程锁）"]
    F1["config/collab.json · v23.json · roles.json · teams.json"]
    F2["sessions/.formation/tasks.json · results/\nformation-tasks.jsonl"]
    F3["sessions/.formation/dynamic/*.json + *.jsonl"]
    F4["sessions/<id>/…（211 个历史会话目录）"]
    F5["sessions/.gui-lock.json · .panel-port.json · .member-bindings.json"]
  end

  DRV["drivers/factory → DoubaoDriver / WorkBuddyDriver /\nWorkBuddyCliDriver / MockDriver"]
  LOCK["看护工作台.ps1 (watchdog PID 1788, 30s 轮询)"]

  UI -- "SSE /api/stream + fetch" --> SRV
  DB -- "豆包调用 MCP" --> M1
  M1 -- "HTTP 127.0.0.1:7788" --> SRV
  SRV --> WBK --> CC --> DRV
  SRV --> TE --> DRV
  SRV --> DC --> TE
  SRV --> WF --> TE
  SRV --> ROOM --> WBK
  SRV --> REG
  DC --> F3
  TE --> F2
  WF --> F4
  WBK --> F4
  REG --> F1
  WBK --> F5
  DRV -- "CDP / CLI 子进程" --> DB & WB & QW
  SRV --> WX
  LOCK -- "GET /api/health，掉线重启 cli.mjs panel" --> SRV
```

### C.3 主要调用链（E1）

1. **豆包发起求助 → 动态闭环**：豆包（工作模式）→ MCP `request_help` → `POST /api/formation/dynamic/request-help` → `dynamic-collab` → `help-request.create`（正则防绕过）→ `collaborator-matcher` → `invitation-manager` → `respond-invitation`（ACCEPT）→ `dynamic-formation.createFromInvitation`（冻结成员/能力/权限/策略）→ `dispatch_dynamic_subtask` → `dynamic-subtask.dispatch`（服务端权限检查 + 幂等键）→ `taskEngine.ask` → `dispatcher` → `driver.assign`（CDP 打字进 GUI / CLI 子进程）→ `taskEngine` 轮询结果 → `syncFromEngine`（解析 JSON 结果、产物存在性、回写 `formatValid`）→ `verifyResult`（执行者不能自审）→ `rework` → `cancel_dynamic_collab`（撤销临时授权）。证据：`docs/V2.3/final-acceptance-report.md`、`real-loop-evidence-20261217-03.json`（E2/E3 文档）。
2. **面板一键派单（V2 批任务）**：`POST /api/dispatch` → `workbench.dispatch` → 取 `GuiLock` → `CollabController.run`（Scheduler 按 dependsOn 拓扑排序、router 选成员、approvals 审批、circuitBreaker 熔断）→ `driver.assign` → 结果落 `sessions/<id>/`。会议厅 `workbenchClient` 也走此口。
3. **MCP 同步/异步读结果**：`ask_agent(waitMs)` 或 `get_result` → `GET /api/formation/engine/result` → 分页读取 `results/<taskId>.txt`。
4. **周期任务**：面板 15s `dynamicTickTimer`（server.mjs:2433-2441）→ `dynamicCollab.tick()`（健康轮询/超时/过期/同步子任务）。
5. **Watchdog**：桌面启动项 `看护工作台.lnk` → `看护工作台.ps1` 每 30s 探 `/api/health`，失败重启面板（日志 `workbench-watchdog.log`）。

### C.4 配置关系（E1）

- `config/collab.json`：`sessionsRoot=../sessions`、`routePolicy.maxConcurrent=1`、`scheduler{parallel:false, cliMax:2, guiMax:1}`、`panel 127.0.0.1:7788`、`drivers[7]`（mock×2、doubao 启用、workbuddy-cli 禁用、workbuddy-ui 启用、qwenwork-ui 启用@9225、dsh 禁用@9224）、`notify.channels`（wecom-cli 启用，feishu 禁用）。
- `config/v23.json`：动态协作总开关（当前 `enabled=true`，进度文档 E1）；`invitationPolicy`、`policy`（人数/深度/预算/TTL 钳制）、`maxAutoRequestsPerTask`。
- `config/roles.json`、`config/teams.json`（1 个默认模板 `basic-default`）。
- `sessions/.panel-port.json`、`sessions/.member-bindings.json`、`sessions/.gui-lock.json` 为运行时状态文件。
- 配置读取**分散**：`configSchema.mjs` 只校验 collab.json 结构；`v23.json` 由 `server.mjs` 内 `readV23Config()/sanitizeV23Settings()` 自己解析；`teams/roles` 各自 manager 内部读写；没有统一配置中心。

### C.5 数据/状态/权限/单点标注（必交图 1 配套说明）

- **数据流**：所有持久化都是 `writeFileSync(tmp)+renameSync` 单文件快照（17 个模块各写一套，E1）；审计是 `appendFileSync` JSONL（`formation-tasks.jsonl`、`dynamic/audit.jsonl`、`logs/mcp-calls.jsonl`）。
- **状态流**：TaskEngine：`queued→running→succeeded/failed/timeout/cancelled`；动态：HELP 10 态强校验状态机（help-request.mjs:32-43）、FORMATION 6 态、SUBTASK 10 态；面板任务/工作流另有各自状态机。三套任务状态互不统一。
- **权限检查位置**（全部是服务端“数据层”检查，E1）：
  1. `checkRequestSource()`（server.mjs:191）只校验 Host 本机、Origin 同源、非跨站、写请求 JSON —— **没有用户/Agent 身份认证**。
  2. `help-request.detectBypass()` 文本正则 + 禁工具名 `*`。
  3. `dynamic-subtask.#checkPermission()`：成员能力数值>0 + 临时权限标志不为 false。**只在派发时检查一次，执行期无工具级拦截**。
  4. `dynamic-formation.revokePermissions()`：字段置空 + 可选 hook。
  5. `machine-check`：白名单命令、禁用 `-e/-c`、受信任可执行目录、cwd 必须 realpath 在工作区内、lockedFiles 哈希。
  6. 工作流/审批：确认码 + 版本绑定（飞书通道放弃前实现）。
- **外部依赖**：Node 22 运行时（无 npm 依赖）、三端 Electron 客户端与 CDP 端口、企业微信 `wecom-cli`、Watchdog PowerShell、`lark-cli`（已禁用）。
- **潜在单点故障**：
  - 面板单进程：7788 挂了所有 MCP 调用/页面/调度/动态 tick 全停；由 watchdog 30s 兜底重启（E3 日志有 4 次拉起证据）。
  - TaskEngine / dynamic managers 内存态 + JSON 文件：进程重启时 `RUNNING→FAILED`，队列恢复后**构造器没有调用 `#schedule()`**（task-engine.mjs:160-161 仅 `#load(); #recover();`），重启前已排队任务可能一直停在队列中，直到下一次 ask/cancel/retry 触发调度（E1，推断影响，未实测）。
  - 单一 JSON 文件整文件重写：N 增长后每次状态迁移 O(N) 同步写，阻塞事件循环。
  - MCP stdio 由豆包客户端拉起，端口/配置依赖 `.panel-port.json`；日志观察到多个 MCP PID 与一次 `status:0 PANEL_UNREACHABLE`（E3）。
  - GuiLock：全局互斥锁文件 + 互斥目录，陈旧锁有清理逻辑，但只有一个桌面，排队是硬瓶颈。

---

## D. 代码质量与技术债（必交《代码质量清单》）

> 说明：不因文件大就直接建议拆分，逐条按职责判断。分类：A 保留 / B 优化 / C 拆分 / D 重构 / E 可考虑淘汰。

### D.1 代码质量清单

| 编号 | 文件 / 函数 | 当前问题（E1） | 影响 | 建议 | 修改风险 | 优先级 |
| --- | --- | --- | --- | --- | --- | --- |
| D-1 | `src/panel/server.mjs` `createPanelServer` (L689，902 行)、`handleApi`（97 处路由判定） | 单闭包同时装配 27 个模块并内联 97 个 if 分支业务逻辑；无法单测单路由 | 任何改动回归面巨大；测试只能整机拉起；阅读成本高 | C：按域拆 `routes/{engine,dynamic,formation,room,panel}.mjs` 注册表；业务下沉 service；保留 `createPanelServer` 壳 | 中（路由顺序/错误码必须逐条对照，需 HTTP 级快照回归） | P0 |
| D-2 | `src/panel/index.html`（5820 行，内联 CSS/JS，108 函数）+ 6 个独立 HTML | 前后端状态靠手写 fetch/SSE 拼装，7 个页面各自复制工具函数与样式；无可复用组件 | UI 迭代慢、易与后端状态漂移；无法做前端单测 | B/C：拆 `public/{app.js,api.js,components.css}` 或至少按模块拆 JS；先加接口契约测试锁行为 | 中 | P1 |
| D-3 | 17 个文件重复 `#load/#persist(tmp+renameSync)/#audit`（grep：`renameSync(tmp` 命中 17 个文件；含 task-engine、help-request、invitation-manager、dynamic-formation、dynamic-subtask、agent-registry、role-manager、team-manager、formation-snapshot、presets、activity、agentTasks、approvals、conversations、memberBindings、workbench、workflow-manager） | 无统一存储层；各写一套版本号/字段名/审计格式；无跨进程锁；无 schema 迁移 | 任一模型加字段要改 N 处；并发安全无法统一保证；审计口径不一致 | B→D：先抽 `JsonStore`（原子写+可选备份+审计+乐观版本+容量上限），再逐步迁移；不要一次性全换 | 中高（迁移期需双读兼容） | P0 |
| D-4 | `CollabController/Scheduler`（V2 批任务，`sessions/<id>/tasks.json`）与 `TaskEngine`（V2.3 ask/subtask，`sessions/.formation/tasks.json`）与 `room` runner 三套执行/状态机 | 调度语义重复（串并行、重试、熔断、审批各一份），任务模型字段不同（dependsOn 只在 V2 有、priority 只有 help-request 存不用） | 新增调度能力要改两处；统计/看板口径分裂；新成员接入要适配两条链 | D：先明确两者边界（“会话批任务” vs “跨成员求助引擎”），抽象公共 `TaskStore`/`Dispatcher`，短期只做契约对齐 | 高 | P0 |
| D-5 | `task-engine.mjs` `#schedule` (L386-398)、`#recover` (L174)、constructor (L139-162) | 无 priority/dependsOn；并发默认 1；重启后队列不重新调度；任务永不清理（20 条已 94.5 KB）；超时/取消只靠内存 timer，重启即丢 | 长期运行文件膨胀导致同步写卡顿；重启后队列“假死”；无法表达依赖 | B：加 `priority/dependsOn`（仅 TaskEngine 侧）、启动时 `#schedule()`、保留策略与归档、timer 重建 | 中（需迁移 tasks.json version） | P1 |
| D-6 | 身份与授权：`verifyResult` 只判 `by !== assigneeId`（dynamic-subtask.mjs:441）；MCP 参数 `requesterId/by` 自报；`/api/formation/engine/{tasks,task,result}` 无归属校验（server.mjs:1759-1773）；`cancel/retry/quality-evidence` 硬编码 `local-operator` | 没有真正的调用主体（principal）；任何本机进程/任意 MCP 客户端可冒用 `by` 通过“不得自审” | 自审防线可被绕过；跨任务读结果/取消无权限边界 | D：引入本地身份令牌/会话级 capability（MCP 启动时下发 token，请求携带）；关键动作记录真实主体 | 高（涉及所有端点与 MCP 调用） | P0 |
| D-7 | `server.mjs:1834-1848` `/api/formation/machine-check` | `body.sourceRoot` / `body.cwd` 由调用方任意指定并传给 `createAcceptanceSnapshot` 递归复制整目录 | 本机任意进程可借该接口把任意可读目录复制到 sessions 下（信息外带/磁盘占用） | B：`sourceRoot` 白名单限定在配置的工作区根集合内；快照加大小/文件数上限 | 低 | P1 |
| D-8 | 150 处空 `catch {}`（29 个文件，grep 实测），如 task-engine 15 处、dynamic-subtask 8 处、server 35 处 | 错误吞掉无日志；审计写入失败也静默 | 生产排障无据可查，故障被掩盖 | B：统一 `safe(fn,{log,context})`，至少记录一次结构化日志；审计失败计数暴露到 /api/health | 低 | P1 |
| D-9 | 同步 I/O：每次状态迁移 `writeFileSync` 整文件 + `renameSync`；审计 `appendFileSync`；验收快照同步递归 `copyFileSync`；均跑在面板单事件循环 | 大任务/大目录验收时 SSE 心跳、定时器、HTTP 响应被阻塞 | 并发压力下表现为“面板卡死”，与负载无关 | B：写盘节流/合并（debounce）、异步 fs、验收快照改 worker/子进程，或独立存储层 | 中 | P1 |
| D-10 | 备份文件散落源码树：`src` 180 个 `.bak-*`、`tests` 34、`scripts` 9、其他 67，另有 15 份 `agent-collab.single.mjs.bak-*`（E1 实测计数） | 与项目 `AGENTS.md`“备份放 .dsh\备份\，不在项目里留 .bak”冲突；虽被 .gitignore 忽略，仍污染检索/统计与目录体积 | 误改旧文件、统计失真 | B：一次性归档到备份目录；加 pre-commit/目录检查规则 | 低 | P2 |
| D-11 | `agent-collab.single.mjs`（1.544 MB 生成单文件，`scripts/build-single.mjs`） | 产物与源码全量重复；无 CI 自动校验产物与源码一致；历史上靠人工重建（15 个 bak） | 忘记重建→发布版本与源码漂移 | B：构建脚本写入源文件 sha256 清单/版本头，增加“单文件冒烟 + 指纹一致”检查；发布流程文档化 | 低 | P1 |
| D-12 | 模块级/闭包级全局状态：`createPanelServer` 内 `getDynamicCollab()` 等懒单例 + 模块级常量表（`default` 状态散落） | 状态只能随进程存在；测试隔离靠整机重启或临时 sessionsRoot | 难以做单元级并发/故障注入测试 | B：显式依赖注入（Container/context 参数），把单例收敛到 `appContext` | 中 | P2 |
| D-13 | 错误码/数据结构不统一：三套引擎各有自己的 `XxxError`（status/code/field 风格相近但重复），任务记录字段命名不一（`taskId` vs `subtaskId` vs `workflowId`；`targetMemberId` vs `assigneeId`） | 跨引擎查询/看板需要逐字段映射 | 后续统一任务 API 与可视化成本高 | B：先出统一 `TaskEnvelope` 只读视图，不急着改存储 | 中 | P2 |
| D-14 | 配置散落：`collab.json`、`v23.json`、`roles.json`、`teams.json`、`sessions/.panel-port.json`、`.member-bindings.json`，读取与校验各自实现 | 无单一 schema/默认值来源；热更新只有 v23 一处 | 改配置易出错 | B：统一 config loader + schema 校验 + 变更审计 | 低 | P1 |
| D-15 | 测试依赖真实路径与整机：54 个测试文件多为集成式（起 server、写临时 sessionsRoot、MockDriver）；无覆盖率工具；脚本目录另有 20+ 一次性 probe | 回归慢、难定位失败层级；probe 与测试边界模糊 | 测试维护成本高 | B：补轻量单测（纯函数/状态机）、标注 probe 不纳入 CI | 低 | P2 |
| D-16 | `src/panel/room.html`+`src/room/*`（约 4000 行）+ `src/debateBridge.mjs` 与主协作线并行演进 | 会议厅是独立玩法，复用 `CollabController` 但有自己的规则引擎与 agent | 功能上可保留，但资源占用与审计口径需纳入统一治理 | A/B：保留，纳入统一观测与权限；不与 V2.3/V2.4 主线强耦合 | 低 | P2 |

### D.2 文件分类清单（A 保留 / B 优化 / C 拆分 / D 重构 / E 可淘汰）

- **A 应当保留（设计成熟，稳定复用）**
  - `src/formation/help-request.mjs`（317 行，职责单一、状态机清晰、有测试）
  - `src/formation/collaborator-matcher.mjs`、`formation-validator.mjs`、`formation-snapshot.mjs`
  - `src/formation/dynamic-formation.mjs`、`dynamic-subtask.mjs`（边界清晰，是 V2.3 核心资产）
  - `src/formation/machine-check.mjs`、`acceptance-sandbox.mjs`（安全约束到位）
  - `src/protocol/task.mjs`（V2 批任务契约 + 依赖拓扑）
  - `src/drivers/cdp.mjs`、`driverUtils.mjs`、`MemberDriver.mjs`、`MockDriver.mjs`（薄适配层）
  - `src/notify/feishu-approval.mjs`（已禁用，代码保留可复用其确认码/版本绑定思路）
  - `scripts/build-single.mjs`（构建脚本本身）
- **B 应当优化（保留结构，补能力）**
  - `task-engine.mjs`（加依赖/优先级/重启调度/归档）
  - `workbench.mjs`（900+ 行，拆 `GuiLock` 与 `dispatch` 即可）
  - `workflow-manager.mjs`、`agent-registry.mjs`、`role-manager.mjs`、`team-manager.mjs`
  - `mcp-server.mjs`（加身份令牌与输入校验；工具表外置为数据）
  - `presets.mjs`、`activity.mjs`、`agentTasks.mjs`（统一存储后瘦身）
- **C 应当拆分（单体过大，职责明显可切）**
  - `src/panel/server.mjs` → 路由注册表 + 域服务
  - `src/panel/index.html`（及 `formation-center.html`、`room.html`）→ 独立 JS/CSS 模块
  - `src/controller/CollabController.mjs`（1083 行，run/resume 都 150+ 行）→ 执行/恢复/验收策略分离
- **D 应当重构（架构级）**
  - 三套调度/任务模型统一（D-4）
  - 身份与权限模型（D-6）
  - 存储层统一（D-3）
  - `src/room/*` 与主面板的调用边界（通过显式 API 而非共享闭包）
- **E 可以考虑淘汰（低价值或已被替代）**
  - `src/drivers/WorkBuddyCliDriver.mjs`（`workbuddy-cli` 在配置中 disabled，且依赖外部 token 凭据；若后续不走 CLI 路线可评估下线，但先保留）
  - `agent-collab.single.mjs` 及 15 份 `.bak-*`（若发布统一改为 npm/源码启动，可淘汰单文件分发产物 —— 需用户确认发布方式）
  - `scripts/probe-*.mjs`、`probe-*.json/png`、`npm-test-out.txt` 等一次性探针与输出（移出仓库或归档）

### D.3 循环依赖与依赖方向（E1，静态扫描 import）

- `src` 内**未发现文件级循环 import**（图见附录 3）；最大扇入：`MemberDriver.mjs`(7)、`task.mjs`(6)、`assets.mjs`(4)、`room/engine.mjs`(4)。
- 隐性耦合在 `server.mjs`：它同时 import 27 个本地模块并跨模块读内部字段（如直接操作 `taskEngine.list()` 后拼统计），是事实上的“上帝对象”。

---

## E. Agent 实际运行架构

### E.1 逐个成员（E1/E3，采样于 2026-12-18 09:0x）

| 成员 | 运行形态 | 启动方式 | 独立进程/会话/工作目录 | 权限与文件访问 | 工具/MCP | 任务接收/返回 | 在线检测 | 并发 | GUI 依赖 | 冲突风险 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **Doubao MainAgent（豆包，`doubao`）** | 豆包桌面 Electron（采样 23 个进程；CDP 9222 监听 PID 28924） | 豆包应用以 `--remote-debugging-port=9222` + 工作模式启动；MCP 由豆包客户端以 stdio 拉起 `mcp-server.mjs`（PID 8824，另见历史多 PID） | 进程独立，但会话是豆包自己的聊天窗口；工作目录由驱动在 prompt 里指定，**没有独立沙箱目录** | 与登录用户 Lenovo 完全同权；可读写整个用户目录 | 通过工作模式调 11 个 MCP 工具；也自身具备文件/命令行工具（用户级权限） | 面板把任务通过 CDP 输入到豆包当前会话；结果由读取聊天文本 + 产物文件（`sessions/<id>/`）解析 | CDP 探活 + 选择器校准状态 | 一个窗口一次只能跑一单（GuiLock 全局串行） | 是，强依赖桌面焦点 | 与用户抢占输入焦点；同窗口切换会话会串单（驱动有会话锁约定） |
| **WorkBuddy UI（`workbuddy-ui`）** | WorkBuddy-app Electron（10 进程；CDP 9223 PID 23220） | `wb-restart-with-cdp.cmd` 带调试参数重启应用 | 进程独立；同一 renderer 页面与用户共享视图 | 同用户同权；驱动通过 CDP 操作页面 | 自身工具集；无本项目 MCP 依赖 | CDP 粘贴/发送 prompt → 轮询页面回答 → 写产物/读产物 | CDP 探活 + 选择器校准 | 单窗口串行 | 是 | 只有 1 个 renderer 页，派单期间用户切换会话会读错结果（配置注释 E1） |
| **QwenWork UI（`qwenwork-ui`）** | **当前未运行**（无进程，9225 未监听，E3）；配置启用 | `qw-restart-with-cdp.cmd` 启动 QwenWorkCN.exe --remote-debugging-port=9225 | 独立进程（运行时）；会话锁按 URL chat id | 同用户同权 | 自身工具集 | CDP 同 WorkBuddy | 9225 CDP 探活 | 单窗口串行 | 是 | 重启应用后调试口会丢，需重跑脚本 |
| **WorkBuddy CLI（`workbuddy`）** | 配置 disabled，未运行 | `WorkBuddyCliDriver` spawn codebuddy CLI（`-p --output-format json --permission-mode acceptEdits --add-dir <workspace>`） | 独立子进程；独立 cwd=workspace；**目前无可用凭据**（注释称 lite 构建需外部 token） | 子进程继承用户环境；`--add-dir` 仅限定可加目录，不是 OS 沙箱 | CLI 自带文件/命令工具 | 同步 stdout JSON | 凭据存在 + 静态探测 | 理论上可并行（`scheduler.cliMax:2`），实际禁用 | 否 | 凭据缺失 → 路由自动跳过 |
| **DSH（`dsh`）** | 配置 disabled，9224 未监听；机器上有 DeepSeek Harness ×9 进程（是 DSH 桌面应用本身，非协作驱动） | 需桌面启动带 --remote-debugging-port=9224 + 选择器校准 | 独立进程；CDP | 同用户同权 | 自身工具 | 复用 WorkBuddyDriver（CDP） | 端口 + 校准 | 单窗口 | 是 | 未启用 |
| **Mock（`mock-planner`/`mock-writer`）** | 面板进程内 | 内置 | 无进程 | 无 | 无 | 内存模拟 | 恒在线 | 可并发 | 否 | 无 |

### E.2 关键判断

1. **当前系统不是“真正的多 Agent 独立执行”**，而是**一个执行环境（同一 Windows 用户桌面）驱动的多个界面**（E1 配置 + E3 进程证据）：
   - 三个真实 GUI 成员共用同一桌面、同一用户账号、同一文件权限；`GuiLock` 强制全局同一时刻只有 1 个 GUI 任务（E3：`/api/health` `lock.busy=false`；E1 workbench.mjs `GuiLock` 写 `sessions/.gui-lock.json`）。
   - `TaskEngine.concurrency=1`（E3 `/api/formation/engine/stats` 返回 `concurrency:1`），即使成员不同也全局串行。
   - 物理隔离只有“进程独立 + CDP 端口独立”；没有 OS 级沙箱、独立系统账户、容器或文件系统隔离。
2. 唯一有“非 GUI 独立执行”雏形的是 `WorkBuddyCliDriver`（子进程 + `--add-dir`），但禁用在配置里且缺凭据，**未在生产验证**（E1 配置注释 + E3 无进程）。
3. 重复启动/会话冲突风险（E3/E1）：豆包 MCP 在 `logs/mcp-calls.jsonl` 中出现过多个不同 `pid`（18860、31320 等），说明连接器/会话会各拉一个 stdio 进程；`workbench-watchdog.log` 01:30–01:41 连续 4 次 `panel down → relaunch ok`；`mcp-calls.jsonl` 最后一条 `status:0 ok:false`（面板不可达）。多进程 MCP 本身无状态无害，但泄漏/残留需治理。

---

## F. 运行服务与部署结构

| 服务/组件 | 进程（E3 实测） | 端口/入口 | 启动/保活 | 状态 | 说明 |
| --- | --- | --- | --- | --- | --- |
| 面板 Panel Server | `node cli.mjs panel --port 7788` PID 30764 | `127.0.0.1:7788`（HTTP + SSE `/api/stream`） | 启动项 `看护工作台.lnk` → `看护工作台.ps1`（PID 1788，每 30s 探 `/api/health`）拉起；或手动 `启动工作台.cmd/.ps1/.vbs` | `/api/health` → `ok:true, pid:30764, lock.busy:false`（E3） | 单进程单事件循环；自带 `.panel-port.json` 端口协商 |
| MCP Server | `node src/mcp/mcp-server.mjs` PID 8824（另有历史多 PID） | stdio（由豆包客户端拉起） | 豆包连接器配置；每个连接器/会话独立进程 | 历史日志可用 | 无鉴权，转发 HTTP；`logs/mcp-calls.jsonl` 审计 |
| Watchdog | `powershell -File 看护工作台.ps1` PID 1788 | — | Windows 启动文件夹快捷方式 `看护工作台.lnk` | 运行中（08:40:32 watchdog start interval=30s） | 日志 `workbench-watchdog.log` 记录探测与重启 |
| Playwright MCP | PID 28124/23868 | stdio | 外部（豆包侧） | 运行中 | 与本项目无直接依赖 |
| qq-bridge MCP ×2 | PID 17508/29148 | stdio | 外部 | 运行中 | `C:\Users\Lenovo\.dsh\qq-bridge\src\mcp-*-safe.js` |
| WorkBuddy edge-sync | PID 23136 | 本机端口 | WorkBuddy 应用自带 | 运行中 | 与应用耦合 |
| 企业微信通道 | 面板子进程调用 `wecom-cli.exe` | wecom-cli | 随面板 | 已启用并真机送达（进度文档 E1/E3） | 飞书通道 disabled |
| 浏览器自动化服务 | 无独立服务 | CDP 9222/9223 | 随各自客户端 | 9222/9223 监听 | 9225/9224 未监听 |

**部署结构**：源码直跑（`cli.mjs`），另有单文件产物 `agent-collab.single.mjs` 用于无源码分发。无容器、无 PM2/服务注册（仅启动文件夹 + 计划任务不存在该项目，E1 查询 `Get-ScheduledTask` 无 agent-collab 条目）。

**V2.3 生产状态确认（E1 进度文档 + E3 实测）**：
- `config/v23.json enabled=true`；`/api/formation/dynamic/overview` 预期 enabled=true（进度文档 08:41 验证，E1）；面板 PID 30764 由官方启动器 08:40:11 拉起；watchdog PID 1788 08:40:32 启动。
- 当下数据（E1/E3 实测）：`tasks.json` 20 个任务（succeeded 14 / cancelled 2 / timeout 1 / failed 3），队列空；动态数据 `requests 4、subtasks 9、formations 4、invitations 4`；`sessions/` 下 211 个会话目录；`.formation` 下 `results/` 14 个结果文本。

**重复服务/端口冲突/异常进程/堆积/泄漏**：
- 端口无冲突（7788/9222/9223 各唯一）；但 MCP 存在多实例（历史 PID 多个）→ 建议连接器层收敛。
- 异常/反复拉起证据：watchdog 日志 01:30:28–01:41:01 在约 11 分钟内 4 次 `panel down detected → relaunch ok`（E3）。原因未查（当时正是开发/提交密集期），但说明面板进程有被杀死/崩溃的事实；需在升级前加崩溃原因日志（exit code/stderr 落盘）——目前 `workbench-launch.log` 仅启动输出。
- 无内存泄漏实测数据（E4 未验证）；数据文件体积仍小（tasks.json 94.5 KB），但无保留/归档策略。

---

## G. 状态、权限、并发与持久化分析

### G.1 状态管理
- 三套状态机并存：V2 批任务（`sessions/<id>/tasks.json`）、V2.3 任务引擎（`.formation/tasks.json`）+ 动态三层（request/invitation/formation/subtask）、工作流（`.formation` 内 workflow 存储）。互不强引用，靠 `parentTaskId / sessionId / taskId` 字符串关联（E1）。
- 状态主要在**内存对象**（Map/Set）+ 每次变更写 JSON 快照；进程重启恢复依赖 `#load + #recover`。发现的具体缺陷：TaskEngine 重启后 `queued` 任务不会自动继续（构造器未 `#schedule`，E1）；dynamic-subtask `syncFromEngine` 里遇到引擎任务缺失会把在途子任务标 `NEEDS_ATTENTION`（合理）。
- 时间/超时：TaskEngine 超时、取消依赖 `setTimeout` 与内存 AbortController；面板 15s tick 驱动子任务期限；重启后 timer 丢失，仅 `#recover` 的 RUNNING→FAILED 兜底，**排队任务和 waiting_approval 超时的定时器没有重建**（E1 代码路径，未实测 → 影响标 E4）。

### G.2 权限
- 现有权限是**策略元数据**：`buildTempPermissions` 按角色/工具生成布尔权限并在派发时检查 `capabilitiesSnapshot` 与 `temporaryPermissions`；**不是操作系统/工具执行的强制拦截**。GUI 成员拿到 prompt 后仍可用其客户端全部能力（包括不在 allowedTools 里的动作）。
- 撤销：`revokePermissions` 置空字段并记录 `revocations`，失败记录 `HIGH_PRIORITY_REVOCATION_FAILED` 审计并返回 `ok:false`；没有失败重试队列或运维告警推送（仅审计）。已在途的引擎任务需要走 `cancel_dynamic_collab` 的 `cancelForFormation` 才会调用 `engine.cancel`；单独调 revoke 不会停止在途任务（E1）。
- 任务级隔离：无。`GET /api/formation/engine/tasks` 返回全部任务（可按 sessionId/memberId 过滤但不强制）；`/task`、`/result` 凭 id 直读；所有本机进程均可调。
- 命令执行范围：仅 `machine-check` 的预定义验收命令受白名单/目录/参数限制；Agent 自己执行命令不受本系统任何限制。
- 人工审批边界：`requiresApproval` 可让 ask 任务进 `waiting_approval`，确认码 + 版本绑定 + 审批超时自动取消（飞书通道代码保留，企业微信通道用于通知）；但审批接口本身无身份认证（`/api/formation/engine/approve` 是否校验确认码？确认码机制在 feishu-approval/lark-cli 路径，HTTP approve 端点在 server.mjs:1728 —— 未见强制确认码校验，E1 部分确认，建议复核）。
- OS 级隔离：**无**（同用户、同桌面、同文件系统）。

### G.3 并发
- 进程级：面板单进程单线程事件循环；同步写 JSON 会阻塞。
- 调度级：TaskEngine `concurrency=1`；`memberBusy` Set 保证同一成员同时只有 1 个运行任务；`GuiLock` 全局 1 个 GUI；V2 批任务 `scheduler.parallel=false`。
- MCP：可多个进程并发请求 HTTP，但服务端仍是串行队列；无排队上限、无速率限制（E1 未在任何路由发现限流）。
- 文件写并发：同一面板进程内单线程不会撕裂，但**MCP/其他脚本与面板多进程同时写同一 JSON**（例如测试/脚本直写 sessions）无文件锁 → 理论竞态（E1 无双写保护；E4 影响评估）。

### G.4 持久化
| 数据 | 位置 | 格式 | 写入方式 | 风险 |
| --- | --- | --- | --- | --- |
| 任务引擎 | `sessions/.formation/tasks.json`（94.5 KB/20 条）+ `results/<taskId>.txt` + `formation-tasks.jsonl` | 单 JSON 全量 | tmp+rename，同步 | 无归档；O(N) 重写；无 schema 迁移 |
| 动态协作 | `sessions/.formation/dynamic/{requests,invitations,formations,subtasks}.json` + 同名 `.jsonl` + `audit.jsonl` | 单 JSON 全量 | tmp+rename，同步 | 同上；审计可静默丢失 |
| 面板任务/预设/活动 | 各 panel 模块的 JSON（`sessions/` 下） | 单 JSON | 同上 | 17 份重复实现 |
| 审批/成员绑定 | `sessions/.member-bindings.json` 等 | 单 JSON | 同上 | 同上 |
| 配置 | `config/*.json` | JSON | 人工/接口 | v23 热更新仅单点 |

结论：**当前 JSON 文件在现阶段规模（几十~几百条记录）足够用，不需要数据库**；但需要统一 `JsonStore`（原子写、乐观锁/版本、schema 版本、归档/保留、审计一致），并在任务数过千前决定是否迁移到 SQLite。

---

## H. 安全与隔离分析（逐条回答）

| # | 问题 | 结论 | 证据 |
| --- | --- | --- | --- |
| 1 | Agent 能否读取其他 Agent 任务数据 | **能**。同用户同权；面板引擎任务/结果接口无归属校验，列出全部任务、凭 id 直读结果；`tasks.json`/`results/` 文件可被任何本机进程读 | E1 server.mjs:1759-1773、task-engine `get/list/getResult`；E3 当前 20 条任务全混存 |
| 2 | 不同父任务之间上下文串线风险 | **存在但受控**。子任务派发只传最小上下文（objective/inputRefs/allowedTools/forbiddenActions），不传父 prompt；但 GUI 成员共用同一桌面窗口，若用户切会话或驱动锁失效会串（WorkBuddy 配置注释已承认单 renderer 共享） | E1 dynamic-subtask.mjs:276-299；E1 collab.json 注释；E4 GUI 串线未实测 |
| 3 | 是否可能跨任务修改文件 | **可能**。Agent 在其客户端内拥有完整用户权限，无工作区 chroot；仅 machine-check 的验收命令被限制在 workspaceRoot | E1 machine-check.mjs；E4 实际越权行为未演示 |
| 4 | 是否高权限账户共用 | **是**。所有 GUI/CLI Agent、面板、MCP、watchdog 全部以 Windows 用户 Lenovo 运行 | E3 进程命令行与用户名 |
| 5 | 临时权限能否真正撤销 | **数据层能，执行层不能**。撤销更新动态编队记录并置空权限字段；在途任务需 cancel 流才会被 `engine.cancel`；对 GUI 成员没有能力阻断 | E1 dynamic-formation.mjs:247-270、dynamic-subtask.mjs:245；E4 行为未真机复验 |
| 6 | 权限撤销失败如何处理 | 单个成员失败标记 `ok:false`，记录 `revocations` 与 `HIGH_PRIORITY_REVOCATION_FAILED` 审计并返回给调用方；**无重试队列、无主动告警推送** | E1 dynamic-formation.mjs:260-269 |
| 7 | MCP 是否存在绕过服务端权限检查的路径 | **有边界问题**：MCP 本身只转发，权限检查在服务端；但服务端信任自报的 `requesterId/by`，`verify_dynamic_subtask` 可用他人 id 通过“非执行者”校验；`/api/formation/engine/*` 无归属校验；MCP stdio 无鉴权（任何能启动该命令的客户端/用户都可调用全部 11 工具） | E1 mcp-server.mjs:267-412、dynamic-subtask.mjs:436-450、server.mjs:191-213/1759-1798 |
| 8 | 敏感信息泄露风险 | 中低：代码中未见硬编码密钥；`credentials.mjs` 只暴露来源与指纹；但 `logs/mcp-calls.jsonl` 记录完整请求参数（可能含任务正文/路径），`tasks.json`/`results/`/`*.jsonl` 明文保存任务文本；`config/collab.json` 有企业微信 chatId 与本地 cliPath | E1 credentials.mjs 注释与测试；E1 logs/mcp-calls.jsonl 样本；E1 collab.json |
| 9 | 是否有可靠审计记录 | **基础有，可靠性不足**：JSONL 追加写入（tasks history、dynamic audit、mcp-calls）；但 150 处空 catch 会吞写入失败；无哈希链/不可变性、无轮转、无集中查询 | E1；E3 logs/mcp-calls.jsonl 存在且持续增长 99.8 KB |
| 10 | 是否有 OS 级文件和命令隔离 | **没有**。验收快照是 copy + sha256 manifest，自述“非 OS 级只读隔离”；无独立账户/沙箱/容器；machine-check 仅约束其自身 spawn 的命令 | E1 acceptance-sandbox.mjs:5-6、machine-check.mjs |

---

## I. 测试质量基线

### I.1 数字（E2，来源 `docs/V2.3/full-test-log.txt`，2026-12-18 00:36 全量运行记录）

| 指标 | 数值 | 说明 |
| --- | --- | --- |
| `npm test` 接入的套件文件 | **54** 个（脚本存在 54/54） | package.json `test` 串联 |
| 日志中命中的通过摘要行 | **53** 条 | 1 个套件无标准摘要行（其断言已计入其他行或未打印；未逐行核） |
| 断言通过合计 | **2599 项**（按摘要行求和） | 最强套件：`workbench-review-fixes` 190、`workbench-s1` 173、`v23-dynamic` 107、`panel-ops` 118 |
| 失败 | **0**（退出码 `npm_test_exit=0`） | 最后一行为 `FEISHU_APPROVAL_RESULT pass=29 fail=0` |
| 跳过 | 未见 skip 标记 | 无跳过统计 |
| V2.3 新增核心套件 | `v23-dynamic` 107/107、`v23-panel` 47/47、`v22-security` 29/29、`v22-next` 39/39、`feishu-approval` 29/29 | E2/E1 进度文档 |

### I.2 测试类型分布与缺口（E1 文件审查 + E2）

- **有的**：单元级（状态机/校验器：`formation-registry`、`formation-teams`、`config-schema`、`ledger-cost`、`circuit-breaker`）；集成级（起真实 `createPanelServer` 临时 sessionsRoot + MockDriver：`v23-dynamic`、`v23-panel`、`workbench-*`、`panel-*`、`formation-engine`、`formation-workflows`、`formation-stage6`）；MCP stdio 协议级（`mcp-stdio`）；事故回归用例（`workbench-abort`、`workbench-async-settle`、`workbench-review-fixes` 93 项、`GuiLock` 多进程测试按进度文档 E1）。
- **缺的/弱的**：
  1. 没有真实 GUI Agent 自动化端到端测试进入 `npm test`（真实三 Agent 闭环只在 2026-12-17 人工执行一次，证据为 `docs/V2.3/real-loop-evidence-20261217-03.json`，E3 一次性）。
  2. 没有并发压力测试（多任务并发、10 成员、队列背压、SSE 延迟）、无长稳/内存泄漏测试、无故障注入（磁盘满、JSON 损坏、进程被 kill -9 后的恢复）。
  3. 没有覆盖率统计（无 c8/nyc 配置）。
  4. **Mock 占比较高**：`npm test` 里多数使用 `MockDriver`/临时目录/假 CDP；这些是有效契约测试但不能替代真实 Agent 行为（不构成“假阳性”，但容易被误读为“真机已验证”，报告口径须分开）。
  5. 真机专属脚本（`scripts/_stage6-real-e2e.mjs`、`verify-workbuddy-real.mjs`、`probe-*.mjs`）不在 `npm test`，无固定回归。
  6. 无生产环境回归测试（没有 staging / 影子流量概念）。

### I.3 基线结论
- **代码级回归基线：可用（54 套件、2599 断言全绿，E2）**。
- **真实运行基线：只有 2026-12-17 的一次三 Agent 闭环证据与零散日志（E3）**，不可重复、无基线指标（成功率/时延/RSS）。
- 建议 V2.4 动工前先补 3 个只读基线脚本：`npm test` 全量重跑并存档（确认今天也全绿）、面板 24h RSS/句柄采样、真实 GUI 单轮 e2e 回归脚本（不进日常 CI，人工触发）。

---

## J. 升级目标适配映射（替代“新方案逐项映射”，因方案未提供）

> 列：事项（来自任务书§1/§6）｜现有实现｜相关文件｜差距｜实施方式｜前置依赖｜风险｜分类（A 可直接实现 / B 先优化现有模块 / C 先建基础设施 / D 改架构设计 / E 需外部条件或用户操作 / F 暂不建议）

| # | 事项 | 现有实现（真实文件） | 差距 | 实施方式 | 前置依赖 | 风险 | 分类 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| J-1 | 优化整体架构/模块边界 | 单进程 + server.mjs 上帝闭包 + 三套调度 | 边界模糊、无分层 | 拆路由/域服务；定义 `appContext` 显式依赖；不动存储先拆 server.mjs | 回归测试基线 | 中：路由顺序/错误码回归 | B |
| J-2 | 统一 Agent 身份 | `agent-registry.mjs` 有成员表（id/kind/能力/状态）；无运行主体 token | 无“调用者身份”，MCP/by 自报 | 给每个驱动/MCP 实例发短期 token 或在 HTTP 层加 HMAC；先只对写接口强制 | J-5 配置治理 | 中 | C/D |
| J-3 | 统一能力描述 | `capabilities` 数值表（collab.json drivers + agent-registry）；`capabilitiesSnapshot` 冻结 | 能力是无 schema 的自由对象；与工具权限映射只在 dynamic-subtask 内有一张小表 | 定义 capability schema（枚举 + 0–1 + 可验证性）；校验器 + 迁移旧数据 | 无 | 低 | B |
| J-4 | 统一状态管理与健康检测 | 各引擎自有状态；GUI 探活用 CDP+选择器校准；tick 15s 轮询在途成员（P1-2） | 健康状态不集中、无负载统计（只有 `engine/stats` 的运行/队列数） | 建 `AgentHealth` 聚合（在线/校准/负载/最近错误），只读汇总现有信息 | J-2 | 低 | B |
| J-5 | 统一配置管理 | 5+ 份配置文件各自读取/校验 | 无单一 schema、无变更审计 | 统一 loader + JSON Schema + 热更新审计 | 无 | 低 | B |
| J-6 | 任务生命周期统一 | V2 批任务协议 + TaskEngine + 动态子任务 + 工作流 | 字段/状态机/存储不一致 | 先建只读 `TaskEnvelope` 视图 + 统一 ID 引用；再决定长期合并 | J-1 | 高 | D |
| J-7 | 任务优先级 | 无（help-request 存了 priority 未用） | 不可按优先级调度 | TaskEngine 队列加 priority 排序（先不影响 V2 批任务） | 无 | 低 | B |
| J-8 | 任务依赖关系 | 仅 V2 `protocol/task.mjs` + `Scheduler.mjs` 有 dependsOn + 拓扑校验 | TaskEngine/动态子任务不支持 dependsOn | 把 `protocol/task.mjs` 的 `normalizeDependsOn/validateGraph` 抽成公共工具，TaskEngine 引入 DAG 门控 | J-6 方向 | 中 | B |
| J-9 | 任务分解机制 | 动态子任务（单层派发）+ 工作流模式 A–D 节点 | 无递归/多级分解（maxDepth 仅限求助链） | 复用 dynamic-subtask + formation 深度限制做两级分解；先验证预算/深度 | 身份/权限加固 | 中 | B |
| J-10 | 并发控制/调度器 | TaskEngine concurrency=1；GuiLock 全局 1 GUI；V2 scheduler parallel=false | 无真正并行；无线程/队列隔离；无背压 | 分两步：① 队列上限/拒绝策略 + 按成员类型分池（GUI 1 / CLI N）；② 观测后再谈独立调度进程 | J-11 存储节流、J-14 | 高 | D |
| J-11 | 持久化底座 | 17 份 tmp+rename 重复实现 | 无统一层/无迁移/无归档 | 新增 `JsonStore` 并被新代码使用；老文件保持原样（双轨），逐模块迁移 | 无 | 中 | C |
| J-12 | 并发写入/事务/事件日志 | 单进程内安全；无锁；审计 best-effort | 多进程写有竞态；无事务/事件溯源 | 短期：单写者原则（只有面板写）+ 文件锁 + 审计失败上报告警；中期：事件日志（append-only）替代状态全量重写 | J-11 | 中 | C |
| J-13 | 状态快照/恢复 | 重启恢复逻辑存在但任务队列不重调度；dynamic 有 recover() | 恢复不完整 | 补 `#schedule()` 与 timer 重建；增加启动恢复自检报告 | 无 | 低 | A |
| J-14 | 任务超时/取消/重试/人工接管 | TaskEngine 有 timeout/cancel/retry/waiting_approval；子任务有 timeout/takeOver/rework | 重试与人工接管 UI/审计不闭合；timer 重启丢失 | 补重启重建 timer；把接管动作写进统一审计视图 | J-13 | 低 | B |
| J-15 | 结果独立验收 | machine-check + acceptance-sandbox + verifyResult + 质量证据 | 无 OS 级只读隔离；验收接口 sourceRoot 可任意指定 | 限制 sourceRoot 白名单；验收在快照内跑已实现 | J-18 | 低 | B |
| J-16 | 编队解耦/模板/快照 | `team-manager` 固定模板、`formation-snapshot` 任务快照、`dynamic-formation` 临时编队；固定与动态**已分文件、已解耦**（无相互 import） | 职位预设+自定义已有；缺少“任务级编队配置”的 UI 模板化 | 基本满足；补契约测试锁解耦 | 无 | 低 | A |
| J-17 | 权限最小化/任务级隔离/OS 级隔离 | 元数据层临时权限 + 撤销记录；无执行期强制 | 执行期不拦截、无工作目录隔离 | 阶段一：给 CLI 驱动强制 `cwd=workspace` + 环境白名单；阶段二评估 Windows Job Object / 独立低权账户 / 容器（成本高） | E 类：需用户确认隔离方案与成本 | 高 | E/F |
| J-18 | 审计与可观测性 | JSONL 审计、mcp-calls 日志、watchdog 日志、`/api/health` | 无指标（RSS/延迟/队列深度）、无轮转、空 catch 吞失败 | 加 `/api/stats`（进程 RSS、事件循环延迟、队列深度、各 store 大小）+ 日志轮转 + 审计失败计数 | 无 | 低 | A |
| J-19 | 游戏式/专业工作台双界面 | 现有 7 个独立 HTML（formation-center/workflow/room 等）+ index.html 内联 JS；有 boot-demo 动效 | 无组件化、无统一设计系统、双界面只是多页面 | 先把共享 CSS/API 客户端抽成 `public/shared.js`；双界面在新壳层里做路由切换 | J-2 | 中 | B |
| J-20 | 移动端适配 | 7 页均有 viewport；仅 index.html(15 处) 与 room.html(9 处) 有 @media；其余 0–1 处 | 基本没做移动适配 | 先在 index 做断点与触控目标检查；布局抽 CSS 变量 | J-19 | 低 | B |
| J-21 | 真实多 Agent 独立执行 | 三 GUI 成员同桌面串行；CLI 驱动被禁用 | 不是独立执行环境 | 需用户先定路线：A) 仅修 GUI 轮转稳定性；B) 启用/重建 CLI 路线（独立进程+限定目录）；C) 引入容器/虚拟机（重） | 路线决策 E | 高 | E/F |
| J-22 | 任务队列/数据库 | 内存数组 + JSON；无队列中间件 | 小规模够用 | 暂不引入 DB；规模>1000 任务/天或跨机时再评 SQLite | — | 低 | F（暂缓） |
| J-23 | 独立调度器进程 | 无，全部在面板进程内 | 面板重启即调度中断 | 先做模块化调度器（同进程可单测），不急着独立进程 | J-1/J-11 | 中 | F（暂缓） |
| J-24 | 事件驱动架构 | 现有 SSE + `onEvent` 回调 + append-only jsonl | 混用，无统一事件总线 | 同进程内轻量 EventBus 优先于引入消息队列 | J-1 | 中 | F（暂缓） |
| J-25 | Agent/工具/职位/编队/工作流扩展 | Registry/Role/Team/Snapshot/Dynamic 均存在，新增成员主要是改 `collab.json` | 扩展点分散；工具权限映射只有 6 项 | 把扩展点写进文档 + schema 测试；工具权限表外置成配置 | J-3/J-5 | 低 | B |

**跨版本影响评估**：J-1（拆 server.mjs）、J-6（任务模型）、J-10（并发策略）会触碰 V2.2 批任务和 V2.3 动态闭环，必须做兼容层（旧 API 路径与返回结构保持不变，新逻辑挂在内部）；不涉及 V2.2/V2.3 数据迁移的项：J-3/J-5/J-7/J-13/J-15/J-18。需要迁移的数据：若 TaskEngine 加字段，需给 `tasks.json` 升 `version` 并写向后兼容读取；`config` 合并时需保留原文件位置以免破坏外部脚本引用。

---

## K. 现有架构与目标架构差距 + 目标架构建议图（必交图 2）

### K.1 主要差距

1. **执行模型差距**：目标“真实多 Agent 独立执行/任务级隔离” vs 现状“同用户同一桌面 + 全局串行 + 元数据权限”（E1/E3）。这是最大差距，也是**原方案若假设可以随意加 Agent 数量而不改执行模型，则技术上不可行**（E4 判断，依据见 B.3/E.2）。
2. **引擎统一差距**：三套任务模型与调度并存（E1）。
3. **可靠底座差距**：无统一存储层、无迁移机制、同步写、重启调度缺口（E1）。
4. **身份与权限差距**：无调用主体认证、字段自报、引擎接口无归属校验（E1）。
5. **可观测性差距**：只有日志文件与 health，没有指标、无事件循环监控、无内存趋势（E1）。
6. **前端工程化差距**：7 个内联脚本页面，无组件化/无契约测试，移动端基本未做（E1/E3）。
7. **已有优势（应保留，不要推倒重来）**：零依赖、动态协作闭环模块边界清晰、机器验收安全模型较成熟、测试套件丰厚（2599 断言）、watchdog 自愈可用、E2 全绿（E1/E2/E3）。

### K.2 目标架构建议图（建议方向，非强制）

```mermaid
flowchart TB
  subgraph CLIENT["客户端层（保留现有 7 页 + 新壳）"]
    UI2["Web 工作台（组件化 JS 模块 / 双主题：专业 & 游戏式）"]
    MCP2["MCP 适配进程（带实例 token）"]
  end

  subgraph GW["接入层（同进程模块化，不用微服务）"]
    HTTP["HTTP API 路由表（按域拆分）\ncheckRequestSource + 主体认证 Principal"]
    AUTH["Auth/Permission Center\n本地 token 签发 · 任务级 capability · 审计"]
  end

  subgraph CORE["核心域服务（单进程内，可单测）"]
    REG2["Agent Registry / Role / Team / Snapshot"]
    ORCH["Orchestrator（统一任务视图 TaskEnvelope）\n依赖图 · 优先级 · 并发池(GUI=1, CLI=N)"]
    WF2["Workflow / 验收（machine-check + snapshot）"]
    DYN["Dynamic Collab（HelpRequest→Matcher→Invitation→Formation→Subtask）"]
  end

  subgraph STORE["存储层（新增 JsonStore 抽象）"]
    JS["JsonStore：原子写 · 版本/schema 迁移 · 归档策略 · 写锁 · 审计一体"]
    EV["Event Log（append-only，可回放）"]
    DB["（阈值触发）SQLite 评估"]
  end

  subgraph EXEC["执行层"]
    DRV2["Driver 接口（统一 assign/health/abort/readResult）"]
    GUI["GUI 驱动（CDP，GuiLock）"]
    CLI["CLI 驱动（子进程，工作目录白名单）"]
    MOCK["Mock 驱动"]
    SANDBOX["（可选，E类）低权账户 / 容器沙箱"]
  end

  subgraph OBS["可观测性"]
    MET["/api/stats：RSS · event-loop delay · 队列深度 · store 大小"]
    LOG["结构化日志 + 轮转 + 审计失败计数"]
  end

  UI2 --> HTTP
  MCP2 -->|"Bearer token"| HTTP
  HTTP --> AUTH --> ORCH & DYN & WF2 & REG2
  ORCH --> DRV2
  DYN --> ORCH
  WF2 --> ORCH
  REG2 & DYN & WF2 & ORCH --> JS --> EV
  DRV2 --> GUI & CLI & MOCK
  CLI -.-> SANDBOX
  HTTP --> MET
  ORCH --> MET
```

---

## L. 实施前必须解决的问题（按阻断程度排序）

1. **L-1 明确执行模型路线（需用户拍板）**：继续“1 个 GUI 串行 + 可选 CLI 并行”，还是投入做 OS 级隔离/容器。它决定 J-10/J-17/J-21 能否开工。证据：E1 配置 `concurrency=1`、`GuiLock`；E3 当前三成员但无并行。
2. **L-2 身份与授权模型空白**：MCP 无鉴权、`by/requesterId` 自报、`/api/formation/engine/*` 无归属校验、`verifyResult` 可冒名。任何“权限/安全加固”必须先把主体身份做实。证据：E1。
3. **L-3 持久化统一前先定“单写者”边界**：必须保证同一 JSON 只有面板写；脚本/测试不得直写生产 `sessions`。证据：E1 17 份写实现无锁。
4. **L-4 面板稳定性证据不足**：watchdog 日志 4 次掉线自愈（E3），原因未收（无 exit code/崩溃日志）；升级前先给启动器补 stderr/exit 落盘，否则重构期间无法区分“我们改坏了”还是“本来就偶发”。
5. **L-5 测试基线需当天复跑确认**：`full-test-log` 是 00:36 的，今天代码有文档改动；动工前重跑一次 `npm test` 并归档。另需把真实 GUI 回归脚本化（目前一次性）。
6. **L-6 仓库卫生**：290 份 `.bak`、15 份单文件备份、大量一次性 probe 输出，违反项目 AGENTS.md 的备份规则；不清理会导致改动/审查误判。
7. **L-7 备份/回滚口径统一**：项目 AGENTS.md 要求备份去 `.dsh\备份\`，用户全局规则要求同目录 `.bak-MMDD-HHMM`——两处矛盾（用户规则说“项目规则优先”，但升级做批量改动前需确认本次以哪条为准）。
8. **L-8 machine-check 接口任意 sourceRoot**：属可利用写入/外带面，属低成本可先修的 P1 漏洞。

---

## M. 推荐实施顺序（分阶段，必交图 4 见附录）

> 原则：先基础设施与可观测，再拆壳，再碰并发/执行模型；同一阶段不要同时重构多个高风险底层模块。

### 阶段 0（前置，1–2 天，不改行为）
- 目标：建立可验收基线 + 止血低风险项。
- 模块/文件：`scripts/`（新增只读基线脚本）、`看护工作台.ps1`（日志增强，需备份）、`server.mjs` machine-check 路由（sourceRoot 白名单）、`.bak`/probe 清理脚本。
- 前置：L-5、L-4、用户确认备份口径。
- 风险：低。
- 测试：`npm test` 全量复跑归档；手工验证 health、dynamic overview；machine-check 越界用例（新增）。
- 验收：基线日志入库、越界请求 403、watchdog 日志含 exit code。
- 回滚：备份文件恢复 + git revert 单提交。

### 阶段 1（底座：统一存储 JsonStore + 观测）
- 目标：新代码有统一存储层；面板有基础指标。
- 模块/文件：新增 `src/store/json-store.mjs`（+测试）、`src/panel/server.mjs` 加 `/api/stats`；`task-engine.mjs`/`dynamic-subtask.mjs` 先**只读接入**（不改写入逻辑），再加 `#schedule()` 恢复修复（单独提交）。
- 前置：阶段 0；L-3 单写者约定。
- 风险：中（存储抽象若强行替换会大面积回归 → 本阶段只给新模块用 + 逐步迁移，不换老文件格式）。
- 测试：JsonStore 单测（并发写、损坏恢复、迁移）；TaskEngine 重启队列测试（新增）。
- 验收：所有新测试绿 + 老 54 套件绿 + `/api/stats` 返回 RSS/事件循环延迟/队列深度。
- 回滚：新文件可删；对 task-engine 的改动为单点小提交可 revert。

### 阶段 2（拆 server.mjs + 前端拆分第一步）
- 目标：server.mjs 从 2479 行降到按域路由模块；index.html 抽公共 api.js。
- 模块/文件：`src/panel/routes/*.mjs`、`server.mjs`；`src/panel/public/*`。
- 前置：阶段 1 的 `/api/stats` 与测试基线。
- 风险：中高（97 路由逐一对照）。
- 测试：新增路由契约快照测试（方法+路径+状态码+关键字段），跑全量回归 + 浏览器实点关键页。
- 验收：路由契约快照 97/97 一致；所有页面可打开无 console error。
- 回滚：保留旧 `server.mjs` 副本，开关可切回。

### 阶段 3（身份与权限加固）
- 目标：所有写接口有主体；关键接口归属校验。
- 模块/文件：`mcp-server.mjs`（启动时取 token）、`server.mjs`（Principal 校验）、`dynamic-subtask.verifyResult`（校验验证人身份而非字符串）、`/api/formation/engine/*` 加 owner 校验（面板 UI 用 operator 身份）。
- 前置：阶段 2 路由拆分完成（插鉴权中间件更顺）。
- 风险：高（涉及豆包 MCP 连接器需要配合重配 → E 类：需用户操作客户端）。
- 测试：安全单测（冒名被拒、自审被拒、未授权读 403）+ 真机 MCP 冒烟。
- 验收：旧测试全绿 + 新增攻击用例全被拒。
- 回滚：token 校验加配置开关（默认关→观察→开）。

### 阶段 4（任务引擎能力补齐：优先级/依赖/归档）
- 目标：TaskEngine 支持优先级、dependsOn、保留策略。
- 模块/文件：`task-engine.mjs`、`protocol/task.mjs`（复用拓扑校验）、`tasks.json` version 升级。
- 前置：阶段 1 JsonStore；明确 V2 批任务与 TaskEngine 边界（L-1 只影响并发部分，不影响本项）。
- 风险：中（调度顺序改变会影响测试断言）。
- 测试：新增优先级/依赖/重启恢复/归档测试；全量回归。
- 验收：旧任务文件可读；新测试绿。
- 回滚：version 字段双读；git revert。

### 阶段 5（并发/执行模型 —— 必须先有用户决策）
- 目标：按用户选择的路线落地（GUI 1 + CLI N 或单 GUI 稳定轮转）。
- 模块/文件：`workbench.mjs` GuiLock、`task-engine.mjs` concurrency 池、`WorkBuddyCliDriver.mjs` 或新 CLI 驱动。
- 前置：L-1 决策；阶段 1 观测；阶段 4 队列能力。
- 风险：高（并发是本系统最大行为变更）。
- 测试：Mock 并发压测（3/5/10）→ 真实桌面 2 GUI 灰度 → 24h 观察。
- 验收：无串单、无锁泄漏、RSS 稳定、watchdog 无新增重启。
- 回滚：配置开关 `scheduler.parallel=false` / `concurrency=1` 一键回退。

### 阶段 6（UI 双界面/看板/移动端）
- 目标：游戏式与专业工作台双界面、任务详情/审计页、移动端断点。
- 模块/文件：`index.html` 拆后模块、新模板/CSS、`/api/stats` 可视化。
- 前置：阶段 2、阶段 3（身份）；后端契约稳定。
- 风险：中低（不影响后端状态机）。
- 测试：浏览器实点 + 契约测试；关键页面手动检查列表。
- 验收：每个页面数据与 `/api/*` 返回一致（前后端一致性抽查表）。
- 回滚：保留旧页面路由。

**可以并行的**：阶段 2 的前端拆分与阶段 3 的后端鉴权可并行（不同目录）；阶段 4 与阶段 6 可并行。**必须串行**：阶段 0→1→2→3；阶段 4→5。

---

## N. 风险及回滚建议

| 风险 | 触发点 | 影响 | 缓解 | 回滚 |
| --- | --- | --- | --- | --- |
| 大型重构引入回归 | 阶段 2/3/5 | 生产 7788 面板不可用 | 每阶段独立分支+独立提交；先测试后重启；watchdog 保活 | 保留旧文件/开关；git revert；从 `.dsh\备份` 恢复 |
| 身份校验改动导致豆包 MCP 连接器失效 | 阶段 3 | 真实 Agent 无法求助/查询 | 校验开关默认关，灰度单接口；提前准备连接器配置步骤 | 关开关即恢复旧行为 |
| 并发放开后 GUI 串单/抢焦点 | 阶段 5 | 错误结果写入 | CLI 优先；GUI 仍限 1；先 2 路灰度 | 配置回退 `parallel=false` |
| 数据格式升级失败 | 阶段 4 | tasks.json 读不出 | version 双读；升级前备份 `sessions/.formation` 整目录 | 恢复备份文件 |
| 同步写阻塞导致面板假死 | 阶段 1 前仍存在 | SSE/请求超时 | 先上 `/api/stats` 观测；验收快照移出主线程 | 代码 revert |
| 备份规则冲突导致误覆盖 | 任何修改前 | 无法回滚 | 阶段 0 先与用户确认备份口径并统一执行 | — |
| 文件/命令隔离方案成本过高 | 阶段 5/6 | 预算超支 | 先交付 CLI 目录白名单；OS 级隔离作为 E 类单独决策 | 不做即可，不影响其他阶段 |

---

## O. 需要用户确认的决策

1. **执行模型路线**：A) 维持单 GUI 串行，仅提稳定性；B) 启用/重建 CLI 独立进程路线（需处理 WorkBuddy token 或换 CLI）；C) 上 OS 级隔离（独立账户/容器/虚拟机，成本最高）。我的建议：先 A+B，C 暂缓。
2. **备份规则以哪一个为准**：用户全局规则（同目录 `.bak-MMDD-HHMM`）vs 项目 `AGENTS.md`（搬去 `.dsh\备份\`）。我的建议：升级改动统一按项目 AGENTS.md（全局规则已声明项目优先）。
3. **是否清理仓库中的 290 份 `.bak`、15 份单文件备份、一次性 probe 输出**（移到 `.dsh\备份` 或删除）。建议：移动不删除。
4. **单文件分发 `agent-collab.single.mjs` 是否还需要**：若保留，需要每次构建后自动校验；若不需要，可淘汰以减负。
5. **是否把“真实 GUI 回归”固定为发布前人工 checklist**（因为无法无人值守跑 GUI）：需要用户在发布窗口配合点一下/不操作电脑。
6. **豆包旧连接器「agent-collab 测试」**：是否现在删除/修正（进度文档 S-1 仍未完成，E1）。
7. **是否接受用 SQLite 替换 JSON**：我的判断是当前规模不需要，建议以 `JsonStore` 先走，等任务量过千/天再评估。
8. **身份体系是否引入本地 token**：会影响豆包连接器配置方式（需用户在客户端改一次配置）。

---

## P. 最值得优先处理的十个技术问题

1. **P-1 执行模型不是真并行**：concurrency=1 + GuiLock + 同用户同桌面（E1/E3）——限制 Agent 数量的根因。
2. **P-2 无主体身份认证**：本机任意进程/任意 MCP 客户端可调全部写接口并冒用 `by` 通过自审校验（E1）。
3. **P-3 `/api/formation/engine/*` 无归属校验**：任务与结果全局可读（E1）。
4. **P-4 存储层缺失**：17 份重复的 tmp+rename；无 schema 迁移/归档/锁（E1）。
5. **P-5 server.mjs 上帝闭包**（2479 行/97 路由/902 行单函数）：所有改动的高风险汇点（E1）。
6. **P-6 同步写盘阻塞单事件循环**：每次状态迁移整文件重写 + 验收快照同步复制（E1）。
7. **P-7 TaskEngine 重启后队列不重调度 + timer 不重建**（E1）。
8. **P-8 machine-check 接口任意 sourceRoot 快照复制（越界写入面）**（E1）。
9. **P-9 150 处空 catch + 审计 best-effort**：真实故障静默（E1）。
10. **P-10 可观测性缺失**：无 RSS/事件循环延迟/队列深度指标，面板 4 次掉线原因无记录（E1/E3）。

（紧随其后：前端 5820 行内联单文件 + 无前端测试；290 份 .bak 脏仓库；单文件产物与源码漂移风险。）

---

## Q. 架构师最终结论

- 现有 V2.3 的**领域模块划分（help-request / matcher / invitation / dynamic-formation / dynamic-subtask / dynamic-collab）是合格的**，安全语义（幂等、循环求助拦截、非执行者验证、机器验收白名单、快照哈希）有真代码与 2599 条测试支撑，不需要推倒。
- 真正的短板是**“壳”和“底座”**：`server.mjs`/`index.html` 两个巨型文件、三套任务模型并存、17 份手写持久化、无主体身份、执行期无隔离。这些是升级前必须分批治理的。
- **单凭现有机器（8C/16T + 28 GB，空闲 10 GB）与单用户桌面，直接把真实 Agent 从 3 个扩到 5–10 个并行在架构上不成立**（E4，依据 B.3/E.2）。合理的近期目标是“1 GUI + N CLI 并行 + 完善观测”，把“10 Agent”当作需要沙箱与独立调度的中期课题，而不是现有框架改配置就能达到。
- 推荐先做阶段 0→1（止血 + 观测 + 统一存储），再做阶段 2（拆 server.mjs）与阶段 3（身份加固）；阶段 4/5 在用户拍板路线后启动。每阶段独立开关/独立回滚。
- 不建议现在引入数据库、独立调度器进程、消息队列或事件溯源架构（项目规模不需要，成本高于收益）；建议用同进程模块化 + JsonStore + `/api/stats` 撑住下一阶段。
- 建议在正式新方案提供后，用本报告 J 表结构把方案逐项映射一遍，并重点核对方案里是否包含对“单用户桌面 GUI 并发上限”和“身份/隔离”的正确假设。

---

## 附录 1：当前架构图
见 C.2（mermaid 图 1）。

## 附录 2：目标架构建议图
见 K.2（mermaid 图 2）。

## 附录 3：模块依赖关系图（E1，静态 import 扫描）

```mermaid
flowchart LR
  cli["cli.mjs"] --> factory["drivers/factory.mjs"]
  cli --> ctrl["controller/CollabController.mjs"]
  cli --> conv["controller/conversations.mjs"]
  cli --> appr["controller/approvals.mjs"]
  cli --> router["controller/router.mjs"]
  cli --> chan["notify/channels.mjs"]
  cli --> srv["panel/server.mjs"]
  cli --> schema["configSchema.mjs"]

  srv --> wb["panel/workbench.mjs"]
  srv --> presets["panel/presets.mjs"]
  srv --> atasks["panel/agentTasks.mjs"]
  srv --> mb["panel/memberBindings.mjs"]
  srv --> act["panel/activity.mjs"]
  srv --> ar["panel/autoReview.mjs"]
  srv --> fleet["panel/fleet.mjs"]
  srv --> cu["panel/conversations-usage.mjs"]
  srv --> reg["formation/agent-registry.mjs"]
  srv --> role["formation/role-manager.mjs"]
  srv --> team["formation/team-manager.mjs"]
  srv --> val["formation/formation-validator.mjs"]
  srv --> snap["formation/formation-snapshot.mjs"]
  srv --> te["formation/task-engine.mjs"]
  srv --> cm["formation/collab-modes.mjs"]
  srv --> wfm["formation/workflow-manager.mjs"]
  srv --> dc["formation/dynamic-collab.mjs"]
  srv --> mc["formation/machine-check.mjs"]
  srv --> asb["formation/acceptance-sandbox.mjs"]
  srv --> st6["formation/stage6.mjs"]
  srv --> md["drivers/MemberDriver.mjs"]
  srv --> tsk["protocol/task.mjs"]
  srv --> fa["notify/feishu-approval.mjs"]
  srv --> room["room/index.mjs"]
  srv --> ctrl
  srv --> appr

  wb --> tsk
  wb --> ctrl
  wb --> act
  wb --> atasks

  ctrl --> tsk
  ctrl --> ver["protocol/verifier.mjs"]
  ctrl --> md
  ctrl --> dbg["debateBridge.mjs"]
  ctrl --> chan
  ctrl --> router
  ctrl --> cb["controller/circuitBreaker.mjs"]
  ctrl --> appr
  ctrl --> sch["controller/Scheduler.mjs"]
  ctrl --> conv

  router --> tsk
  md --> tsk
  factory --> mock["drivers/MockDriver.mjs"]
  factory --> dbao["drivers/DoubaoDriver.mjs"]
  factory --> wbd["drivers/WorkBuddyDriver.mjs"]
  factory --> wbc["drivers/WorkBuddyCliDriver.mjs"]
  factory --> md
  dbao --> md & du["drivers/driverUtils.mjs"] & cdp["drivers/cdp.mjs"] & assets["assets.mjs"]
  wbd --> md & cdp & du & assets
  wbc --> md & du & cred["drivers/credentials.mjs"]
  mock --> md

  dc --> hr["formation/help-request.mjs"]
  dc --> mat["formation/collaborator-matcher.mjs"]
  dc --> inv["formation/invitation-manager.mjs"]
  dc --> df["formation/dynamic-formation.mjs"]
  dc --> ds["formation/dynamic-subtask.mjs"]
  mat --> val
  team --> val

  wfm --> mc & st6
  fa --> te
  ar --> act
  room --> eng["room/engine.mjs"] & rr1["rulesets/roundtable.mjs"] & rr2["rulesets/direct.mjs"] & rr3["rulesets/quick.mjs"] & rr4["rulesets/werewolf.mjs"]
```

要点：无文件级循环依赖；`server.mjs` 扇出 27 个本地模块，是依赖中心；`formation/*` 内部基本无环、边界清楚；`room/*` 自成一体只通过 `server` 暴露。

## 附录 4：新方案实施依赖图

```mermaid
flowchart TB
  S0["阶段0 基线+止血\n(bak/probe清理 · machine-check白名单 · watchdog日志 · 重跑测试)"]
  S1["阶段1 底座\nJsonStore + /api/stats + TaskEngine 重启重调度"]
  S2["阶段2 拆 server.mjs + 前端共享模块"]
  S3["阶段3 身份与权限加固\n(MCP token · engine 归属校验 · 自审防冒名)"]
  S4["阶段4 TaskEngine 优先级/依赖/归档"]
  S5["阶段5 并发/执行模型\n(需用户拍板 L-1)"]
  S6["阶段6 双界面/看板/移动端"]

  U["用户决策\n①执行模型路线 ②备份口径 ③清理授权 ④是否保留单文件"]
  S0 --> S1
  S1 --> S2
  S1 --> S4
  S2 --> S3
  S4 --> S5
  S3 --> S6
  S2 --> S6
  U --> S0
  U --> S5
```

## 附录 5：现有代码复用与重构清单

| 模块/文件 | 处理 | 说明 |
| --- | --- | --- |
| `formation/help-request.mjs`、`collaborator-matcher.mjs`、`formation-validator.mjs`、`formation-snapshot.mjs`、`dynamic-formation.mjs`、`dynamic-subtask.mjs`、`machine-check.mjs`、`acceptance-sandbox.mjs`、`protocol/task.mjs`、`drivers/cdp.mjs`、`driverUtils.mjs`、`MemberDriver.mjs`、`MockDriver.mjs` | **复用不动或微调** | 只在其上做安全/接口接入，不改主逻辑 |
| `task-engine.mjs` | **增强** | 优先级/依赖/重启调度/归档/timer 重建 |
| `mcp-server.mjs` | **增强** | token/调用方身份；工具表数据化 |
| `workbench.mjs` | **拆分优化** | GuiLock / JobRegistry / dispatch 分离 |
| `server.mjs` | **拆分** | 路由注册表 + 域服务；保持外部 API 兼容 |
| `index.html` 等 7 页 | **拆分** | 先抽共享 JS/CSS，不改业务 |
| `CollabController.mjs`、`Scheduler.mjs`、`workflow-manager.mjs` | **边界对齐** | 与 TaskEngine 关系明确，暂不重写 |
| `room/*`、`room.html`、`debateBridge.mjs` | **保留，纳入治理** | 不阻塞主线 |
| `WorkBuddyCliDriver.mjs` | **待定** | 若走 CLI 路线则启用并验证；否则列入淘汰评估 |
| `agent-collab.single.mjs` + 15 份 .bak | **待用户确认** | 保留则加一致性校验；不保留则淘汰 |
| `src/**.bak-*`、`tests/**.bak-*`、`scripts/**.bak-*`、probe 输出 | **清理（移动）** | 移到 `.dsh\备份` 或删除，需用户授权 |
| `feishu-approval.mjs` | **保留（禁用）** | 确认码/版本绑定思路可用到企业微信/HTTP 审批 |
| 存储相关 17 个模块 | **逐步迁移到 JsonStore** | 只在加新字段/新功能时顺手迁移，不搞大水漫灌 |

## 附录 6：实施前置条件清单

- [ ] 用户确认执行模型路线（单 GUI / CLI 并行 / OS 隔离）—— L-1
- [ ] 用户确认备份口径（项目 AGENTS.md 优先于全局同目录 .bak）
- [ ] 用户授权清理（移动）仓库 `.bak`/probe/旧单文件备份
- [ ] 用户确认是否保留 `agent-collab.single.mjs` 单文件分发
- [ ] 用户确认豆包旧连接器处理与（若引入 token）MCP 连接器是否可重配
- [ ] 当天重跑并归档 `npm test` 基线（确认 54 套件、2599 断言仍全绿）
- [ ] 给 `看护工作台.ps1` 的启动输出补 exit code/stderr 落盘，拿到 01:30–01:41 四次重启的原因或排除
- [ ] 书面约定“单写者原则”：除面板外任何脚本/测试不得写 `sessions/.formation` 生产文件
- [ ] 修复 `/api/formation/machine-check` 的 `sourceRoot` 任意路径问题（最小止血）
- [ ] 定义统一能力 schema 与工具权限映射表（J-3/J-25）
- [ ] 准备真实 GUI 回归 checklist（发布前人工触发）
- [ ] 所有阶段改动前按确认后的备份规则备份并记录风险/测试数/回滚命令/生效边界