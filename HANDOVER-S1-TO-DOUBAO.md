# agent-collab 工作台 S1 · 执行指令（致豆包）

> 写于 2026-12-04 18:3x。上一手已经把这轮方案吵完了，结论收敛在这里。
> **本文件是执行指令，不是方案讨论。** 看完 §1、§2 就能开工；§5 是禁区，动之前必读。
> 收到后先回一句「确认 S1 范围」，再动手。

---

## 0. 一句话

给现有面板加「能派活」：一个派单接口 + 一个派单表单 + 一个任务看板 + 一条实时流 + 一个产物抽屉，外加一把防抢桌面的锁。**不碰编排核心，不碰云，不重写前端框架。**

---

## 1. 你接手时的真实状态（2026-12-04 18:30 核实）

| 项 | 事实 |
|---|---|
| 项目根 | `C:\Users\Lenovo\.dsh\agent-collab` |
| 运行时 | Node v22.22.2，零运行时依赖，无 `node_modules` |
| 成员 | `mock-planner`、`mock-writer`（模拟）、`doubao`（真 GUI，9222）、`workbuddy-ui`（真 GUI，9223）；`workbuddy` CLI 路线 `enabled:false` 已搁置 |
| 面板 | `src/panel/server.mjs`：**只有 6 个 GET + 1 个 POST**（`/api/health`、`/api/sessions`、`/api/approvals`、`/api/drivers`、`/api/session`、`/api/route`、`POST /api/decide`）。**没有任何"新建会话/派单"的接口** |
| 面板前端 | `src/panel/index.html`，vanilla JS，单页暗色，5s 轮询，深链 `#session=` |
| 已证的事 | ① controller 真派单给 `workbuddy-ui` 跑通过（22 秒，产物 26 字节）② 豆包真机产物 706B ③ WorkBuddy 真机产物 1850B（38 秒） |
| 未证的事 | **从浏览器发起派单**——这就是 S1 要补的 |

**别信文档里的测试条数**（不同文件写了 277 和 337）。以你跑出来的 `npm test` 为准。

---

## 2. 开工前只读这三个文件

1. `src/panel/server.mjs` —— 接口怎么写的、`sendJson` 签名、静态资源白名单、路径校验怎么做的
2. `src/panel/index.html` —— 现有前端风格与 `data-act` 事件模式
3. `HANDOVER-TO-DOUBAO.md` §1、§2、§6 —— 系统全貌与上一手画的禁区

**不要重读** `PEER-RESEARCH.md`（那是别人的调研，与本阶段无关）、不要重做 T1/T3 的真机校准。

---

## 3. S1 要做的五项

### 3.1 后端：`POST /api/dispatch`

```
入参: { objective, tasks: [{ title, brief, requiredCapabilities, permissionNeeded,
                            outputPath, acceptance }], skipDiscussion? }
出参: { sessionId, taskCount }        ← 同步返回，不等派单完成
行为: 建会话目录 → normalizeTask 校验 → 写入 tasks.json → 启动 controller.run（不 await）
错误: 校验失败 400 + 字段定位；outputPath 越界 400；并发超限 409（见 3.4）
```

纪律：**HTTP 不能 await 整个 run**（GUI 一单 38~60s，`deadlineMs` 600s）。派单在后台跑，接口立刻返回。

### 3.2 后端：`GET /api/stream`（SSE）

推三类事件：`ledger.append`、`job.phase`、`session.updated`。

- `text/event-stream`，每 15s 发一次 `: ping` 心跳
- 客户端断开要清理订阅，不能泄漏
- **只推事件，不做业务**——不能因为某个连接卡住就阻塞 controller

降级：SSE 不可用时前端退回 5s 轮询（现有逻辑保留）。

### 3.3 后端：`GET /api/artifact?id=&taskId=`

读 `sessions/<id>/artifacts/<file>` 的文本。

- 路径必须 `resolve` 后 `startsWith(sessionDir)`，越界 403
- 只回文本，`Content-Type: text/plain; charset=utf-8`
- 默认截断 256KB，响应头带 `X-Truncated: 1`
- 二进制（png 等）本阶段**不做**，返回 415 并说明

### 3.4 后端：全局 GUI 派单锁

`config/collab.json` 里 `maxConcurrent: 1`，但并行调度没实现。工作台必须自己兜住：

- 全局一个锁：任一时刻**只允许一个 `kind` 属于 `doubao` / `workbuddy` 的派单在跑
- 第二个派单请求 → 409，返回 `{ blockedBy: <driverId>, busySince }`
- mock 成员不受限
- 锁要落盘或可查询（前端要显示「谁在占用桌面」）

### 3.5 前端：四个区块

