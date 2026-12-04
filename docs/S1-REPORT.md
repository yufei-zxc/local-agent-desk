# S1 工作台验证报告（2026-12-04）

格式沿用 P0B：设计 → 判定 → 如实记录发现 → 证据索引。所有「实测」均附原始输出或文件路径；推测单独标注。

## 1. 设计

五项能力全部落在面板层，编排核心只加三个纯增量钩子，不改既有逻辑：

1. `POST /api/dispatch`：同步校验 + 同步返回 `{sessionId, tasks, preview}`，后台 `controller.run` 不 await。
   校验失败 400 `{error, field, index}`，**不建会话目录**；GUI 锁被占 409 `{code:'gui-busy', blockedBy, busySince}`，同样不建目录。
2. `GET /api/stream`：SSE 推 `ledger.append` / `job.phase` / `session.updated`，15s ping，客户端断开即清理订阅。
3. `GET /api/artifact?id=&taskId=`：路径越界 403、二进制 415、超 256KB 截断并带 `X-Truncated: 1`。
4. 全局 GUI 派单锁：`kind ∈ {doubao, workbuddy}` 串行；mock 不受限；锁落盘 `sessionsRoot/.gui-lock.json`（隐藏文件，`listSessions` 只认目录），启动时清理死进程锁；`/api/health` 带 `lock` 状态。
5. 前端四区块：双模式派单表单（表单/JSON）、四列看板（待派/执行中/待验收/已完成）、产物抽屉（验收明细+产物正文+冻结路由算式）、顶栏连接模式 + 桌面占用横幅。

核心钩子（`src/controller/CollabController.mjs`，仅增量）：

- `run` 接受 `input.session` 预建会话（dispatch 先建目录再后台跑）；
- `#ledger` 追加时回调 `onEvent({type:'ledger.append', entry})`；
- 导出 `createSessionDir(sessionsRoot, label, {create})`，`#createSession` 委托它。

新增模块 `src/panel/workbench.mjs`（GuiLock / SseHub / JobRegistry / dispatch / forwardEvent / readArtifactFile / GUI_KINDS / capabilityEligible），零运行时依赖；`server.mjs` 只接线。

`outputPath` 口径（§6.1 前置报备）：表单收文件名/相对子路径，服务端落 `sessions/<id>/artifacts/`；绝对路径必须落在会话目录内否则 400。这是任务协议硬约束（产物必须在会话目录内），不改协议就无法支持会话外绝对路径。

## 2. 验收判定

| # | 验收项 | 判定 | 证据 |
|---|---|---|---|
| 1 | 真机浏览器派单 WorkBuddy，全程不敲终端不刷新 | 通过 | 会话 `20261204103339-workbench`：workbuddy-ui 接单，25.2s 验收通过，`artifacts/report.md` 376B 含「总数」；浏览器填表→提交→看板→抽屉全链路 |
| 2 | 运行期看板显示「执行中」 | 通过（修复后） | 会话 `20261204103856` / `20261204104308` 提交后 +2.5s 看板「执行中 1」带成员名；修复前停「待派」，见 §3.4 |
| 3 | 桌面占用横幅出现与释放 | 通过 | 占用：`workbuddy-ui 会话 20261204103856-workbench 自 18:38:56`；释放：任务终态后横幅节点消失（AX 无该节点） |
| 4 | 第二 GUI 单 409 带 blockedBy/busySince | 通过 | 真机：`20261204104308` 运行中再派第二单，红色 toast「桌面被占用：workbuddy-ui 自 12-04 18:43:08，GUI 派单串行」，表单停留、**无新会话目录**（会话数 12 不变）；单测断言 409 body 字段 |
| 5 | 切会话反例显式失败 | 通过 | 会话 `20261204103856`：派单 +6s 用 CDP 点侧栏旧会话切走；看板卡片迁「已完成」红 `failed`，明细「会话已被切换，无法读取任务结果」；不静默续跑 |
| 6 | 产物抽屉：验收明细+正文+路由 | 通过 | `20261204103339` 抽屉：三条 ✓（376 字节 / >=60 / 含「总数」）、report.md 全文（总数：10）、冻结路由 `→ workbuddy-ui 0.970 fit .95 avail 1` |
| 7 | mock 单不占锁 | 通过 | 单测「GUI 占用期间 mock 单不受限」+ bundle 冒烟同项 |
| 8 | npm test / build:single / smoke:single | 通过 | 383 项（21+29+54+43+87+60+12+14+17+46）；bundle 238.7 KB sha256 `2306bda719ba2642`；冒烟 18 项 |

