# V3.0 前置调查｜跨平台 AI 总指挥需求与技术适配性评估报告

- 调查日期：2026-12-18（北京时间）／2026-12-17（用户本地 America/Los_Angeles PST）
- 仓库：`C:\Users\Lenovo\.dsh\agent-collab`
- 分支与基线：`v2.3-dynamic`，HEAD `62665fb`（调查时只读核对，工作区文档状态未改动）
- 性质：**只读调查**；未修改现有代码/配置/测试，未安装任何框架或依赖，未重启生产服务，未对生产任务执行写操作，未提前实施 V3.0。
- 证据等级：**E1** 官方文档、正式 API、源码或配置原文｜**E2** 本地自动化测试｜**E3** 隔离环境实测或真实运行记录｜**E4** 推测、经验判断或尚未验证假设
- 前置可复用的本轮/上一轮只读证据：`docs/V2.4-R2/阶段0-基线确认与通信能力实验-报告.md`、`docs/V2.4-R2/证据目录 evidence_stage0/`、`docs/Agent 工作台下一阶段升级｜实施前技术摸底与架构适配报告.md`、`docs/V2.3/final-acceptance-report.md`、`docs/V2.3/real-loop-evidence-20261217-03.json`。

> 口径说明：本报告不把设计文档中的计划当作已实现功能；现有工作台结论以当前代码、测试日志和真实运行证据为准。候选框架本轮**未安装、未运行 PoC**，其能力以 2026-12-18 检索到的官方文档、包注册页和版本说明为准；凡涉及“在本项目 Windows 环境实际表现、资源占用、与本工作台集成代价”的判断，一律标 E4。

---

## 0. 执行摘要

### 0.1 总体判断

1. **当前工作台不是“多 Agent 独立执行平台”，而是“单用户 Windows 桌面上的多界面自动化 + 任务/动态协作引擎”**（E1 配置与源码，E3 真机记录）。它真正有价值的资产集中在：动态求助→匹配→邀请→临时编队→子任务→验证/返工闭环、平台驱动、GuiLock、任务持久化与审计、面板/MCP 入口；而不是通用工作流基础设施。
2. **V3.0 的核心难点不在“选一个 Agent 框架”，而在跨平台连接层**。LangGraph、CrewAI、AutoGen、OpenAI Agents SDK 都是面向“LLM Agent / 工具 / API”的编排框架，**没有任何一个能原生管理豆包、WorkBuddy、QwenWork 这类已存在的桌面/网页 AI 产品及其登录会话**（E1 官方文档范围；E4 对集成结果判断）。
3. **当前最需要补的底座是：统一成员描述与适配器协议、真实身份与权限校验、重启恢复（尤其 queued 任务）、统一结果契约、执行尝试级幂等与对账**。这些在框架里只能部分借用，跨平台部分必须自研。
4. **不应对现有 V2.3 做一次性重写**。建议先完成 V2.4 底座修复和隔离 PoC，再决定工作流内核是否引入成熟框架。
5. **当前倾向方向：C（混合架构：成熟底层按需复用 + 跨平台协作中枢自研）**；但按任务书要求，本轮不锁定最终框架，只给比较结果、证据与决策门槛。

### 0.2 框架初判（均以本轮检索证据为准）

| 候选 | 调查时状态（版本/许可） | 对本项目最有价值的部分 | 关键限制/风险 | 证据 |
| --- | --- | --- | --- | --- |
| **LangGraph** | Python 1.2.x/1.3.x 一线，TypeScript `@langchain/langgraph` 1.8.1（2026-12-14 npm）；核心库 MIT | Durable execution、checkpointer、`interrupt()`/`Command(resume)`、并行分支、Python/JS 双端 | 低层，需自己写节点/适配器；`Agent Server`/LangSmith 属可选商业/托管组件（第三方资料称生产自托管需许可，待官方核实）；不接管桌面/浏览器 | E1 官方文档/npm；E4 第三方许可说明 |
| **CrewAI** | 1.15.x（changelog 至 1.15.51，2026-12-08；PyPI 有 1.15.52.dev20261212）；MIT；Python 3.10–3.13 | 角色化 Crews + Flows、事件驱动 checkpointing、`@persist`/SQLiteFlowPersistence、`@human_feedback` 非阻塞外部反馈 | Python only；Windows 可能需 VS Build Tools；不接管外部 GUI/网页 AI；有商业 CrewAI AMP 套件（开源核心不强制依赖） | E1 官方文档/PyPI/raw pyproject；E1 第三方整理（许可/Windows） |
| **Microsoft AutoGen** | **已归档**（公开资料称 2026-11-20 归档；此前 2025-10 进维护模式）；后继 **Microsoft Agent Framework 1.0 GA**（2026-04，Python/.NET，MIT） | 存量参考：AutoGen Team/GroupChat/事件驱动思路 | Team 无内置 checkpointing；微软已把新特性放到 MAF；**不建议新项目采用 AutoGen**；MAF 因 2026-11-17 PyPI 投毒事件仓库暂不可用，需版本锁定与供应链复核 | E1 Microsoft Learn 迁移指南、微软博客；E1 决策框架词汇表 |
| **OpenAI Agents SDK** | Python `openai-agents` 0.27.0（2026-12-10 PyPI）；TypeScript `@openai/agents`（第三方记录 0.21.0，2026-10）；MIT、pre-1.0 | 轻量 Agent、Handoffs/Agents-as-tools、Guardrails、Sessions、内置 Tracing（默认开启可关闭）、`needsApproval` 人工审批暂停/恢复 | 无内置工作流图/持久化任务调度；Session 只是对话历史，不等于任务 checkpoint；Tracing 默认上报到 OpenAI 需隐私评估；外部 GUI/网页仍自行开发 | E1 PyPI/官方文档；E4 版本补充（第三方 wiki） |
| **当前自研** | V2.3 生产灰度 `enabled=true`；Node 22 零 npm 依赖；Windows 11 实测 | 平台驱动、GuiLock、动态求助/编队/子任务、结构化结果校验、MCP 11 工具、JSON/JSONL 审计、零依赖本地部署 | 无真实身份认证；TaskEngine 重启后 queued 不自恢复；单文件 JSON 全量重写；150 处空 catch；无统一 trace/span；GUI 全局串行 | E1 源码/配置；E2 测试日志；E3 真机与隔离实验 |

---

## 1. 调查方法、范围与限制

### 1.1 已做
- 通读并交叉核对本地源码、配置、测试与运行证据：`src/formation/*`、`src/panel/{server,workbench}.mjs`、`src/drivers/*`、`src/mcp/mcp-server.mjs`、`config/collab.json`、`docs/V2.3/*`、`docs/V2.4-R2/*`、上一轮技术摸底报告（E1/E2/E3）。
- 检索 2026-12-18 当时的官方文档、PyPI/npm 注册页、Microsoft Learn、MCP/A2A 规范站点（E1）；第三方评测仅用于补充，不单独支撑关键结论（标 E4 或待复核）。
- 复用 V2.4-R2 阶段 0 的隔离实验结论（E3）与 V2.3 真机三 Agent 闭环证据（E3），没有在本轮重新驱动真实桌面 AI 执行新任务。

### 1.2 未做 / 限制
- 未安装 LangGraph、CrewAI、AutoGen、MAF、OpenAI Agents SDK、Mastra、Temporal 中任何一个；所有框架的“本机资源占用、Windows 实测、与工作台集成成本”均为 E4，需后续隔离 PoC 验证。
- 未验证豆包真机 MCP 连接器自身的超时阈值；V2.4-R2 仅验证本机隔离 MCP stdio ↔ HTTP 面板链路（E3）。
- 未做真实 GUI 多成员并发、切换账号/登录失效/验证码、UI 改版等实验。
- AutoGen 最后版本号、MAF 仓库恢复时间、LangGraph JS 检查点后端完整列表、Mastra Durable Agents beta 细节、Temporal Windows Worker 兼容性未逐一核实（列入“尚未验证问题”）。
- 外部搜索结果的版本号具有时效性，实施前必须重新锁定版本并检查许可证/安全公告。

---

## 2. 第一组问题：我们到底需要什么？

### 2.1 Q1：我们需要管理的 AI 成员究竟是什么？

当前项目的成员来源与执行方式（E1 源码/配置 + E3 进程采样）：

| 成员类型 | 项目中的实例/位置 | 执行方式 | 平台特有属性（必须允许不同） |
| --- | --- | --- | --- |
| 桌面/网页版 AI 产品（Electron/浏览器界面） | `doubao`（CDP 9222 启用）、`workbuddy-ui`（CDP 9223 启用）、`qwenwork-ui`（CDP 9225 配置启用；采样时应用离线）、`dsh`（CDP 9224，禁用） | 驱动经 CDP 连接应用，向当前聊天窗口输入 prompt，轮询页面/读取结果，校验产物 | CDP 地址、选择器文件与校准状态（`*-selectors.json`）、会话/聊天 URL 绑定、窗口焦点、登录态、UI 文案/结构、完成检测规则、是否共享 renderer |
| 官方 API | 当前无已配置成员 | 可通过新增 API 驱动调用模型/Agent 服务 | API base URL、模型/版本、鉴权方式与密钥引用、流式协议、速率/配额、供应商特性 |
| 桌面客户端 | 同上（豆包/WorkBuddy/QwenWork 均是桌面 Electron 客户端） | CDP 控制；与用户共享同一 Windows 用户桌面 | 与“网页版 AI 产品”共享大部分属性；额外有本地应用版本、启动参数、多开限制、自动更新导致的页面变化 |
| 本地 Agent / CLI | `workbuddy`（`WorkBuddyCliDriver`，`workbuddy-cli`，配置禁用、缺凭据）；潜在未来 CLI/脚本 Agent | 子进程 spawn，stdout JSON/退出码；继承用户权限与环境 | 命令模板、参数、cwd、环境变量、凭据来源、输出解析规则、允许目录、进程树/超时/清理 |
| MCP 工具/服务 | 当前 `src/mcp/mcp-server.mjs` 是工作台对外暴露的 11 个工具（stdio → HTTP 7788），不是独立执行成员；未来可接外部 MCP Server 作为工具/执行端点 | JSON-RPC over stdio/Streamable HTTP；工具调用 | transport、服务身份与鉴权、工具 schema、MCP 协议版本、能力发现、超时/取消 |
| 其他执行端点 | `mock-planner`/`mock-writer`（内部测试/演练）；未来远程 HTTP Worker、容器/沙箱 Agent | 进程内 mock、HTTP、容器/子进程 | 沙箱/容器镜像、网络隔离、资源限额、生命周期、结果回收方式 |

**能否统一数据模型？**
- **可以统一到“成员信封 + 适配器扩展”两层模型**（E4 设计判断；现有配置已验证核心字段可共存）：
  - **必须统一的公共属性**：`memberId`、`displayName`、`endpointType`（gui-desktop / browser / cli / api / mcp / sandbox / mock）、`adapterKind`、`enabled`、`health/online`、`capabilities`（能力标签+等级）、`cost`、`concurrencyLimit`、`resourceRequirements`（如 desktop / browser-profile / cpu / network）、`timeout/retryPolicy`、`inputContract`、`outputContract`、`audit/identity`、`credentialRef`（只存引用/指纹，不存明文）。
  - **必须允许平台特有的属性**：GUI 的选择器/校准版本/会话锁/完成检测规则/登录态检查；CLI 的命令/cwd/env/输出解析；API 的 baseUrl/model/stream/rateLimit；MCP 的 transport/serverInfo/protocolVersion/tool schema；沙箱的镜像/挂载/网络策略。
- 现有实现只覆盖了公共模型的一部分：`config/collab.json` drivers 有 `id/kind/enabled/cost/capabilities/endpoint/selectorsPath`（E1 `config/collab.json:58-153`），`AgentProfileStore` 读取配置并补健康/能力字段（E1 `src/formation/agent-registry.mjs:55-191`）；缺少统一的 `endpointType`、凭据引用、并发/资源声明、输入输出契约、校准/版本字段的显式 schema（E1 对比）。

### 2.2 Q2：主 Agent 应该具备哪些指挥能力？职责如何切分？

