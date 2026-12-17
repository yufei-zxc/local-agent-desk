# dsh-superagent 与我们工作台的对比（2026-12-07）

## 结论

**像，但不是同一个东西。** 两者重叠在“多会话编排 + 任务隔离 + 面板 + 状态追踪”这一层；dsh-superagent 是 DeepSeek Harness 的一个**事件驱动单仓库管家**，我们的 agent-collab 是**跨应用、人工派单/圆桌讨论的本地工作台**。

它能给我们提供一套更严谨的领域模型和授权模型，但不适合整体替换现有工作台。

## 它到底是什么

- 仓库：`deepseek-ai/dsh-superagent-prototype`，MIT，`package.json` 版本 `0.1.0` 且 `"private": true`，不是 npm 可直接安装的插件。
- 形态：DSH bundle（`dsh.bundle.patch` + web client），跑在独立的 `superagent` profile 里，面板在 `127.0.0.1`。
- 范围：一次部署只服务**一个 GitHub 仓库**；GitHub 是主 Source，飞书是可选 Source。
- 工作流：Source → Trigger → Thread → Eval → Ticket（带 Mandate）→ Assignment → Executor Session；结果通过 Channel 回到原 thread。
- 权限：Policy 版本 + allowed list + admission table + `off/observe/auto` 三种接纳模式；默认 `observe`，只记录“本来会接”，不直接执行。
- 执行：Router/Main Session 接单和分派；Worker/Executor Session 一 Ticket 一目录；状态集中在 SQLite，回复走 Outbox。
- 安全边界：Worker 以部署者的 OS 用户身份、`danger-full-access` 运行；官方建议用独立 OS 账号做隔离。
- 成熟度：README 明确是研究原型，不是 DeepSeek 官方产品；代码为发布做过改编，部分文章里的设计并未在原型实现。

## 像在哪

| 维度 | 我们的工作台 | dsh-superagent |
|---|---|---|
| 多会话 | 一个任务一个 session，多成员/多轮 | 一个 Ticket 一个 Executor Session |
| 任务隔离 | 每任务独立产物目录 + 机器验收 | 每 Ticket 独立目录 + worktree |
| 面板 | 本地 Web 面板，派单/看板/审批 | DSH 侧边栏面板，待人工项优先 |
| 路由 | 能力/可用性/成本三因子 | Router 接单，按 Policy 和 Mandate 分派 |
| 状态追踪 | `sessions/*.json` + artifacts | SQLite + Outbox + 结构化 report |
| 权限 | 能力门槛 + `irreversible` 人工批准 | Policy + Mandate + allowed list |

## 不像在哪

| 维度 | 我们的工作台 | dsh-superagent |
|---|---|---|
| 入口 | 人派单、圆桌讨论、面板建房 | GitHub Issue/评论/PR/CI、飞书消息、Policy 规则 |
| 驱动对象 | 豆包/WorkBuddy/千问/DSH 的 GUI 或 CLI | DSH 原生 Session，不驱动外部 GUI |
| 范围 | 跨应用、多成员、多任务 | 单 GitHub 仓库 |
| 宿主 | 独立 Node 进程，可脱离 DSH 单跑 | 必须挂在 DSH profile 里 |
| 主动性 | 以人工触发为主 | 事件驱动，可按规则主动接活 |
| 权限粒度 | 任务级 `permissionNeeded` | Policy 版本 + Mandate 范围/强度 + 重校验 |
| 状态 | 文件系统为真相源 | 单一 SQLite 为真相源 |

## 最值得借的 5 个设计

1. **Domain model 的命名**：Source / Trigger / Thread / Ticket / Mandate / Assignment / Subscription。我们现在的“任务”把“谁授权、授权到哪、后续消息归谁”混在一起；拆开后审计和续跑会清楚很多。
2. **Mandate + Policy version**：每条工作记录“依据哪版规则、谁授权、范围多大、强度是 explicit 还是 inferred”；恢复前重新校验。我们的 `permissionNeeded` 只区分是否不可逆，粒度过粗。
3. **observe 模式**：主动任务先只记录“本来会做什么”，人工看过记录后再切 `auto`。这比一上来自动执行安全得多。
4. **Subscription / 事件直通**：已经接单的 Thread 后续消息直接给原 Executor，不再每次都过 Router。我们的圆桌/任务也可以借鉴“后续评论回到原任务”，减少重新路由。
5. **结构化 report + 待人工队列**：状态用 progress / waiting / ready / blocked / failed / dropped 这类枚举，不靠自然语言“我做好了”。我们的验收器已经是机器判定，但状态语义还可以更细。

## 不建议照搬

- **不要把工作台改写成 DSH bundle**：我们现在的价值是跨应用 GUI 驱动和独立进程；绑死 DSH 会丢掉这个边界。
- **不要引入 `danger-full-access` 作为默认**：它适合研究原型，不适合作为我们日常工作的默认权限。
- **不要做“单仓库管家”**：我们的场景是多成员、多任务、圆桌讨论；SuperAgent 的单仓库范围是刻意收窄的。
- **不要把文章里的未来方向当成已实现**：Watchdog、异步 ReAct、投机执行等，要以仓库文档和代码为准。

## 可执行的结合路径

按风险从低到高：

1. **Source 适配器（低风险）**：保留现有工作台，只加一个 GitHub/飞书 Source，把事件转成现有 `task` 调 `/api/dispatch`。不需要改核心编排。
2. **Ticket/Mandate 层（中风险）**：在现有 task 协议上包一层 Ticket，记录授权来源、Policy 版本、范围和后续订阅；先只做审计，不改变执行路径。
3. **Router/Worker 拆分（高风险）**：把当前“控制器 + 成员池”显式拆成 Router 和 Worker，加入订阅直通；这会动核心调度，必须单独设计、单独测试。
4. **整体替换（不建议）**：把 agent-collab 迁成 DSH bundle。收益主要是宿主生态，代价是丢掉独立进程和跨 GUI 驱动。

## 当前三项状态（避免“都做完”的误解）

- 会话复用：已用新 WorkBuddy 账号做了一次绑定会话的真实验证，任务验收通过；房间每轮仍未绑定会话。
- DSH 席位：已启用并完成一次真机派单验收；`完全权限` 是手工前置。
- 自由讨论：未实现，仍是轮次制。
- Qwen 会话复用：按用户要求没有动；现有 `/api/conversations?driver=qwenwork-ui` 仍受 `accountSnapshot` 契约缺口影响。

## 来源

- 仓库：https://github.com/deepseek-ai/dsh-superagent-prototype
- 领域模型：https://raw.githubusercontent.com/deepseek-ai/dsh-superagent-prototype/main/docs/001-domain.md
- 授权模型：https://raw.githubusercontent.com/deepseek-ai/dsh-superagent-prototype/main/docs/002-authorization.md
- 理念：https://raw.githubusercontent.com/deepseek-ai/dsh-superagent-prototype/main/docs/000-philosophy.md
- 部署与权限：https://raw.githubusercontent.com/deepseek-ai/dsh-superagent-prototype/main/docs/006-deployment.md
- package.json：https://raw.githubusercontent.com/deepseek-ai/dsh-superagent-prototype/main/package.json