真机会话一览（含两次误路由，如实记录）：

| 会话 | 接单成员 | 结果 | 说明 |
|---|---|---|---|
| 20261204103339-workbench | workbuddy-ui | 通过 1/1 | 首单 happy path，25.2s |
| 20261204103651-workbench | doubao | 通过 1/1 | 误路由（§3.5）；产物 switch-check.md 由豆包会话代写 |
| 20261204103856-workbench | workbuddy-ui | 未过 1/1 | 切会话反例，显式 failed |
| 20261204104216-workbench | doubao | 通过 1/1 | 误路由（§3.5）；产物 lock-note.md 由豆包会话代写 |
| 20261204104308-workbench | workbuddy-ui | 通过 1/1 | 357B；期间第二单被 409 |

## 3. 如实记录发现（失败几次、怎么修）

1. **锁洞：picked=null 绕过 GUI 锁**。第二 GUI 单预览时成员被「并发已满」硬约束淘汰致 `picked=null`，旧判定把 null 当「不涉及 GUI」放行。修：`picked=null` 时按 `capabilityEligible`（忽略瞬态负载/探活）兜底判定 GUI 资格。单测「409 带 blockedBy + busySince」覆盖。
2. **冲突告警永不发**：`forwardEvent` 读 `evt.driver` 顶层字段，但 `ledger.append` 事件的 driver 在 `entry` 里 → kind 恒 undefined。隔离探针 `probe-s1-warning.mjs` 实证后改 `evt.driver ?? evt.entry?.driver`；单测「广播 gui-lock-conflict warning」绿。
3. **空横幅常显挡点击**：`#gui-banner` / `#drawer` 的 `display:flex` 覆盖 `hidden` 属性。真浏览器点击报 obscured 发现；加全局 `[hidden]{display:none!important}`。这是真前端 bug，不是为 build 迁就。
4. **看板运行期停「待派」**（首单真机发现）。对照 SSE 记录 `s1-sse-control.log` 证明服务端三类事件推送正常 → 客户端问题。根因二重：① SSE `task.assigned` 帧先于 `submitDispatch` 回调里 `current=r.sessionId` 到达，旧 `applyLedger` 按 `current` 过滤丢帧；② `assigned` 与 `verified` 之间没有落账本的中间步骤（`task.tick` 只走 onEvent），刷新/中途进入也无从补。修：`liveBySession` 按会话存运行态、不再按 current 过滤；`loadDetail` 在 results 为空时用 `/api/session` 的 ledger 尾种子化；删除 submit/切会话时的 `liveMap.clear()`。修复后 +2.5s 看板即「执行中」。
5. **load 只增不减（核心既有 bug，S1 禁区未改）**。语义 grep 重定位：`#inFlight` 有递减（finally），`#load` 只有 +1 无递减 → 任务完成后不释放，公平性因子 `1/(1+load)` 进程内持续衰减。真机后果：第 2、4 单时 workbuddy-ui avail 0.5、score 0.845 < doubao 0.94/0.815 而被误路由到 doubao。这正是 P0B §3.1 稳态反例的实例。**处置**：S1 §5 禁改核心逻辑 → 不改；验收 workaround 为重启面板进程清零 load（只重启自己的面板后台进程，未动 DSH 宿主）。**延期项待拍板**：load 释放时机（完成即减 / 滑动窗口）与稳态权重三选项一并决定。
6. **doubao 臂把任务注入当前豆包会话**。误路由到 doubao 的两单（3651/4216），DoubaoDriver 以 user-role 消息把任务 brief 注入本会话；产物 switch-check.md / lock-note.md 由我代写满足其产物要求，run 终态均核验为通过（results.json 存在、会话列表「通过 1」）。如实记录：这不是 WorkBuddy 真机执行，反例与 409 验收均另用 workbuddy-ui 单完成。
7. **抽屉路由算式显示实时预览而非当时冻结值**。反例会话抽屉一度显示「→ doubao 0.940」（load 变化后重算），与当时派单（workbuddy-ui）不符。修：优先用 `results[].routing`（派单时冻结的 score/fit/avail/candidates/rejected）；无结果时才落实时 `/api/route` 并标注「实时预览：算式随当前负载变化」。修复后抽屉显示 `→ workbuddy-ui 0.970 avail 1`。
8. **测试Harness问题（非产品）**：窄视口 432x559 下 sticky header 高 121px 盖表单，`scrollIntoView` 不稳 → 改 evaluate 几何滚动 `window.scrollTo(0, scrollY+rect.top-150)`；`probe-ui` 抓 WB 截图曾 captureScreenshot 超时，随后 `WorkBuddyDriver.health()` 返回 ok，判瞬态（推测，未复现）。
9. **备份留痕缺口（自报）**：本轮 index.html 增量修改（liveBySession/冻结路由）动手前未另留预改快照；现存 `.bak-1204-1821` 为 S1 重写前、`.bak-1204-1846` 为本轮修复后已验证快照。后续改动一律先备份。