| 能力 | 主 Agent（认知/决策） | 工作台程序（确定性/基础设施） | 当前状态与差距 |
| --- | --- | --- | --- |
| 理解用户目标 | **主责**：解析目标、约束、验收标准 | 提供任务上下文/历史/权限边界 | 当前由外部 AI（豆包等）+用户完成；工作台只存任务文本（E1） |
| 拆解子任务 | **主责**：生成子任务、依赖、期望产出 | 校验子任务结构、深度/数量/预算限制；持久化 | 动态子任务由父任务/主 Agent 调 MCP 发起；TaskEngine 无 dependsOn/priority（E1） |
| 根据能力选执行者 | 决策/确认 | **主责**：注册表、硬过滤（离线/禁用/权限/能力）、软评分、候选理由 | 已有 `collaborator-matcher.mjs`（V2.3 报告 E1/E2）；需真实身份校验 |
| 向多个成员派发 | 决定派谁、先后关系 | **主责**：队列、锁、幂等、权限检查、实际驱动调用 | TaskEngine + GuiLock + drivers 已有；GUI 强串行（E1/E3） |
| 接收执行进度 | 可按需查询/理解 | **主责**：状态机、事件日志、SSE、tick 轮询、超时/健康检测 | 有 SSE/轮询/`sync-subtask`/`dynamic-collab.tick()`；无统一 trace（E1/E3） |
| 获取执行结果 | 读取并理解 | **主责**：结果文件、分页读取、结构化校验、产物存在性校验 | `getResult`/`get_result`/动态结果校验已实现；`ask` 与 `get_result` 返回契约差 `ok` 字段（E3） |
| 判断结果是否合格 | **主责**：语义质量、是否满足目标；可要求复核 | **辅助**：格式/JSON schema、产物存在、禁止执行者自审、机器验收白名单 | 结构化/产物校验已有；`verifyResult` 只靠 `by !== assigneeId`，`by` 自报，可绕过（E1；E4 绕过利用未演示） |
| 要求成员返工 | **主责**：决定退回、给修改意见 | **主责**：创建返工子任务、继承权限/时限/预算、次数上限、幂等 | `dynamic-subtask.rework` 已实现，真机闭环包含退回返工（E3） |
| 重新分配失败任务 | **主责**：判断失败原因与重派策略 | **主责**：重试状态迁移、幂等键、候选切换/邀请下一候选 | 邀请有下一候选；TaskEngine retry 已有；自动跨成员重派未系统化（E1） |
| 整合多个成员成果 | **主责**：综合、冲突消解、最终表达 | **辅助**：收集产物路径/哈希/证据、生成汇总视图 | 目前多为父 Agent/用户自行整合，工作台无统一成果装配层（E1） |
| 向用户汇报最终结果 | **主责**：面向用户汇报 | **辅助**：通知渠道（企业微信）、审批、审计、页面展示 | 已有 wecom-cli 通知与面板页面（E1/E2/E3） |

结论：**主 Agent 负责“想、选、判断、解释”；工作台负责“记、排队、锁、校验、审计、恢复”**。当前项目把大量“流程性编排”（求助→匹配→邀请→子任务→验证→返工）放在工作台 `dynamic-collab` 中，这是合理的；但缺少一个明确的主 Agent 编排入口，主 Agent 目前主要寄居在外部 AI 客户端里，通过 MCP 工具发起操作（E1）。

### 2.3 Q3：真正需要什么程度的自主性？

| 自主性级别 | 当前是否必要 | 理由/证据 |
| --- | --- | --- |
| 1. 用户明确指定成员 | **当前必要** | 已有 `targetMemberId`/指定职位槽（E1 `server.mjs:112`）；最可控 |
| 2. 主 Agent 主动决定求助 | **当前必要** | V2.3 核心场景，`request_help` 已真机跑通（E3 真机记录） |
| 3. 工作台自动匹配成员 | **当前必要（但必须策略可控）** | 已有硬过滤+软评分+邀请；自动接受受 `invitationPolicy` 风险策略控制（E1）；不应无提示直接派高风险任务 |
| 4. 多个成员同时执行独立任务 | **条件必要** | 真实 GUI 成员共用同一 Windows 桌面，`GuiLock` 全局串行、`TaskEngine.concurrency=1`（E1/E3），不能并行；**无桌面冲突的 CLI/API/远程成员**可逐步放开并发，需先有资源租约与隔离验证 |
| 5. 成员之间继续互相求助 | **有限必要** | 已有受限二级求助（parentTaskId 层级/次数/环路限制，E1）；建议保留“有上限的求助”，不开放无限递归/无限链式求助 |
| 6. 系统自动发现故障并恢复 | **基础能力当前必要；自动重派属未来** | 已有 Watchdog 30s 探活重启面板、健康轮询暂停离线成员；但 TaskEngine 重启 queued 不自恢复是已确认缺陷（E3）；自动重试/换人需先补身份、幂等外部对账与人工审批 |
| 7. 无人干预的长期运行 | **未来扩展，不建议当前作为目标** | 桌面焦点竞争、登录失效/验证码、平台 UI 变化、缺少 OS 级隔离；当前更适合“短时任务 + 人类在环 + 可暂停/取消” |

### 2.4 Q4：我们对执行可靠性的要求

| 能力 | 必要性判断 | 当前实现/证据 | 缺口与不过度设计边界 |
| --- | --- | --- | --- |
| 任务暂停和恢复 | **当前必要（至少动态协作与人工审批）** | 动态 request/formation 有 pause/resume（E1）；TaskEngine 无运行中暂停，仅 waiting_approval（E1） | 先保证“协作级暂停/恢复”和审批暂停；不必马上做执行中任意指令级暂停 |
| 跨服务重启恢复 | **当前必要** | 进程重启：running→failed/ENGINE_RESTARTED；已完成/结果/产物/幂等键保留；**queued 不自恢复调度**（E3 隔离实验） | 修复 queued 恢复、超时定时器重建、重启审计对账；不需要集群共识/多节点 HA |
| 避免重复发送任务 | **当前必要** | `idempotencyKey` 强制、MCP 拒绝缺键（E1 `mcp-server.mjs:111-113`）；同键重试去重，重启后仍去重（E3） | 本地队列幂等不等于外部 GUI 侧幂等：超时后 prompt 可能已输入；需尝试记录与“已送达/未知”对账（E4 待设计） |
| 完整执行历史 | **当前必要** | tasks.json、results、formation-tasks.jsonl、dynamic/audit.jsonl、mcp-calls.jsonl（E1/E3） | 加统一 traceId/attemptId、归档保留策略、避免 150 处空 catch 吞审计失败；无需不可变区块链式审计 |
| 取消和超时 | **当前必要** | TaskEngine cancel/timeout、approval 超时、动态子任务 timeout/`tick()`（E1）；真机/实验验证超时行为部分（E3） | 超时 timer 主要是内存态，重启不重建（E1/E4）；取消对已发送 GUI prompt 只能是“尽力取消+忽略晚到结果” |
| 人工审批 | **当前必要（高风险/不可逆动作）** | `waiting_approval`、`approve`、确认码/版本绑定（飞书已禁用，企业微信通道启用）（E1/E2/E3） | 审批接口身份校验不足（HTTP approve 未见强确认码校验，E1 部分确认）；只需本地/单一用户强审批，不必上企业级 IAM |
| 任务级权限和成员身份校验 | **当前必要（基础级）** | 动态编队权限快照/派发时检查/禁止自审（E1）；但调用方 `by/requesterId` 自报，`/api/formation/engine/*` 无归属校验，MCP 无鉴权（E1） | 需要本地主体令牌/会话能力、端点归属校验、审批人绑定；暂不必做多租户 RBAC/mTLS/云 IAM |
| 数据库/消息队列/分布式事务 | **当前阶段过度设计** | 现网 20 任务、94.5 KB JSON 足够（E1/E3） | 先做统一 JsonStore（原子写/版本/归档/lock），任务数过千或跨进程写冲突明显时再考虑 SQLite；单机本地优先不需要 Kafka/RabbitMQ |

---

## 3. 第二组问题：成熟方案能替我们做多少？

### 3.1 LangGraph

**版本/许可/运行条件**：核心库 MIT；TypeScript `@langchain/langgraph` 1.8.1（npm，2026-12-14 检索，MIT）；Python `langgraph` 1.2.x/1.3.x 一线（2026-12 第三方记录 1.3.3；PyPI 的 SQLite checkpointer 3.2.0 要求 Python ≥3.11）；Python ≥3.10（第三方记录，待官方 1.3 版核实）。官方文档同时提供 Python 与 JavaScript API（E1 npm、官方 checkpointers/durable/functional/interrupt 文档；Python 精确最新版 E4 第三方记录）。**未在本机安装验证（E4）**。

| 问题 | 结论（含证据等级） |
| --- | --- |
| Q5 成员管理与编排 | **可管理框架内 Agent/子图，但不能直接管理外部真实网页/桌面 AI 会话**。官方能力是图节点、边、子图、并行 super-step 和状态共享（E1 checkpointers/durable 文档）；把豆包/WorkBuddy/Qwen 当作外部执行端点时，需要自己写节点/工具适配器，并自行处理它们的登录、窗口、锁、完成判定（E4 集成判断）。允许自定义节点/执行端点（E1：节点是任意函数/task）。外部主 Agent 可通过调用图/HTTP 调用它，但框架本身不提供对任意现有 AI 网页的会话发现/管理（E1 范围推断）。 |
| Q6 任务与工作流 | **提供图工作流、条件分支/循环、并行、checkpoint、durable execution、HITL、恢复、time travel**（E1：`StateGraph`/`@entrypoint`、`BaseCheckpointSaver`、`interrupt()`、`Command({resume})`、durability 三模式 `exit/async/sync`）。任务依赖可显式建图；取消/超时需要自己处理（可通过取消任务/超时包装）；可靠状态持久化由 checkpointer 提供（InMemory、SQLite separate package、Postgres、MongoDB、CosmosDB）。 |
| Q7 通信与结果回传 | 图内节点通过共享 state 通信；有 `stream`/`invoke`/`ainvoke`、事件流；外部系统回调需自己写节点或集成；能把结果交还外部调用者（图输出/stream），但没有面向“外部网页 AI”的结果接收入口（E1 官方文档 + E4 集成判断）。 |
| Q8 持久化与运行管理 | 跨进程恢复：**原生支持**（同一 `thread_id` 恢复，完成节点可复用 pending writes；`interrupt` 暂停后可恢复；支持 checkpoint 历史/time travel）（E1）。保存图状态/线程执行历史；事件追踪依赖图事件流/检查点历史，完整 trace/Studio/LangSmith 属可选生态。Windows：纯 Python/JS 库理论上跨平台，**未在本机验证（E4）**。默认不强制外部 DB/消息队列；SQLite 本地即可，Postgres/Mongo 用于生产扩展；Agent Server/LangSmith 为可选组件（E1 文档提到 Agent Server 自动处理 checkpointing 和 LangSmith 追踪；关于生产自托管许可，第三方 Geekflare 称 Agent Server 为 Elastic License 2.0 且自托管需 LangSmith license，**E4 待官方复核**）。 |
| Q9 引入成本 | 开源核心 MIT；需要引入 Python 或 Node 依赖，打破当前零 npm 依赖；模型 API 费用取决于所选模型；不强制特定厂商模型；但完整可观测/部署可能引导到 LangSmith/Agent Server 商业服务（E1 生态说明 + E4 许可提示）。学习成本中等偏高（图/状态/检查点/HITL 概念）；对现有代码侵入取决于是否用它替换 TaskEngine 与动态编排（E4）。 |

### 3.2 CrewAI

**版本/许可/运行条件**：开源核心 MIT（LangChain 对比、AgentIndex 整理；仓库 README 自述开源）。2026-12 检索 changelog 截至 v1.15.51（2026-12-08），PyPI 存在 `1.15.52.dev20261212`（E1 官方 changelog/PyPI）。仅 Python（`requires-python >=3.10,<3.14`，raw pyproject；官方安装文档同口径）；Windows 通过 uv 安装，官方文档提示如遇 `chroma-hnswlib` 编译错误需安装 Visual Studio Build Tools（E1 安装文档）。**未在本机安装验证（E4）**。