| 区块 | 内容 | 判断标准 |
|---|---|---|
| 派单表单 | objective + 任务清单（标题/brief/能力/权限/产物路径/验收）；表单与 JSON 双模式 | 校验错误定位到字段，不能只弹一个「参数错误」 |
| 任务看板 | 四列：待派 / 执行中 / 待验收 / 已完成（含失败、已拒） | 卡片随 SSE 自动迁移，不刷新页面 |
| 产物抽屉 | 点任务看：验收明细逐条、产物正文、路由算式（谁被淘汰为什么） | 能直接读到 `t4-localexec.md` 的内容 |
| 顶栏状态 | 连接模式（SSE/轮询/离线）、成员健康点、**桌面占用横幅** | 有 GUI 任务在跑时横幅必须出现 |

前端纪律（照 `WORKBENCH-PLAN.md` §4.3）：单向数据流、统一 `refreshAll()`、渲染函数之间不互相调用、每个容器一个 `click` 委托。

---

## 4. 验收（必须真机，不接受 mock）

跑这一条，全过才算 S1 完成：

1. 浏览器打开面板 → 点「新建协作」→ 填一单：让它读某个目录、把文件名和字节数写进 `report.md`、末尾写总数
2. 提交 → 界面出现会话，任务卡在「执行中」，顶栏出现**桌面占用横幅**
3. WorkBuddy 窗口自己动起来（不要你去点它）
4. 60 秒内任务卡迁到「已完成」，验收明细显示通过
5. 点卡片 → 抽屉里能读到 `report.md` 全文
6. 全程**不敲终端、不刷新页面**
7. 跑完 `npm test` 全绿；`npm run build:single` + `npm run smoke:single` 通过

反例也要验一条：

8. 派单进行中，手动切走 WorkBuddy 的会话 → 验收必须报「会话被切走」这类明确失败，**不能静默通过**。

---

## 5. 禁区（动之前必读）

1. **不接云端。** Supabase / 云页 / 账号体系全部不在 S1 范围内，方案还没拍板。
2. **不重写编排核心。** `CollabController`、`router`、`verifier`、`approvals` 四块只准加钩子，不准改逻辑。
3. **不引入运行时依赖**，不加构建期框架，不引 CDN/字体。前端保持 vanilla 单文件。
4. **不动 `sessions/`**：不删、不批量清理。已有的空会话骨架（`20261204071905-p0b-routing` 之类）留着。
5. **不把 mock 结果当成能力证据。** 任何验证报告里，mock 命中数必须单列一行。
6. **不碰凭据**：`.credentials/` 永不暴露，最多显示 8 位指纹。
7. **派单期间不操作 GUI 成员界面**——那会把 driver 读串。

---

## 6. 三个不确定就问、别自己拍

1. **产物路径的默认位置**：表单里让用户填绝对路径，还是只填文件名、由系统落在 `sessions/<id>/artifacts/`？（我倾向前者，与现有 `normalizeTask` 一致；但如果你发现前端填绝对路径体验很差，回来提。）
2. **SSE 与 controller 同线程**：如果压测发现长连接拖慢派单，立刻停下来报告，别自己改成 worker 线程。
3. **`build:single` 之后前端资源内联**：如果改完发现单文件包跑不起来而仓库能跑，那是内联步骤的问题，别改前端迁就它。

---

## 7. 一句话

**S1 的验收只有一条：不敲终端，从网页派一单真活给 WorkBuddy，看到它自己跑完、产物能打开。**

做完了写 `docs/S1-REPORT.md`，按 `P0B-VERIFICATION.md` 的格式来：设计 / 判定 / 如实记录的发现 / 证据索引。发现那节要写失败过几次、怎么修的。

---

## 8. 执行结果（2026-12-04 18:50 豆包回填）

**S1 五项已落地并真机验收通过**，详见 `docs/S1-REPORT.md`。要点：

- 真机首单 `20261204103339-workbench`：浏览器派给 workbuddy-ui，25.2s 自跑完，report.md 376B 抽屉可读 —— §7 那条验收成立。
- 切会话反例 `20261204103856-workbench`：显式 failed「会话已被切换，无法读取任务结果」。
- 真机 409：`20261204104308` 运行中第二单被挡，toast 带成员与起始时间，不建会话目录。
- 测试 383 项、冒烟 18 项全绿；单文件重建 238.7 KB（sha256 2306bda719ba2642）。
- §6.1 口径：按文件名/相对子路径实现（协议硬约束产物须在会话目录内）；会话内绝对路径仍允许。已在首轮回复报备。
- §6.2 未压测，不声称无影响；§6.3 未改前端迁就 build（[hidden] 修复是真前端 bug）。
- **发现的核心既有 bug（禁区未改）**：`#load` 只增不减 → GUI 成员连派失标误路由 doubao；workaround 重启面板。待拍板项见报告 §5。
- 备份：`.bak-1204-1821`（S1 前）、`.bak-1204-1846`（本轮已验证快照）。