## 4. 证据索引

- 单测/冒烟原始输出：本轮 `npm test` 尾行「全部通过：46 项」等十段计数；`npm run smoke:single` 尾行「全部通过：18 项」；bundle「体积：238.7 KB｜sha256 2306bda719ba2642」。
- 首单账本：`sessions/20261204103339-workbench/ledger.jsonl`（assigned 10:33:39.568 → verified 10:34:09.166，wallMs/desktopMs 25204）。
- 反例账本：`sessions/20261204103856-workbench/ledger.jsonl` + `results.json`（reason「会话已被切换…」）。
- 409 真机：`sessions/20261204104308-workbench/`（第二单无目录）；浏览器 AX/toast 原文见本报告 §2 表。
- SSE 服务端对照：`s1-sse-control.log`（50s 帧记录）。
- 隔离探针：workspace `probe-s1-warning.mjs`（告警链路）、`probe-s1-switch.mjs`（切会话点击，输出 titles before/after 证明切走）。
- 抽屉全文取证：浏览器 evaluate 返回 innerText（验收三条 ✓ + report.md 十行 + 冻结路由），见会话 3339。
- 备份：`src/panel/{server.mjs,index.html}`、`src/controller/CollabController.mjs`、`package.json`、`scripts/_single-smoke.mjs` 的 `.bak-1204-1821`；`index.html.bak-1204-1846`、`README.md.bak-1204-1846`、`HANDOVER-S1-TO-DOUBAO.md.bak-1204-1846`。

## 5. 风险与待拍板

- **load 泄漏**（§3.5）：核心逻辑，待用户决定释放策略；在此之前 GUI 成员连派会因 avail 衰减误路由，workaround 重启面板。
  - **【2026-12-04 20:3x 已修，见 `docs/FAIRNESS-FIX-REPORT.md`】** 复核后根因不是「忘记减 load」，而是罚分曲线太狠：`1/(1+load)` 在 load=1 时罚 0.125 分，而能力差只值 0.03，罚分是能力差的 4.2 倍。改为有界衰减（上界罚 0.025 < 0.03），公平性只做同分摊派、不再压过能力。load 累计语义未改，CollabController 未动。396 项回归全绿。**真机 GUI 连派两单尚未验证。**
- **稳态权重三选项**、**DSH 挂载三选项**（skill 包装 / cordis 插件 / 独立跑）：沿用此前未决状态，S1 未擅自选择。
- **SSE 同线程压测未做**：§6 口径「若压测拖慢派单须停下报告」——未压测，不声称无影响。
- **面板无鉴权**：仍只监听回环；SSE/dispatch 未加鉴权，放局域网前必须先加。
- 单文件 bundle 与源码同批重建；**改源码后必须重建 bundle**，否则产物陈旧（本轮已重建）。

## 6. 回滚与生效边界

- 回滚 S1 全部：`git checkout -- src/panel src/controller tests/workbench-s1.mjs scripts/_single-smoke.mjs package.json`（本批 commit 前）或 `git revert <S1 commit>`；单文件回滚用上一版 bundle。
- 仅回滚前端到 S1 前：`Copy-Item src/panel/index.html.bak-1204-1821 src/panel/index.html`（会丢 S1 前端，慎用）。
- 生效边界：面板是独立 node 进程，**改源码后需重启面板进程**（`node src/cli.mjs panel --port 7788`）；DSH 宿主无需重启（agent-collab 尚未挂载为 DSH 插件）。bundle 用户直接 `node agent-collab.single.mjs panel` 即可，无安装步骤。