| 问题 | 结论（含证据等级） |
| --- | --- |
| Q5 成员管理与编排 | **可管理 Crew 内角色化 Agent，不原生管理外部网页/桌面 AI 产品**。Crews 支持 sequential/hierarchical 等团队流程（E1 官方/PyPI 描述）；外部成员需写成自定义工具/适配器；通过 MCP/A2A 集成可与外部系统协作，但桌面 GUI 控制/会话锁仍是自研（E1 安装/checkpointing 文档，E4 集成判断）。 |
| Q6 任务与工作流 | **Crews + Flows 提供任务依赖/路由（@start/@listen/router/and）、并发/异步 flow 方法、checkpointing、`@persist` 状态持久化、`@human_feedback` 人工反馈**（E1 checkpointing/flows/human-feedback 文档）。任务级重试/超时/取消需要结合 Crew 配置/自定义逻辑，未在本次全部逐项确认（E4）。可靠状态持久化：事件驱动 checkpoint（task_completed/method_execution_finished/conversation_turn_completed；SIGTERM 落盘；恢复跳过已完成任务、支持 fork）与 Flow 的 SQLiteFlowPersistence（E1）。 |
| Q7 通信与结果回传 | Crew 内任务输出在任务间传递、Flow state 共享；`@human_feedback` 异步 provider 可对接外部系统（Slack/邮件/webhook/API）（E1）。外部网页 Agent 的结果接收没有原生成套入口，需自建工具/回调（E4 集成判断）。 |
| Q8 持久化与运行管理 | 支持跨进程/失败恢复（restore/fork，E1）；保存 Crew/Flow/Agent 状态、任务进度、内部输出、事件历史（E1）；执行事件可追踪，托管可观测/治理在商业 CrewAI AMP（E1 对比/官方安装文档；E4 具体 trace 能力）。Windows：有官方 Windows 安装说明但可能需 VS Build Tools（E1）；需要 Python 运行时与依赖；不强制数据库（SQLite 默认），不强制厂商服务（可用 Ollama/local/OpenAI 等，E1 安装文档）。 |
| Q9 引入成本 | MIT 开源核心；Python 3.10–3.13；Windows 兼容有额外原生编译风险；多 Agent 角色调用 LLM 会增加 token/费用（E4 第三方说明）；可本地自托管，无需强制云；对当前 Node 零依赖项目意味着**新增 Python 进程/环境与跨进程桥接**；学习成本中等（Crews vs Flows 概念）；对现有代码侵入高（若作为主框架需重写编排/存储路径）（E4）。 |

### 3.3 Microsoft AutoGen（及后继 Microsoft Agent Framework）

**状态核验**：
- Microsoft Learn 迁移指南明确：Microsoft Agent Framework（MAF）是 AutoGen 的演进/继任，由 AutoGen 与 Semantic Kernel 核心团队开发；**“AutoGen's Team abstraction does not provide built-in checkpointing capabilities.”**；AutoGen 有 embedded 与 experimental distributed runtime，MAF 现在是 single-process composition，distributed execution planned（E1 [迁移指南](https://learn.microsoft.com/en-us/agent-framework/migration-guide/from-autogen/)）。
- 微软 AI Decision Framework 词汇表记录：**AutoGen 于 2026-11-20 归档**；MAF v1.0 于 2026-04 GA（.NET/Python；Go Public Preview；Durable Task Extension 2026-11-09 GA），MIT（E1 [Microsoft 文档](http://microsoft.github.io/Microsoft-AI-Decision-Framework/docs/glossary)）。
- 微软官方博客确认：2026-11-17 PyPI 上 `agent-framework` 1.26.1/1.26.2 被未授权上传并含窃取凭据代码，已移除；仓库暂时不可用，恢复时间未定；1.26.0 及之前未受影响（E1 [微软博客](https://devblogs.microsoft.com/agent-framework/microsoft-agent-framework-repository-update/)）。因此本轮**不对 MAF 做任何安装建议**，仅作为 AutoGen 后继候选记录。

| 问题 | AutoGen 结论（含 MAF 补充，均含证据等级） |
| --- | --- |
| Q5 成员管理与编排 | AutoGen 支持框架内多 Agent（Team/GroupChat 等，E1 迁移指南）；**不原生管理外部网页/桌面 AI 会话**。MAF 提供 graph-based Workflow + agents/functions 连接，支持 MCP 工具（E1 Microsoft Learn 概览）；仍不解决真实豆包/WorkBuddy/Qwen 网页会话控制，需自研适配器（E4）。 |
| Q6 任务与工作流 | AutoGen Team 编排偏对话/事件驱动；**无内置 checkpointing**（E1 迁移指南）。MAF 有 typed graph Workflow、executor state/cross-executor state/message queues/workflow position 的 checkpoint（FileCheckpointStorage、WorkflowBuilder `checkpoint_storage`），支持从 checkpoint 恢复（E1 Learn checkpoints）。取消/超时/重试细节未全部核验（E4）。 |
| Q7 通信与结果回传 | AutoGen Agent 消息/Team 对话可传递消息（E1 迁移指南描述）；外部系统回调需自建。MAF 支持 workflow events（lifecycle/approval/output/error 等）、A2A 协议集成、DevUI 本地检查（E1 微软开发者资源页）。外部网页/桌面结果回传仍需自研适配。 |
| Q8 持久化与运行管理 | AutoGen **无内置 Team checkpointing**，恢复需自建（E1）；MAF 提供 checkpoint/恢复/会话状态/中间件/遥测（E1）；MAF 当前以单进程组合为主，分布式执行尚在计划（E1 迁移指南）。Windows：Python/.NET 理论可运行，未实测（E4）。AutoGen 已归档，维护/安全修复预期低（E1 归档记录）。 |
| Q9 引入成本 | AutoGen 开源（现归档；许可证以仓库 LICENSE 为准，资料多称 MIT，E4 待核）；MAF MIT（E1 多源）。AutoGen 属“不应新采用”的过期技术栈；MAF 需 Python 或 .NET、1.0 GA 新生态，且当前仓库不可用/供应链事件未闭环，**引入风险高**；学习/维护成本中高（E4）。 |

### 3.4 OpenAI Agents SDK

**版本/许可/运行条件**：Python `openai-agents` 最新 PyPI 页面显示 **0.27.0**（2026-12-10 发布）；MIT（PyPI 0.6.9 分类 OSI Approved MIT，官方资料一致）；`requires-python >=3.9`（0.8.4/PyPI 描述；0.27.0 页面摘要未列 requires-python，实施前需确认）。TypeScript 包 `@openai/agents` 存在（官方 JS 文档；第三方记录 0.21.0，2026-10，E4）。支持 OpenAI Responses/Chat Completions 及 100+ 其他 LLM（provider-agnostic，PyPI 描述）；可选 extras：`voice`、`redis`、`litellm`、`sqlalchemy`、`dapr` 等（PyPI 0.6.9/0.8.4/0.27 页面）。**未在本机安装验证（E4）**。

| 问题 | 结论（含证据等级） |
| --- | --- |
| Q5 成员管理与编排 | 提供 Agent、Handoffs（作为工具转移控制权）、Agents-as-tools（manager 模式）、Guardrails；轻量 SDK，不是外部成员注册中心（E1 官方 handoffs/agents 文档）。不能管理真实网页/桌面 AI 会话，需自研工具/适配器（E4）。 |
| Q6 任务与工作流 | 提供多 Agent 委派/分工；**不提供内置 DAG/工作流调度器、任务依赖图、持久化任务队列**（E1 文档范围 + E4 判断）。人工审批：工具设置 `needsApproval=True`，run 返回 `result.interruptions`，调用 `state.approve()` 后 `run(agent,state)` 恢复（E1 官方指南/PyPI）。取消/超时/重试主要由应用层实现（E4）。 |
| Q7 通信与结果回传 | Handoffs/Agents-as-tools 完成 Agent 间委派与结果返回；`finalOutput` 返回给调用方；Sessions 自动保存对话历史（SQLiteSession、Redis 等）（E1 官方 running_agents/PyPI）。外部系统回调/网页 Agent 结果接收需自研工具；没有内置“跨平台外部任务”协议（E4）。 |
| Q8 持久化与运行管理 | Sessions 持久化对话/会话状态，支持 `to_input_list`、`session`、`conversation_id`（OpenAI Conversations API）、`previous_response_id`（OpenAI Responses API）四种状态延续策略（E1 running_agents 文档）；但**不是工作流 checkpoint/任务恢复引擎**，任务级恢复需自建。Tracing 默认开启，记录 LLM 调用、工具调用、Handoff、Guardrails 等 traces/spans；可用 `OPENAI_AGENTS_DISABLE_TRACING=1`/`set_tracing_disabled(True)` 关闭（E1 官方 tracing 文档）。本地运行需 Python 或 Node；SQLite 本地或可选 Redis/SQLAlchemy/Dapr；Windows：PyPI 标注 OS Independent（E1 0.6.9 分类），本机未实测（E4）。 |
| Q9 引入成本 | MIT；Python/TypeScript；引入依赖较轻；若用 OpenAI 托管 tracing/Conversations/Responses API 会有数据出境/隐私与费用考量（Tracing 默认开启，需显式关闭；E1），模型费用另计；可接 100+ LLM 但部分特性可能只在 OpenAI 模型/服务上最佳（E4）；学习成本低-中；对现有项目侵入中等（可作为外部主 Agent/LLM 调用层，但不适合单独承担完整持久化任务编排）。 |

### 3.5 其他候选方案（纳入理由）

1. **Microsoft Agent Framework（MAF）**：纳入理由——AutoGen 官方继任、1.0 GA、MIT、typed graph workflow + checkpointing + HITL + MCP/A2A 集成（E1 Learn/微软资源）。但当前仓库因 PyPI 投毒事件暂不可用，且以 Python/.NET 为主、单进程组合；仅列为**观察/后续 PoC 候选**，不建议此刻引入（E1 微软博客）。
2. **Mastra**：纳入理由——TypeScript 原生、与当前 Node 栈同语言，提供 agents/workflows/memory/MCP/observability、`.then/.parallel/.branch`、suspend/resume 和持久化存储；1.0 stable 于 2026-01 发布（E1 Mastra 博客/官方文章）。许可为双许可：核心 Apache-2.0，`ee/` 目录为 Mastra Enterprise License（E1 npm 页面）。但本项目是零 npm 依赖且未验证 Windows/资源；适合作为“若留在 Node 生态”的候选 PoC（E4）。
3. **Temporal**：纳入理由——成熟 durable execution 基础设施，MIT 核心、SDK 覆盖 TypeScript/Python/Go/Java/.NET 等，持久化事件历史/重试/定时器/signals/queries/子工作流；适合把可靠工作流做到工业级（E1 Temporal 官方信息）。但它是通用工作流引擎，不是 Agent 框架，无多 Agent 角色/LLM 抽象；自托管需数据库与服务进程，当前单机规模属过度设计；仅作为未来多进程/长期运行/跨重启强一致场景的可选后端（E1/E4）。

---

## 4. 第三组补充 Q12：现有代码资产盘点（以真实代码为准）

> 说明：以下行号以当前 HEAD `62665fb` 工作区文件为准；测试证据来自 `docs/V2.3/final-acceptance-report.md`、`docs/V2.4-R2/阶段0-...报告.md`、`docs/V2.3/full-test-log.txt`（54 套件、53 条摘要合计 2599 断言、失败 0，E2）与真机记录（E3）。未重新跑全量 `npm test`。

| # | 模块 | 实现位置（E1） | 实际运行方式 | 测试与真实运行证据 | 明显缺陷/边界 | 是否值得保留 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | **TaskEngine** | `src/formation/task-engine.mjs`：`TaskEngine` L138；constructor L139；`#load` L165；`#recover` L174；`#persist` L191；`ask` L240；`#schedule` L386；`#start` L400；`#storeResult` L454；`cancel` L501；`retry` L532；`approve` L570；`getResult` L666；`waitFor` L701；状态表 L21-43；重启恢复逻辑 L174-186 | 面板进程内单例；FIFO 队列，默认 concurrency=1；每个任务写 `sessions/.formation/tasks.json`（version 1）、结果文件 `results/<taskId>.txt`、审计 `formation-tasks.jsonl`；驱动 `driver.assign` 执行 | E2：`formation-engine`/`v23-dynamic`/`v23-panel`/`mcp-stdio` 等；E3：V2.4-R2 实验 1/2/3（30/60/120s waitMs、连续查询、重启对账）；真机闭环通过动态子任务复用 TaskEngine（E3） | 重启后 queued 不自动调度（E3 已确认）；`ask(waitMs)` 内嵌 result 缺外层 `ok`，与 `get_result` 不一致（E3）；无 priority/dependsOn；运行中 timer 重启即丢（E1/E4）；单文件全量重写；无主体归属校验 | **保留并优先修**（核心任务执行/幂等/审计资产；后续可通过接口适配新内核，不宜直接丢弃） |
| 2 | **GuiLock** | `src/panel/workbench.mjs:81` `GuiLock`；锁文件 `sessions/.gui-lock.json` + 互斥目录（E1 文档/代码） | 面板进程间互斥；派单前获取全局 GUI 锁，释放后下一任务；含陈旧锁回收/重试 | E2：V2.3 报告记录临时脚本 4 进程×20 轮 acquire 无冲突、无残留；E3：`/api/health` lock.busy=false；多真实成员共同受锁 | 只有 1 个桌面，全局锁是硬瓶颈；不能区分桌面/浏览器 profile；对长任务没有租约续期/超时语义（E4 部分） | **保留并演进为资源租约**（区分 desktop / browser-profile / 无头成员） |
| 3 | **Agent 成员注册** | `src/formation/agent-registry.mjs`：`AgentProfileStore` L55、`list()` L79、健康/在线拼接 L139-191；配置 `config/collab.json:58-153` drivers 7 个 | 读取 collab.json + `controller.probeDrivers()/driver.health()` + enabled；提供成员列表/能力/健康；面板 API 与 MCP `list_agents` 使用 | E2：`formation-registry`、`config-schema` 等；E3：真机 preflight 3 成员 connected；当前 Qwen 当前离线（E3 采样） | 无独立成员凭据引用/endpointType/并发限制字段；能力靠手填；健康依赖进程/端口/CDP，非端到端可用性；无角色/身份认证 | **保留并标准化 schema** |
| 4 | **能力标签** | `config/collab.json` 各 driver `capabilities`（例：doubao L89-93: file-write .9/local-exec .9/gui-control .85；workbuddy-ui L116-122；qwenwork-ui L131-136）；`collaborator-matcher.mjs`（V2.3 报告）；`role-manager.mjs`/`config/roles.json` | 能力匹配硬条件+软条件打分；V2.2 有显式/等价同义能力标注（V2.3 报告 L13） | E2：`v23-dynamic`、`formation-registry`、`formation-teams` 等；真机候选匹配+邀请链路（E3） | 等级为人工配置、无真实表现度量/自动发现；不同 kind 能力字段缺少统一 schema；无调用后成功率/时延反馈 | **保留并补“实测能力/健康”** |
| 5 | **动态求助** | `src/formation/help-request.mjs`：`HELP_STATUS` L14-43、`HelpRequestManager` L108、`create` L146、指纹去重 L178-185、限额 L185、状态机转换；`collaborator-matcher.mjs`；`invitation-manager.mjs`；`dynamic-formation.mjs`；`dynamic-collab.mjs` `DynamicCollaboration` L30；HTTP `server.mjs:1923-1996`；MCP `request_help` L162、`respond_invitation` L193 等 | 豆包/其他 Agent 通过 MCP 或 HTTP 发起；面板 tick（15s，`server.mjs:2433-2441` 旧报告位置）推进超时/健康；`config/v23.json` enabled=true 热生效 | E2：`v23-dynamic`（V2.3 最终报告 97 通过/0 失败；full-test-log 107/107）、`v23-panel`；E3：2026-12-17 真机三 Agent 闭环（2 个求助、2 个动态编队、3 个子任务，全部终态且撤销授权）；生产现网 4 类记录均终态（E3 只读） | 调用方 `by/requesterId` 自报无鉴权；临时权限只做策略元数据、不阻断 GUI 实际能力；撤销不自动停已派发任务；依赖外部 tick；真机邀请推送/离线检测部分遗留（V2.3 报告） | **保留（核心差异化）**；优先补身份/审计/在途撤销边界 |
| 6 | **子任务创建 / 返工** | `src/formation/dynamic-subtask.mjs`：`SUBTASK_STATUS` L12-24、`SubtaskManager` L144、`#checkPermission` L217、`dispatch` L237、幂等 L265、`syncFromEngine` L377、结构化结果校验 L409-430、`verifyResult` L436-449、`rework` L452-491；`dynamic-collab.mjs`；HTTP `/dispatch-subtask` L1939 `/verify-subtask` L1952 `/rework-subtask` L1959；MCP L375-410 | 父任务负责人通过 MCP/HTTP 派发；服务端检查 formation 临时权限/循环链/预算；复用 TaskEngine 执行；结果返回后校验结构化 JSON（status/summary/artifacts）与产物存在；验证不通过可返工新子任务 | E2：`v23-dynamic` 97+/107、`v23-panel`；E3：真机包含退回返工、二次提交、独立复核、`SUBTASK_PERMISSION_DENIED` 边界拒绝后重派成功（E3 证据 JSON） | 禁止自审只比 `by !== assigneeId`，`by` 自报可冒用；权限检查仅派发时一次、执行期无工具级拦截；`rework` 受限预算/TTL；无 OS 沙箱 | **保留；补主体身份与执行期策略** |
| 7 | **结果回传** | TaskEngine `#storeResult` L454-457、`getResult` L666-700、`waitFor` L701；MCP `ask_agent` L111/L292、`get_result` L135/L324；HTTP `/api/formation/engine/result` L1769；动态子任务结构化结果/产物校验（`dynamic-subtask.mjs:409-430`） | 同步 `waitMs` 等待或异步 `get_result` 分页读取；动态子任务解析 JSON + 产物存在性回写；MCP 返回 JSON 文本 | E3：V2.4-R2 实验 3：完成结果 MCP 返回 `ok:true`、结果文件/产物 SHA256 跨重启一致；实验 2：running 15 次→succeeded@6389ms，终态 3 次哈希一致；真机豆包返回结构化 JSON 两轮成功（V2.3 报告 E3） | `ask` 内嵌 result 缺外层 `ok`；通用 TaskEngine 文本提取对 GUI 页面变化敏感；真实网页成员结果归属仍靠 prompt/会话锁；无统一 result envelope（跨引擎字段命名不同） | **保留；统一结果契约** |
| 8 | **任务状态机** | TaskEngine：`ENGINE_STATUS`、`TERMINAL_STATUSES`、合法转换表 L31-43；`#transition` L356；动态三层：`help-request.mjs:14-43`（HELP 状态）、`dynamic-formation`、`dynamic-subtask.mjs:12-25`；V2 批任务 `src/protocol/task.mjs` 与 `CollabController/Scheduler` 另一套 | 内存 Map + JSON 持久化 + 状态转换校验；动态协作请求状态 `FORMING→ACTIVE→PAUSED→COMPLETED/FAILED/CANCELLED/EXPIRED` 等；子任务 `DISPATCHED→RUNNING→RESULT_RECEIVED→VERIFIED/RETURNED/REWORKED/...` | E2：`v23-dynamic`、`formation-engine`、`task-dependencies`、`formation-stage6` 等；E3：动态真机状态与生产 JSON 闭合；实验 3 重启 running→failed(ENGINE_RESTARTED) | 多套状态机并存（TaskEngine/动态/V2 批任务/workflow），字段命名不一致（taskId/subtaskId/workflowId），无统一事件视图；重启 timer 不重建（E1/E4） | **保留领域状态机；先做只读统一视图/协议，不强行合并** |
| 9 | **JSON 持久化** | TaskEngine `#persist` L191-195；`help-request` L134；`dynamic-subtask` L172；dynamic-formation、invitation-manager、agent-registry、role-manager、team-manager、formation-snapshot、presets、activity、agentTasks、approvals、conversations、memberBindings、workbench、workflow-manager 等约 17 个文件重复 tmp+rename 同步写（上一轮 grep E1） | 单文件 JSON 全量同步写（`writeFileSync(tmp)+renameSync`）；JSONL append 审计；无跨进程文件锁、无 schema 迁移 | E2：多套集成测试通过；E3：生产 `tasks.json` 94,537 B/20 任务、动态 JSON 均终态；阶段 0 基线哈希前后一致 | 17 份重复实现；无统一版本/迁移/归档；每次状态变化 O(N) 重写阻塞事件循环；150 处空 catch 可能吞审计失败；多进程直写竞态（E4 风险） | **保留并先抽 JsonStore**（任务数过千再评估 SQLite） |
| 10 | **事件记录 / 审计** | `formation-tasks.jsonl`（TaskEngine `#audit` L198-202）；`sessions/.formation/dynamic/audit.jsonl`；`logs/mcp-calls.jsonl`（mcp-server 审计）；SSE `/api/stream`（`server.mjs:1502`）；面板 `activity.mjs` 等 | JSONL 追加写；MCP 调用审计记录参数；SSE 推事件给 UI；`GET /api/formation/dynamic/audit` 查询动态审计 | E3：`logs/mcp-calls.jsonl` 存在且持续记录（采样 99.8 KB，历史含多 PID）；动态审计接口有路由；V2.4-R2 基线 mcp-calls 未污染 | 无统一 traceId/span/parent 关联；审计写入失败静默；无轮转/保留策略；结果正文明文落盘；MCP 审计记录完整请求参数（隐私需治理） | **保留并统一事件模型**（引入 traceId/attemptId） |
| 11 | **Watchdog** | 根目录 `看护工作台.ps1`（另有 `看护工作台.vbs`、备份）；Windows 启动文件夹快捷方式 `看护工作台.lnk`；日志 `workbench-watchdog.log` | PowerShell 每 30s 探 `GET /api/health`，异常则拉起 `node cli.mjs panel --port 7788`；启动器检查 PID 防端口指纹误判 | E3：`workbench-watchdog.log` 历史记录多次 `panel down → relaunch ok`；V2.3/P1 报告确认自愈可用（如 01:41 拉起 PID 9552 记录）；V2.4-R2 实验全程生产面板 PID 不变（30764） | 只能拉起进程，不理解任务语义；日志管道阻塞修复曾待下次重启生效（V2.3 报告）；无崩溃原因保存；频繁崩溃会掩盖根因；单机无冗余 | **保留（基础守护）**；补崩溃日志/退出码，不把它当任务恢复 |
| 12 | **UI 与后端接口** | 后端 `src/panel/server.mjs` 2479 行（`createPanelServer` L689 起 902 行，97 处路由分支；API 清单 L88-160+；`/api/health` L1490；`/api/stream` L1502；`/api/dispatch` L2138；engine routes L1737+；dynamic routes L1885+）；前端 `src/panel/index.html` 5820 行 + `formation-center.html`/`formation.html`/`workflow.html`/`room.html`/`fleet.html`/`boot-demo.html`；`configSchema.mjs` | 单 Node 进程 HTTP+SSE 面板，监听 `127.0.0.1:7788`；前端 fetch/SSE；`checkRequestSource()` 校验 Host/Origin/Content-Type，但无用户/Agent token 鉴权；API 清单与路由有 `tests/panel-api-index.mjs` 一致性校验 | E2：`panel-api-index`、`panel-ops`、`v23-panel`、`formation-stage6` 等；E3：真机页面实点（formation-center 动态协作页签）与生产 `/api/health` 正常响应（V2.3/V2.4-R2） | 单闭包上帝对象难单测；无认证/授权主体；`/api/formation/engine/*` 无归属校验；`/api/formation/machine-check` 接受任意 sourceRoot 复制目录（D-7）；前端 7 页面内联脚本重复；`ask` 等字段契约不统一 | **保留 UI/API 入口；按域拆路由与统一只读视图，后补鉴权** |
| 13 | **平台驱动**（补充） | `src/drivers/`：`DoubaoDriver.mjs` 497 行、`WorkBuddyDriver.mjs` 800 行、`WorkBuddyCliDriver.mjs` 506 行、`MemberDriver.mjs` 123 行、`MockDriver.mjs` 161 行、`cdp.mjs` 274 行、`credentials.mjs` 181 行、`factory.mjs`；选择器 JSON 4 套（doubao/workbuddy/qwenwork/dsh） | GUI 驱动经 CDP 连接 Electron 调试端口，按选择器输入/等待/读取结果并校验产物；CLI 驱动 spawn 子进程（当前 disabled）；Mock 内部模拟 | E2：`mcp-stdio`、`formation-engine`、`v23-*` 多用 MockDriver；E3：2026-12-17 真机三 Agent 完成主闭环/复核；驱动探活 9222/9223 在线、9225 离线（E3 采样） | 选择器校准脆弱；WorkBuddy 仅 1 个 renderer，用户切换会话会读错结果（配置注释 E1）；无独立浏览器登录态管理；无验证码/登录失效自动恢复；共享桌面焦点冲突 | **保留并按统一适配器接口重构**（核心资产） |
| 14 | **MCP Server**（补充） | `src/mcp/mcp-server.mjs` 495 行：11 个工具（`hello_workspace` L81、`list_agents` L98、`ask_agent` L111、`get_result` L135、`cancel_task` L149、`request_help` L162、`dynamic_status` L183、`respond_invitation` L193、`dispatch_dynamic_subtask` L208、`verify_dynamic_subtask` L228、`cancel_dynamic_collab` L244）；stdio JSON-RPC L419-450；转发 HTTP 7788 + `logs/mcp-calls.jsonl` | 豆包/其他 MCP Host 以 stdio 子进程启动；工具调用转发到面板 HTTP；面板不可达返回 `PANEL_UNREACHABLE` | E2：`tests/mcp-stdio.mjs`、`v23-panel`；E3：V2.4-R2 隔离 MCP stdio 代理完成 30/60/120s 等待/连续查询/重启实验；真机豆包连接器 11 工具 READY（V2.3 报告） | 无身份鉴权；审计日志路径固定仓库 `logs/`（测试需代理/副本隔离）；协议版本为早期 stdio JSON-RPC 实现，未按 MCP 2026-07-28 stateless 核心升级；工具参数自报 `by`；超时/并发客户端行为未全测（E4） | **保留；作为 MCP 工具面升级与鉴权** |

**盘点结论**：现有项目已经做出“可运行的最小闭环”（E2/E3），并非空壳；但距离“跨平台 AI 总指挥”还缺：
- 真正的成员主体身份与端点归属校验（E1 缺陷）；
- 重启后 queued 任务自动恢复与定时器重建（E3 缺陷）；
- 统一成员适配器协议（GUI/CLI/API/MCP/沙箱在同一信封下描述与健康诊断）；
- 执行尝试级幂等（本地 key 之外的“外部是否已收到/已执行”对账）；
- 统一任务/结果/事件契约（消除 ask/get_result 字段差异与多引擎命名分裂）；
- 独立浏览器 profile / 多桌面 / 资源租约，为并发与稳定登录态做准备（E4 设想，未验证）。

---

## 5. 能力对照表

### 5.1 指定候选能力对照（成员管理 … Windows 支持）

> 单元格首词严格使用：**原生支持 / 需要适配 / 需要自行开发 / 不支持 / 尚未验证**。括号内为条件说明；“需要适配”表示框架/现有系统有相近基础，但接入本项目外部成员或契约仍需改造；“需要自行开发”表示该层没有可直接复用的原生能力。AutoGen 列特指已归档的 AutoGen（Team/AgentChat/Core），不代表 MAF。

| 能力 | 当前自研 | LangGraph | CrewAI | AutoGen（已归档） | OpenAI Agents SDK |
| --- | --- | --- | --- | --- | --- |
| 成员管理 | **原生支持**（Agent Registry + config drivers + 健康探活；缺统一 identity/契约） | **需要适配**（框架内 Agent/子图；外部成员需包装为节点/工具） | **需要适配**（Crew 内角色 Agent；外部成员需自定义工具/适配器） | **需要适配**（Team/GroupChat 内 Agent；外部网页成员不支持） | **需要适配**（Agent/Handoff；外部成员需包装为工具/自定义执行器） |
| 跨平台接入 | **需要自行开发**（已有 3 个 GUI 平台 CDP 适配 + 1 个 CLI 适配雏形，按平台硬编码、未通用化） | **需要自行开发**（无桌面/网页 AI 会话控制；需自写节点/工具） | **需要自行开发**（无桌面/网页 AI 会话控制；需自写工具） | **需要自行开发**（无桌面/网页 AI 会话控制） | **需要自行开发**（无桌面/网页 AI 会话控制；Sandbox 仅覆盖容器内代码执行，不等于接管现有产品） |
| 任务调度 | **原生支持**（FIFO 队列、串行调度；缺 priority/dependsOn） | **原生支持**（StateGraph 节点边、分支/循环、并行 super-step） | **原生支持**（Crews 顺序/层级流程 + Flows 事件路由） | **原生支持**（Team/GroupChat、Core 事件驱动 runtime） | **需要适配**（handoff/agents-as-tools 可委派；无内置 DAG/依赖调度器） |
| 并发执行 | **需要自行开发**（`concurrency=1`、`scheduler.parallel=false`、`GuiLock=1`，目前硬串行） | **原生支持**（并行分支/super-step；副作用需自行保证幂等） | **原生支持**（异步/并行 flow 方法与任务；checkpoint 写串行） | **原生支持**（async 事件驱动多 Agent） | **需要适配**（Runner 异步可并发调用；无内置多任务并发编排/资源锁） |
| 异步任务 | **原生支持**（`ask(waitMs=0)` + `get_result`；30/60/120s 等待实验 E3） | **原生支持**（`ainvoke`/`astream`、异步图执行、durable execution） | **原生支持**（`kickoff_async`、async 任务/Flow） | **原生支持**（async-first 消息/runtime） | **原生支持**（异步 Runner/会话；前后台衔接需宿主实现） |
| 状态持久化 | **原生支持**（JSON/JSONL 原子写、results 文件；单文件全量、无 lock/schema 迁移） | **原生支持**（checkpointer：InMemory/SQLite/Postgres/MongoDB/Cosmos；Python 侧文档明确，JS 后端未逐一核实） | **原生支持**（事件驱动 checkpointing；Flow `@persist` 默认 SQLiteFlowPersistence） | **不支持**（Microsoft Learn：AutoGen Team 无内置 checkpointing） | **需要适配**（Sessions 存对话历史 SQLite/Redis；无工作流任务 checkpoint，需自建） |
| 任务恢复 | **需要自行开发**（running→failed/ENGINE_RESTARTED；queued 重启不自恢复，E3 确认） | **原生支持**（同 thread_id 从 checkpoint 恢复、pending writes、interrupt 恢复、time travel） | **原生支持**（从 checkpoint restore/fork，跳过已完成任务） | **不支持**（无内置 checkpoint，恢复需自行实现） | **需要自行开发**（Session 续聊≠任务恢复；无持久化工作流暂停/恢复） |
| 人工介入 | **原生支持**（`waiting_approval`/`approve`/审批超时；动态 pause/resume；但身份校验弱） | **原生支持**（`interrupt()` + `Command(resume=...)`，支持人工审核/修改状态） | **原生支持**（`@human_feedback`；支持 async 非阻塞 provider 对接外部系统） | **需要适配**（可用 UserProxyAgent 模式搭建，但无内置持久化审批/checkpoint） | **原生支持**（工具 `needsApproval`、`result.interruptions`、`state.approve()` 后恢复） |
| 结果回传 | **原生支持**（MCP `get_result` + 分页读取 + 动态子任务结构化 JSON/产物校验；ask/get_result 契约有小差异） | **原生支持**（图 state/输出/stream 回传给调用方；外部平台结果需自定义节点） | **原生支持**（任务输出在 Crew/Flow 内传递；外部回调需自定义工具/provider） | **原生支持**（Agent 消息/Team 对话输出；外部回调需自建） | **原生支持**（`finalOutput`/handoff/Sessions；外部系统回调需自定义工具） |
| 执行追踪 | **需要适配**（有 JSONL 审计/SSE，但无统一 trace/span、写入失败静默） | **需要适配**（有事件流/checkpoint 历史；完整追踪与可视化依赖 LangSmith 生态） | **需要适配**（有事件/checkpoint 日志；完整可观测/治理在商业 AMP，细节未验证） | **尚未验证**（未核验归档版本的事件/OTel 追踪细节） | **原生支持**（内置 tracing，默认开启，记录 traces/spans；可用 `OPENAI_AGENTS_DISABLE_TRACING=1` 关闭） |
| Windows 支持 | **原生支持**（Windows 11 + Node 22 + PowerShell watchdog 实际运行；E3） | **尚未验证**（Python/TS 包理论跨平台；本机未安装运行） | **需要适配**（官方有 Windows uv 安装指引；可能需 Visual Studio Build Tools 编译原生依赖；本机未验证） | **尚未验证**（已归档；本机未安装验证） | **原生支持**（PyPI 标注 OS Independent；本机未实测，实际结果待 PoC） |

### 5.2 补充候选能力对照（MAF / Mastra / Temporal）

> 这三项不作为主对照表强制列，但为“其他可能更适合的成熟方案”提供依据。证据等级除标注外，均来自官方文档/页面（E1），本机运行均为“尚未验证”。

| 能力 | Microsoft Agent Framework（MAF） | Mastra | Temporal |
| --- | --- | --- | --- |
| 成员管理 | **需要适配**（框架内 Agent/Executor；外部成员需包装） | **需要适配**（TS Agent；外部成员需自定义工具/服务） | **需要自行开发**（不是 Agent 框架，无成员抽象） |
| 跨平台接入 | **需要自行开发**（不接管桌面/网页 AI 会话） | **需要自行开发**（不接管桌面/网页 AI 会话） | **需要自行开发**（只提供 durable workflow 执行层；浏览器/桌面控制需自写 Activity） |
| 任务调度 | **原生支持**（typed graph Workflow/executor 路由） | **原生支持**（`.then/.parallel/.branch/.commit` 工作流） | **原生支持**（Workflow/Activity、task queue） |
| 并发执行 | **尚未验证**（graph/executor 并行能力细节未核验；官方称目前单进程组合为主） | **原生支持**（`.parallel()`） | **原生支持**（多 Worker 并发） |
| 异步任务 | **原生支持**（异步 Agent/Workflow、事件流） | **原生支持**（工作流/Agent 异步执行，细节待 PoC） | **原生支持**（长期运行 Workflow，持久化等待） |
| 状态持久化 | **原生支持**（FileCheckpointStorage 等 checkpointer，保存 executor 状态/消息队列/进度） | **需要适配**（需要配置 storage adapter；Durable Agents 为 beta，需持久化存储） | **原生支持**（服务端事件历史持久化，自托管需 DB） |
| 任务恢复 | **原生支持**（从 checkpoint 恢复/重跑） | **需要适配**（Durable Agents beta 可从 checkpoint 恢复；恢复边界取决于持久化内容，副作用需幂等） | **原生支持**（确定性重放、重试、durable timers） |
| 人工介入 | **原生支持**（human-in-the-loop；workflow approval events） | **原生支持**（suspend/resume，持久化后跨重启） | **原生支持**（Signals/Updates/Queries、durable timers；人工审批需业务侧建模） |
| 结果回传 | **原生支持**（workflow output/events） | **原生支持**（workflow 输出、API/observability） | **原生支持**（Workflow result/Query/Signal） |
| 执行追踪 | **原生支持**（workflow events、DevUI 检查；细节待核） | **原生支持**（Observability/tracing，OpenTelemetry exporter） | **原生支持**（事件历史/可见性；详细可观测性需接监控） |
| Windows 支持 | **尚未验证**（Python/.NET 理论跨平台；未实测；仓库当前不可用） | **尚未验证**（Node/TS 理论跨平台；未实测） | **尚未验证**（自托管服务端常见 Linux/容器；Windows Worker/服务端兼容性未核验） |

---

## 6. Q10 跨平台连接能力分析（本项目最关键的差异化部分）

### 6.1 现状事实（E1 源码/配置，E3 真机/采样）

- 当前真实执行成员是桌面 Electron 客户端：豆包工作模式（CDP 9222）、WorkBuddy（CDP 9223）、QwenWork（CDP 9225，配置启用但采样时未运行），DSH 禁用（`config/collab.json:84-152`；驱动源码 `src/drivers/DoubaoDriver.mjs`、`WorkBuddyDriver.mjs`、`cdp.mjs`）。
- 执行方式：驱动通过 CDP 连接 Electron 调试端口，按每平台 `*-selectors.json` 定位输入框/发送按钮/回答区域，写入 prompt，轮询页面状态/结果，并在部分路径校验产物存在（E1 驱动源码；E3 真机闭环）。
- 并发边界：`GuiLock` 全局只允许 1 个 GUI 任务使用桌面；`TaskEngine.concurrency=1`、`scheduler.parallel=false`（E1 `config/collab.json:5-18`、`workbench.mjs:81`）；WorkBuddy 配置注释明确“应用只有 1 个 renderer 页面，driver 与用户共享同一视图，派单期间不得切换会话，否则 readResult 会读到别的会话”（E1 `config/collab.json:123`）。
- 现有辅助：豆包通过 MCP 连接器调用工作台 11 工具（E3 真机/文档）；企业微信通道发送邀请/审批通知（E1/E3）；WorkBuddy CLI 驱动存在但禁用且缺凭据（E1 配置注释）。
- 当前没有：独立的浏览器用户数据目录/登录态管理、每成员独立 Windows 桌面/会话、验证码自动处理、多客户端并发读写锁、跨平台统一完成判定标准（E1 扫描；E4 未来设计）。

### 6.2 逐项判断：官方支持 / 可通过适配实现 / 未经验证的设想

| 问题 | 现状与结论 | 分类 |
| --- | --- | --- |
| 如何统一接入不同 AI 平台？ | 建议用统一“成员信封 + 平台适配器”：GUI/桌面走 CDP/UI 自动化，CLI 走子进程，API 走 HTTP SDK，MCP 走 JSON-RPC；同一套任务/结果/事件/权限协议，适配器内部各自实现。当前项目已有 driver/selectors 雏形但未统一协议（E1）。 | **可通过适配实现**（当前部分已有，需标准化） |
| 网页版 AI 是否能够被稳定调用？ | 现有豆包/WorkBuddy/Qwen 是桌面应用而非普通网页；通过 CDP 真机闭环曾成功（E3 一次记录），但历史日志有抢锁/提示词修复/失败记录，选择器与 UI 改版敏感；无平台官方自动化 API/协议保证。**不能承诺稳定**，只能做“有校准/健康检查/失败可观测/人工接管”的工程化适配（E1/E3/E4）。 | **可通过适配实现（有限稳定）**；高层“稳定自动调用所有网页 AI”属 **未经验证的设想** |
| 如何管理浏览器登录状态？ | 当前登录态在各桌面应用自己的用户目录/本地存储，工作台不管理。可实现：为独立浏览器/应用实例分配独立 `user-data-dir`/profile，启动前做登录态健康探测，失效时暂停并请求人工登录/扫码；不得明文保存账号密码（现有 `credentials.mjs` 仅记来源/指纹，E1）。 | **可通过适配实现**（独立 profile/健康探测/人工接管）；“自动绕过验证码/自动重登所有平台”属 **未经验证的设想**，且受平台条款约束 |
| 如何处理多个网页成员争用同一桌面？ | 同一 Windows 用户桌面同一时刻只能有一个前台输入焦点；当前 `GuiLock` 用全局串行保证正确性（E1/E3）。可选路径：① 保持 GUI 串行，优先把可并行的成员改为 CLI/API/MCP；② 为每个 GUI 成员建独立浏览器 profile/独立应用实例并验证焦点隔离（未验证）；③ 独立 Windows 用户会话/虚拟机/容器（成本高，未实现）。 | **可通过适配实现（串行/独立 profile/独立会话）**；同一桌面同时键盘输入多个 GUI 属 **未经验证且不建议的设想** |
| 如何识别页面是否真的执行完成？ | 当前驱动靠选择器/页面文本轮询、停止生成状态、等待时间，动态子任务再要求结构化 JSON 和产物路径存在性校验（E1/E2/E3）。建议多信号：显式结构化结果 + 产物存在性/哈希 + 页面稳定态 + 任务 nonce 回显 + 超时/不确定态；不能仅靠“页面不变化”判定。 | **可通过适配实现**（多信号+结构化契约）；“任意平台单一 DOM 规则通用判定”属 **未经验证的设想** |
| 如何确认结果属于哪个任务？ | 当前靠单任务占用窗口/会话锁、prompt 中携带任务上下文、结果文件按 taskId 落盘、动态子任务结构化 JSON + 产物校验（E1/E2/E3）；WorkBuddy 共享 renderer 仍有用户切会话导致串读风险（E1 配置注释）。建议：prompt 内嵌 taskId/attemptId/nonce，要求结果 JSON 回显；会话/聊天 URL 绑定；结果读取时校验 nonce 与产物哈希；不匹配则标 `NEEDS_ATTENTION` 而非接受。 | **部分官方/平台无支持；整体需自研协议与适配**（标记为 **需要自行开发**） |
| 如何在连接超时后避免重复执行？ | 本地幂等键已强制且跨重启有效（E3 隔离实验：同 key 重试 dedupe）；但若 GUI 已完成输入而本地判超时/未知，重试换新 key 可能重复发送。需要 attempt 级状态机（`PENDING → DELIVERED → RUNNING → RESULT_CONFIRMED`，未知态 `UNKNOWN` 不自动重发），重试前先通过会话 nonce/结果查询对账；超时返回 `running/unknown` 并让客户端轮询，而不是自动重派。 | **本地幂等：已有（E1/E3）；外部副作用对账：需要自行开发** |
| 如何处理平台界面变化、登录失效和验证码？ | 当前选择器校准状态可见（未校准时 health=false/路由跳过，DSH 配置注释 E1），UI 改版会破坏驱动；登录失效/验证码无自动处理，也没有官方支持。可实现：选择器版本化+探活、失败分类（SELECTOR_MISMATCH/LOGIN_REQUIRED/CAPTCHA_REQUIRED）、熔断、暂停协作、人工接管通知、回退到人工操作；不应把自动破解验证码作为默认能力。 | 选择器/健康/暂停 = **可通过适配实现**；自动破解/无人值守跨所有平台改版 = **未经验证的设想** |

### 6.3 分类汇总

- **官方支持能力**：各 AI 产品/模型官方 API、CLI、MCP Server 协议（若有）；工作台自身的官方 HTTP/MCP 接口；MCP 工具协议；A2A（仅当对方实现 A2A 服务端时）。**当前豆包/WorkBuddy/QwenWork 的桌面 GUI 并没有为我们提供官方“被自动化调度”的 API 契约**（E1 配置/驱动现状，E4 对平台产品能力的通用判断）。
- **可通过适配实现**：CDP/UI 自动化驱动、每成员独立 profile/独立应用实例、独立 Windows 会话/VM 隔离、GuiLock 升级为资源租约、选择器校准与健康探活、多信号完成检测、prompt nonce/结构化结果归属、登录失效暂停+人工接管、A2A/MCP 网关适配。
- **未经验证的设想**：同一桌面并行操作多个 GUI 成员且互不抢焦点；仅凭 DOM 规则零维护适配所有网页改版；无人值守自动绕过验证码/登录挑战；没有外部对账就自动重试已超时 GUI 任务；把框架“多 Agent”当成已经能管理真实豆包/Claude/Gemini 网页会话。

---

## 7. Q11 统一协作协议：哪些复用标准，哪些必须自研

### 7.1 外部标准现状（E1）

- **MCP（Model Context Protocol）**：当前规范版本 **2026-07-28**（版本号 `YYYY-MM-DD`；当前版本为 2026-07-28），核心变化包括无状态协议核心、Multi Round-Trip Requests、header 路由、可缓存 list、授权加固、扩展框架（Tasks 等扩展）、弃用策略；传输支持 stdio 与 Streamable HTTP（官方 versioning/spec 页面与官方博客）。
- **A2A（Agent2Agent Protocol）**：Linux Foundation / Agentic AI Foundation（AAIF）Growth Stage 项目，Apache License 2.0；当前 **v1.0.1**（v1.0.0 2026-03-12，v1.0.1 2026-05-28，bug-fix，无新增破坏性变更；社区 FAQ 与 Linux Foundation 新闻）。数据模型：`AgentCard`、`Task`、`Message`、`Part`、`Artifact`、`Extension`；操作：Send Message、Send Streaming Message、Get Task、List Tasks、Cancel Task、Get Agent Card；强调异步优先、长任务、human-in-the-loop、opaque execution、能力发现与版本协商（官方规格/FAQ）。
- 现有工作台协议资产：`src/mcp/mcp-server.mjs` 的 11 个 MCP 工具（stdio JSON-RPC 转发 HTTP 7788）；面板 `/api/*` 自定义 JSON 路由；内部任务/动态状态 JSON；动态子任务结构化结果 schema（`status/summary/artifacts/evidence`，E1 `dynamic-subtask.mjs:282-298`）；JSONL 审计。

### 7.2 复用 vs 自研建议

| 协议层 | 建议 | 依据 |
| --- | --- | --- |
| 成员描述/能力声明 | **内部自研统一成员信封**；对外可映射到 A2A `AgentCard` 字段（名称、描述、能力、接口/协议版本）；平台特有属性放扩展字段 | A2A AgentCard 面向网络可寻址 Agent，无法完整表达桌面 CDP/选择器/校准/共享桌面资源/GUI 焦点（E1 规范 vs E1 现有驱动） |
| 工具/上下文暴露 | **复用 MCP**（现有 11 工具面继续演进，逐步兼容 2026-07-28 规范；标准化工具 schema、错误、鉴权） | MCP 官方定位就是模型/Agent 与外部工具/数据之间的连接层；已有实现与测试（E1/E2） |
| 任务请求协议 | **内部自研 TaskEnvelope**（taskId、parentTaskId、requester identity、idempotencyKey、attemptId、capabilities、input/constraints、timeout、budget、approval）；对外网关可映射 A2A `Task/Message` | 需要携带桌面锁/权限快照/幂等尝试等 A2A 不覆盖的本地语义；A2A 可作为跨系统互操作边界（E1/E4） |
| 执行状态协议 | **内部统一状态机 + 状态映射表**（跨 TaskEngine/动态子任务)；对外映射 A2A 任务状态语义 | 现有三套状态机命名不一（E1）；A2A 可作为状态语义参考但不能替代内部状态机 |
| 结果返回协议 | **内部自研 ResultEnvelope**（taskId、attemptId、memberId、status、summary、structured output、artifacts[path/hash]、evidence、verification、timestamps）；对外可映射 A2A `Artifact/Part` | 项目需要任务归属、产物哈希、禁止自审、质量证据；A2A Artifact 是互操作消息层，不负责本地验证与归属（E1） |
| 错误与超时协议 | **自研错误分类与超时语义**（CAPACITY_BUSY/OFFLINE/SELECTOR_MISMATCH/LOGIN_REQUIRED/CAPTCHA_REQUIRED/DELIVERY_UNKNOWN/TIMEOUT/RESULT_BLOCKED/PERMISSION_DENIED）；对外错误可参考 `google.rpc.Status`（A2A v1.0 采用） | GUI 超时存在“已送达但未知”中间态，通用协议没有桌面驱动语义；统一错误码是跨适配器诊断基础（E4 设计判断） |
| 任务取消协议 | **自研 GUI 取消语义 + 复用 A2A CancelTask 语义做外部映射** | GUI 已发送 prompt 无法保证撤回，只能标记取消并忽略晚到结果；API/MCP 等可请求取消（E1/E4） |
| 成员身份与鉴权 | **当前必须自研本地主体/能力令牌与端点归属校验**；未来跨组织/远程 Agent 可参考 A2A 身份/签名 Agent Card、企业 IAM | 现网 `by/requesterId` 自报、MCP 无鉴权、engine 路由无归属校验（E1）；A2A 面向开放网络的身份机制对单机本地过重（E4） |
| 事件/追踪协议 | **自研统一事件/审计 schema（traceId、spanId、taskId、attemptId、event、severity）；可选接入 OpenTelemetry** | 现有 JSONL 审计碎片化（E1）；OpenTelemetry 可复用标准导出，但事件语义（桌面锁/拒绝/验证）仍要自研（E4） |

**结论**：不要为所有层重新发明标准——**MCP 负责工具/上下文面，A2A 作为跨系统外部 Agent 互操作的标准候选，OpenTelemetry 可做观测导出标准**；但**成员适配器、桌面资源租约、外部执行尝试与对账、结果归属/验证、本地身份与审计**必须自研，且这些正是 V3.0 的差异化核心。

---

## 8. 必须回答的十个问题

### 8.1 我们目前究竟在重复开发哪些成熟能力？
- **通用工作流持久化/检查点/恢复**：TaskEngine 的队列、状态迁移、结果文件、幂等与恢复逻辑，与 LangGraph checkpointer/durable execution、CrewAI checkpointing、MAF checkpointing、Temporal event history 的核心目标重叠（E1 对比 + E1 本地源码）。
- **通用多 Agent 委派/编排与 HITL**：动态求助/邀请/编队/子任务流程中“派发—等待—审批—返工”的通用骨架，与 CrewAI Flows、LangGraph `interrupt`、Agents SDK handoff/needsApproval、MAF Workflow 有重叠（E1）。
- **通用存储/原子写/审计基础设施**：17 处重复 tmp+rename 同步写、JSONL 审计、事件流，属于通用 JsonStore/事件总线/可观测性基础设施层面的重复（E1 grep）。
- **通用追踪/观测**：当前只有 JSONL 审计和 SSE，没有 trace/span；成熟框架或 OpenTelemetry 已有通用能力（E1/E4）。
- **注意**：项目并非全部在重复造轮子：`GuiLock`、桌面 CDP 驱动/选择器、动态临时编队/权限快照/返工/禁止自审、真实平台连接与中文办公场景集成是框架不提供、必须保留的差异化（E1/E4）。

### 8.2 哪些自研代码应该保留？
- 平台驱动与适配层（`src/drivers/*`，改造为统一接口）、`GuiLock`（演进为资源租约）、动态求助/匹配/邀请/临时编队/子任务/返工模块（`src/formation/{help-request,collaborator-matcher,invitation-manager,dynamic-formation,dynamic-subtask,dynamic-collab}.mjs`）、`machine-check`/`acceptance-sandbox` 的本地验证与安全约束、面板/MCP 入口与 UI、企业微信通知通道、现有任务/动态 JSON 数据及审计历史（E1/E2/E3）。
- `TaskEngine` 作为现有执行队列与领域契约暂时保留并修复（尤其 queued 恢复、结果契约、timer 重建），不直接删除（E3 已证明其结果/幂等/审计基本可用）。

### 8.3 哪些自研模块应该被成熟框架替换？
- **优先考虑替换/下沉的是通用底座，而不是差异化模块**：
  1. 任务队列/状态机/恢复/重试/超时/人工审批暂停等通用 durable workflow 部分（若 PoC 证明 LangGraph/MAF/其他内核适合 Windows+本地单机，可将其作为底层执行内核；TaskEngine 退化为适配壳）；
  2. 17 处重复 JSON 原子写/审计基础设施（先抽自研轻量 `JsonStore`，或直接使用 SQLite/成熟存储库；不一定要上框架）；
  3. 可观测/trace/成本统计（可复用 OpenTelemetry 或框架 tracing，替换零散日志）。
- **不应替换**：驱动、GuiLock/资源租约、动态编队协议、结果验证与返工规则、身份/审批策略、本地 UI/工作台体验。

### 8.4 哪些功能必须由我们自己掌握？
跨平台连接器（CDP/桌面/CLI/API/MCP 适配）、桌面与浏览器资源仲裁、登录态/选择器健康与人工接管、外部执行尝试级幂等与对账、结果归属与验证（任务 nonce、产物哈希、禁止自审）、任务级权限/本地身份/审批、统一事件与审计、本地数据与隐私边界、与具体 AI 产品交互的领域知识。理由：这些依赖真实桌面环境、平台 UI/账号状态与本地安全边界，候选框架均无原生能力（E1 框架文档范围 + E4 判断）。

### 8.5 是否应该引入一个主工作流框架？
- **当前不立即引入为唯一主框架**；先在 V2.4 底座（JsonStore、身份、重启恢复、结果契约、适配器接口）上补短板，再做隔离 PoC 评估。
- 若 PoC 证明需要成熟图/持久化能力，**LangGraph 是目前最贴合“durable + HITL + 图编排”的候选**（MIT、Python/JS 双端、checkpointer/interrupt 原生，E1）；但它需要新增运行时依赖、需验证 JS 检查点后端/Windows 资源，且不能替代跨平台连接器（E1/E4）。
- OpenAI Agents SDK 更适合作为“主 Agent 的 LLM 调用/委派/审批/追踪 SDK”，不适合作为唯一持久化任务引擎（E1/E4）。
- AutoGen 不建议新采用；MAF 观察，待仓库恢复和供应链事件结论明确后再进入 PoC 候选（E1 微软博客）。

### 8.6 是否需要多个框架组合？
- **当前阶段不建议多框架组合**：多个框架会引入重复抽象、不同持久化/身份/追踪模型、依赖和运维复杂度（E4 经验判断）。更合理的组合是：**一个编排内核（可暂用现有 TaskEngine）+ 标准协议（MCP 对外工具、A2A 作为外部 Agent 互操作边界、OpenTelemetry 观测）+ 自研跨平台适配层**。未来若确有多框架需求，优先通过 MCP/A2A 做边界隔离，而不是在核心路径同时堆叠多个 SDK（E4）。

### 8.7 是否有必要保留当前 TaskEngine？
**有必要，保留并修复**。理由：
- 它是现网验证过的任务执行/幂等/结果/审计核心，已有真实任务与动态闭环数据（E1/E3）；
- 动态子任务、审批、权限快照等已与它耦合，直接替换回归面大（E4）；
- 当前确认的缺陷（queued 重启不自恢复、ask/get_result 契约差 `ok`、内存 timer 不重建）可增量修复并加回归测试（E3/E1）；
- 若未来采用新工作流内核，应通过接口适配让 TaskEngine 退为适配器/兼容层，而非一次性推倒。

### 8.8 跨平台连接器应该采用什么架构？
建议“**统一适配器网关 + 资源租约 + 尝试账本 + 结果信封**”：
- **Adapter/Gateway**：每种端点（CDP 桌面/浏览器、CLI、API、MCP、沙箱）实现统一适配器接口（健康诊断、能力声明、派发、查询、取消、结果解析、登录/校准状态）；平台特有细节封装在 adapter 内部（E1 现有 drivers 的演进方向）。
- **Member Registry**：统一成员信封（见 Q1），配置+探活+能力实测；不把 GUI 选择器细节泄漏给调度层。
- **Resource Lease**：替代全局 `GuiLock` 的单一锁语义，按资源（desktop、browser-profile、app-instance、workspace path）申请租约；GUI 桌面仍串行，API/CLI/独立 profile 可并行。
- **Attempt Ledger**：本地幂等键 + 外部 attempt（nonce、送达/运行/结果确认/未知态），超时后先对账再决定重试，禁止未知态自动重发。
- **Result/Verification Envelope**：任务归属、结构化结果、产物哈希、证据、验证状态；验证规则与返工策略在中心层统一。
- **边界协议**：对内 HTTP/MCP；对外可选 A2A/MCP 网关（E1 协议基础，E4 架构判断）。

### 8.9 最小可行的 V3.0 架构应该是什么？
本地优先、单机可运行的“**控制面 + 适配层**”最小架构（E4 架构建议，不是实施细节）：
```text
用户 / 外部主 Agent（豆包等）
        │ HTTP / MCP（本地回环，本地主体令牌）
        ▼
┌─────────────────────────────────────────────┐
│ 本地控制面（Node 面板进程，可退为单机服务）     │
│ - Member Registry（统一成员信封/能力/健康）     │
│ - Adapter Manager（doubao/workbuddy/qwen/cli…）│
│ - Resource Lease（桌面/profile/工作区）         │
│ - Task/Attempt Ledger（统一任务+尝试+幂等）      │
│ - Verification/Approval（结构化/禁止自审/审批）  │
│ - Event/Audit/Trace（统一事件+JSONL/可选OTel）  │
│ - API/MCP 边界（可加 A2A Gateway）              │
└─────────────────────────────────────────────┘
        │ 适配器调用（CDP / CLI / API / MCP）
        ▼
豆包桌面 / WorkBuddy / QwenWork / 本地 CLI / 外部 API / MCP 服务 / Mock
```
关键：状态落盘采用统一存储（先 JsonStore 或 SQLite 二选一 PoC），重启后恢复 queued 任务并重建超时；身份/审批/审计贯穿；不引入多节点数据库/消息队列/企业 IAM。

### 8.10 从现有 V2.3 迁移过去，成本、风险和收益分别是什么？
- **成本（E4 粗略估计，仅用于方向比较，非承诺）**：
  - **A 继续自研**：修复 TaskEngine/身份/存储/事件/适配器接口，预计持续迭代但单批改动较小；无需新运行时/框架学习；主要是工程时间与技术债管理。
  - **B 以成熟框架为核心改造**：若选 Python 框架（LangGraph 1.x/CrewAI/MAF）需在 Node 面板之外引入 Python 运行时/进程桥接（或整体迁 Python 重写面板，成本极高）；若选 Node 生态（LangGraph JS/Mastra）也需引入 npm 依赖与构建链，打破零依赖；需迁移任务/动态状态、重写驱动适配、回归 54 测试套件与真实闭环、培训/验证框架；预计数周到数月级，属高成本高回归风险（E4）。
  - **C 混合架构**：先用 V2.4 修底座和统一适配器/身份/存储，再以接口嵌入/旁路 PoC 一个编排内核；保留 V2.3 领域资产；增量迁移；预计中等成本，可随时停损（E4）。
- **风险**：
  - A：技术债累积（17 份存储、无 trace、无身份）、恢复缺陷长期存在、未来扩展到多成员/多进程困难；但风险可控且可渐进修复。
  - B：重写回归风险高（真机闭环仅一次 E3，缺自动化 GUI 回归）；框架版本/许可/供应链风险（AutoGen 归档、MAF PyPI 投毒事件、Agents SDK 仍 pre-1.0、CrewAI Python only/Windows 编译依赖）；框架仍不解决跨平台连接，最终仍需自研驱动，投入大但差异化收益不一定高。
  - C：接口/双轨过渡复杂、需要严格契约测试；但可先做小范围 PoC 再决定，风险可控。
- **收益**：
  - A：最快稳定现有场景，投入产出直接。
  - B：若框架匹配，可快速获得成熟 checkpoint/HITL/trace/多 Agent 编排，减少通用底座维护。
  - C：兼顾稳定与未来：保留已经验证的差异化和本地领域资产，同时按证据吸收成熟底座能力，避免被单一框架锁死。

---

## 9. 三种以上架构方向比较与最终建议

### 9.1 方向比较

| 维度 | A. 继续自研，逐步优化 | B. 以成熟框架为核心改造 | C. 混合架构：成熟底层复用 + 跨平台中枢自研 | D. 本地薄内核 + 可插拔引擎/协议桥（补充） |
| --- | --- | --- | --- | --- |
| 核心思路 | 保留 Node/现有模块，按 V2.4 列表修复并增量扩展 | 选一个框架（如 LangGraph/CrewAI/MAF/Agents SDK）作为主运行时，重构工作台围绕它 | 自研跨平台适配/身份/租约/结果协议；通用 durable/workflow 能力按 PoC 结果复用成熟框架 | 极简自研本地控制面 + 明确接口，先不绑定框架；对外用 MCP，必要时用 A2A 网关接外部框架；后续按需插入 LangGraph/Mastra/Temporal |
| 能解决什么 | 最快修现有缺陷；零新增运行时；完全掌控 | 快速获得 checkpoint、图编排、HITL、追踪等成熟能力 | 保留差异化，降低重复造轮子，避免大爆炸重写 | 降低锁定风险，适合技术选型尚未确定；兼容后续演进 |
| 不能解决什么 | 仍要自己维护/补齐通用底座；长期可能重复造轮子 | 仍不能原生管理真实网页/桌面 AI；引入新运行时与重写成本 | 需要自建接口/双轨治理，初期工程量仍大 | 短期内仍需自己实现基础可靠能力；没有“开箱即用”的框架能力 |
| 迁移成本（E4） | 低-中 | 高 | 中 | 低-中（但需明确接口/规范投入） |
| 主要风险 | 技术债/恢复/身份缺陷长期化 | 回归高、Python/Node 桥接、版本/供应链/许可风险、框架不覆盖驱动 | 接口漂移/双轨复杂；PoC 选择错误 | 可能演变为 A 的升级版；需防止“只搭框架不落地” |
| 适合前提 | 目标是最短时间稳定本地单用户场景 | 明确接受新运行时且框架 PoC 显著减少代码/缺陷 | 当前 V3.0 跨平台与长期演进并重 | 需要先做选型试验、希望保持可逆 |
| 证据匹配度 | 与现有代码/测试/真机证据连续性最高（E1/E2/E3） | 框架理论能力有 E1 文档，但本项目集成 E4 | 匹配“跨平台连接必须自研 + 底层可复用”的事实（E1/E4） | 与“本轮不选最终框架”的任务约束最一致（E4 架构判断） |

### 9.2 最终建议（不锁定具体框架）

**推荐：C（混合架构）作为总方向，并以 D 的分阶段/可插拔方式落地评估；当前先做 V2.4 底座，不立即引入框架。**

理由（证据对应）：
1. 现有 V2.3 的核心差异化资产（动态求助/编队/子任务/返工、平台驱动、GuiLock、结果/审计）已真实跑通且生产有数据（E2/E3），不应推倒重来；
2. 跨平台连接、桌面资源仲裁、外部执行幂等与结果归属是框架不提供的部分（E1 官方能力范围 + Q10/Q11 分析），必须自研；
3. 通用持久化/恢复/HITL/追踪确实存在重复建设，且现有 TaskEngine 有已确认缺陷（E3 queued 不自恢复；E1 17 处重复存储；E1 150 处空 catch），值得在后续用成熟底座替换/增强；
4. 候选框架各有明显限制：AutoGen 已归档不应新用（E1）；MAF 暂受仓库不可用/投毒事件影响（E1）；CrewAI Python only 且 Windows 可能有原生编译依赖（E1）；OpenAI Agents SDK 无工作流持久化、Tracing 默认开启（E1）；LangGraph 最贴近 durable+graph+HITL 且 MIT、Python/JS 双端（E1），但仍需 Windows/资源/许可 PoC（E4）；
5. 当前应先完成成本低、收益确定的底座修复和适配器协议；任何框架选择必须经过隔离 PoC（Mock + 隔离真实桌面适配器，不改生产）后再决定，避免大爆炸改造与供应商/版本锁定。

**待后续 PoC 的优先顺序（仅建议，不实施）**：
1. 若希望保持 Node/TS 栈：优先 PoC **LangGraph JS**（durable/graph/HITL；验证检查点后端与依赖体积）或 Mastra（TS 原生、Apache 2.0 核心；验证 durable beta/成熟度）；
2. 若接受 Python 侧编排服务：PoC **LangGraph Python**（checkpoint/HITL/durable 最成熟），把它作为控制面编排内核、Node 负责驱动/UI；
3. 若只需要轻量主 Agent 工具调用/审批/追踪、保留自研 TaskEngine：可评估 **OpenAI Agents SDK**（注意关闭默认 tracing 或评估隐私）；
4. 仅在未来需要强持久化/多进程多 Worker 工作流且能接受额外服务/DB 时，评估 **Temporal**；
5. **不建议**对 AutoGen 做新开发投入；MAF 待仓库恢复后单独做安全性/许可证/Windows PoC 再评估。

---

## 10. 尚未验证的问题（E4 / 待后续验证）

1. **候选框架 Windows 实际运行**：LangGraph（Python/JS）、CrewAI、OpenAI Agents SDK、MAF、Mastra、Temporal 均未在本机安装运行；Windows 11 + Node 22 环境下的实际兼容性、依赖体积、启动/内存/CPU 占用、与 Electron CDP 共存稳定性未测。
2. **LangGraph JS 持久化后端/版本**：本轮确认 npm 1.8.1 与 Python/JS interrupt 文档，但 JS 端 SQLite/Postgres checkpointer 具体包与 Windows 行为未核实；Python 最新版本号（1.2.x/1.3.x）需安装前锁定。
3. **LangGraph Agent Server/LangSmith 许可**：第三方称自托管生产 Agent Server 为 Elastic License 2.0 需许可，本轮未在官方页面直接核实，需实施前确认。
4. **CrewAI 细节**：跨进程 checkpoint 恢复时哪些运行时对象不能恢复（官方文档提到“What a restore does not bring back”，未逐条读）；Windows 原生依赖问题实际是否出现；Crews vs Flows 在本地单用户长任务上的资源开销。
5. **MAF**：GitHub 仓库恢复时间、1.26.1/1.26.2 事件最终结论、Windows 上 Python/.NET 行为、Durable Task Extension 细节；当前不安装。
6. **OpenAI Agents SDK**：0.27.0 的 `requires-python`、最新 TS 版本、非 OpenAI 模型/自定义 provider 的完整支持边界、Tracing 默认上报的数据范围/隐私与关闭后的本地观测能力；Session 后端在 Windows 上的可靠性。
7. **Mastra/Temporal**：Mastra 1.0 后续版本、Durable Agents beta 成熟度、企业许可边界；Temporal Windows Worker/Server 兼容性、自托管资源成本；是否值得为当前单机规模引入。
8. **跨平台真实连接能力**：豆包真机 MCP 连接器 30/60/120s 超时阈值未验证（V2.4-R2 明确 E4）；真实 GUI 长任务等待/超时/重连/重试对账未做；用户切换会话导致结果串读风险未构造复现；真实 GUI 多成员并发、独立浏览器 profile、独立 Windows 会话/VM 隔离未验证。
9. **平台变化与风控**：平台 UI 改版、登录失效、验证码、账号风控/平台条款限制的实际处理方式与合规边界；自动登录/凭据托管是否允许，需用户决策。
10. **身份/权限模型**：本地能力令牌/主体身份方案尚未设计验证；HTTP 审批是否强制确认码需再核对代码路径；`machine-check` sourceRoot 任意目录复制等现有风险未在本轮做利用测试。
11. **真实 A2A/MCP 互操作**：当前豆包/WorkBuddy/Qwen 未实现 A2A 服务端；A2A 网关是否可在未来版本落地未验证；MCP 2026-07-28 升级对本项目 11 工具兼容性的影响未做 PoC。
12. **数据与隐私**：框架默认 tracing（尤其 OpenAI Agents SDK）、外部 API token 成本、日志中任务全文/路径保留策略未验证。

---

## 11. 下一阶段需要用户决定的事项

1. **架构方向选择**：批准 A（继续自研）、B（成熟框架为核心改造）、C（混合架构）还是 D（本地薄内核 + 可插拔引擎/协议桥）；我的判断是 **C/D 方向、先修底座再做隔离 PoC**。
2. **技术栈边界**：是否坚持当前 Node 零 npm 依赖？是否允许为编排内核引入 Python 运行时（会影响部署、Watchdog、打包、资源占用）或 Node 依赖（如 LangGraph JS/Mastra）？
3. **自主性与并发目标**：短期只做“单桌面 + 串行 GUI + 人类审批”；还是计划投入多浏览器 profile/独立 Windows 会话/VM 实现多 GUI 并发？CLI/API 成员的目标并发数是多少？
4. **V2.4 底座优先级**：是否批准先按 `docs/V2.4-R2/阶段1-文件级实施清单.md` 推进 JsonStore、`/api/stats`、TaskEngine 重启队列修复、ask/get_result 契约统一（这些是 V3.0 的前置基础；本轮未获授权，未实施）。
5. **身份/审批/权限强度**：接受“本地主体令牌 + 端点归属校验 + 审批确认码”的基础方案，还是需要更强隔离？通知/审批是否继续用企业微信机器人？
6. **框架 PoC 范围**：优先验证哪个候选（建议先比较 LangGraph JS vs LangGraph Python；若重点保留轻量主 Agent 可加 OpenAI Agents SDK；若考虑 TS 生态可加 Mastra）？PoC 是否允许在隔离虚拟环境安装依赖（不触碰生产 7788/配置）？
7. **跨平台连接策略**：是否同意优先改为官方 API/CLI/MCP 成员，GUI 成员保持串行并逐步引入独立 profile/独立会话；是否接受“登录失效/验证码时暂停并请求人工接管”作为默认策略（不自动破解）？
8. **迁移节奏与发布方式**：是否继续使用 `agent-collab.single.mjs` 单文件分发，还是改为源码/npm 启动（影响依赖引入和构建方式）？
9. **对外协议边界**：是否需要 A2A 网关（用于未来接其他框架/远程 Agent），还是先只保留本机 HTTP/MCP，等有真实外部 Agent 接入需求再做？
10. **审查安排**：报告交用户和 ChatGPT 审查后，再决定是否进入下一阶段设计/实施；在获得确认前不修改代码、不安装框架、不重启生产服务。

---

## 12. 证据来源索引

### 12.1 本地代码与文档（E1/E2/E3）
- `src/formation/task-engine.mjs`、`src/formation/{help-request,collaborator-matcher,invitation-manager,dynamic-formation,dynamic-subtask,dynamic-collab}.mjs`、`src/formation/agent-registry.mjs`、`src/panel/{server,workbench}.mjs`、`src/drivers/*`、`src/mcp/mcp-server.mjs`、`config/collab.json`、`config/v23.json`、`config/roles.json`、`config/teams.json`
- `docs/V2.3/final-acceptance-report.md`、`docs/V2.3/real-loop-evidence-20261217-03.json`、`docs/V2.3/full-test-log.txt`、`docs/V2.3/release-sha256.txt`
- `docs/V2.4-R2/阶段0-基线确认与通信能力实验-报告.md`、`docs/V2.4-R2/阶段1-文件级实施清单.md`、`docs/V2.4-R2/证据目录 evidence_stage0/`
- `docs/Agent 工作台下一阶段升级｜实施前技术摸底与架构适配报告.md`、`docs/工作台项目进度.md`
- 根目录启动/Watchdog：`看护工作台.ps1`、`看护工作台.vbs`、`workbench-watchdog.log`

### 12.2 外部官方资料（访问日期 2026-12-18，E1）
**LangGraph**
- https://docs.langchain.com/oss/python/langgraph/checkpointers
- https://docs.langchain.com/oss/python/langgraph/durable-execution
- https://docs.langchain.com/oss/python/langgraph/functional-api
- https://docs.langchain.com/oss/javascript/langgraph/interrupts
- https://docs.langchain.com/oss/javascript/langgraph/use-functional-api
- https://docs.langchain.com/oss/javascript/releases/changelog
- https://pypi.org/project/langgraph-checkpoint-sqlite/
- https://www.npmjs.com/package/@langchain/langgraph?activeTab=versions
- 第三方补充（E4，待复核）：https://geekflare.com/open-source/langgraph/ 、https://pythondatabench.com/article/langgraph-python-stateful-agents-checkpointing-2026 、https://mer.vin/2026/06/langgraph-1-2-stateful-agent-orchestration-with-graphs-checkpoints-and-cli-deploy/

**CrewAI**
- https://docs.crewai.com/edge/en/concepts/checkpointing
- https://docs.crewai.com/en/concepts/flows.md
- https://docs.crewai.com/edge/en/learn/human-feedback-in-flows
- https://docs.crewai.com/v1.15.10/en/installation
- https://docs.crewai.com/v1.15.51/en/changelog
- https://pypi.org/project/crewai/1.15.52.dev20261212/
- http://raw.githubusercontent.com/crewAIInc/crewAI/main/lib/crewai/pyproject.toml
- 第三方补充（E4）：https://agentindex.app/en/tool/crewai-framework/

**Microsoft AutoGen / Microsoft Agent Framework**
- https://learn.microsoft.com/en-us/agent-framework/migration-guide/from-autogen/
- http://microsoft.github.io/Microsoft-AI-Decision-Framework/docs/glossary
- https://devblogs.microsoft.com/agent-framework/microsoft-agent-framework-repository-update/
- https://learn.microsoft.com/ka-ge/agent-framework/overview/
- https://learn.microsoft.com/en-za/agent-framework/workflows/checkpoints
- http://microsoft.github.io/agent-resources/develop-agents/
- 第三方补充（E4）：https://www.langchain.com/resources/langchain-vs-autogen 、https://aiwiki.ai/wiki/microsoft_agent_framework 、https://www.langchain.com/resources/ai-agent-frameworks

**OpenAI Agents SDK**
- https://pypi.org/project/openai-agents/
- https://pypi.org/project/openai-agents/0.8.4/
- https://pypi.org/project/openai-agents/0.6.9/
- https://openai.github.io/openai-agents-python/running_agents/
- https://openai.github.io/openai-agents-python/tracing/
- https://openai.github.io/openai-agents-python/zh/handoffs/
- https://openai.github.io/openai-agents-js/guides/agents/
- 第三方补充（E4）：https://aiwiki.ai/wiki/openai_agents_sdk 、https://alicelabs.ai/en/insights/openai-agents-sdk-guide-2026

**MCP / A2A**
- https://modelcontextprotocol.io/docs/draft/learn/versioning
- https://modelcontextprotocol.io/specification/2026-07-28/index
- https://blog.modelcontextprotocol.io/posts/2026-07-28/
- https://a2a-protocol.org/latest/specification/
- https://agent2agent.info/docs/faq/
- https://a2a-protocol.org/latest/blog/2026/08/27/a-new-chapter-for-a2a-joining-the-agentic-ai-foundation/
- https://www.linuxfoundation.org/press/a2a-protocol-surpasses-150-organizations-lands-in-major-cloud-platforms-and-sees-enterprise-production-use-in-first-year

**Mastra / Temporal**
- https://mastra.ai/articles/ai-agent-orchestration
- https://mastra.ai/blog/announcing-mastra-1
- https://www.npmjs.com/package/@mastra/core?ref=mcp.bar
- https://mastra.ai/articles/mastra-vs-flue
- https://temporal.io/llm-info
- https://temporal.io/?utmsource=slatehq.com
- https://pyrana.ai/compare/pyrana-and-temporal

---

*报告完。本轮仅调查与评估，未修改现有代码/配置/依赖，未重启生产服务，未开始 V3.0 实施；请用户与 ChatGPT 审查后再决定下一阶段。*