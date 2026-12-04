# 同类开源项目调研（agent-collab 参考）

> 调研时间：2026-12-04
> 目的：本插件暂停开发，先横向比对同类实现，判断哪些设计该抄、哪些路走错了。
> 方法：GitHub 仓库检索 + 直接读取根目录结构与关键源码文件（`get_file_contents`），规模数据取自检索接口返回的 `stargazers_count`，非估算。
> 结论口径：只写实际读到的实现，不写"通常认为"。

---

## 0. 先说我方要对比的是什么

本插件的形状，用五个维度描述，后面所有对比都按这五条打分：

| 维度 | 我方现状 |
|---|---|
| **A 异构执行体** | 4 个成员混用：2 个 mock、豆包（CDP 驱动桌面 GUI）、WorkBuddy（CDP 驱动桌面 GUI）；另有一条未启用的 CLI 子进程路线 |
| **B 能力路由** | 三因子加权：`fit×0.6 + availability×0.25 + cost×0.15`，能力值是配置里手填的 0~1 常数 |
| **C 产物验收** | 任务自带 `outputPath` + `acceptance`（minBytes / mustContain / mustMatch），由 verifier 机器判定 |
| **D 人工批准** | 不可逆动作落成待办记录，带 `sha256(taskId\|title\|brief\|outputPath\|permission)` 前 16 位指纹，批准后才执行 |
| **E 状态与恢复** | 进程内状态 + `ledger.jsonl` 逐条落盘；重启内存状态清零，无运行中挂起能力 |

---

## 1. 八个主参考

### 1.1 omnigent — 多 harness 编排，结构上最像我方

- **仓库**：https://github.com/omnigent-ai/omnigent
- **规模**：Python，11.7k stars，2026-06 创建
- **定位**：meta-harness。用一句话概括就是"换执行体不用重写上层"——Claude Code、Codex、Cursor、Pi、自定义 agent 都能挂上来，统一策略、沙箱与协作。

**整体架构**

一个常驻 runner/server（提供 `openapi.json` 描述的 HTTP API）+ 每个 harness 一个适配器 + web 前端 + 编辑器集成。仓库是 Python 与 Node 双栈 monorepo：根目录同时有 `pyproject.toml`、`uv.lock`、`package.json`、`pnpm-workspace.yaml`，另有 `buf.yaml`（protobuf）、`justfile`（任务）、`specs/` 与 `designs/`（规格先行）、`feature-map/`。

**核心功能实现方式**（这部分最值得看）

`omnigent/harnesses/` 每个执行体一个模块，能力不是散在 `if harness == "x"` 分支里，而是集中声明成冻结 dataclass：

```python
@dataclass(frozen=True)
class HarnessCapabilities:
    integration_mode: IntegrationMode   # sdk-in-process / cli-subprocess / acp-subprocess / native-tui / native-server
    elicitation: Elicitation            # none / hook / jsonrpc / approval-mirror / sse-permission
    resume: Resume                      # none / warm-reattach / cold-only
    effort: EffortFamily                # anthropic / openai / gemini / copilot / pi / codex-native
    model_family: ModelFamily
    auth: AuthModel
    subagents: bool
    interrupt: bool
    streaming: bool
    ...
```

两个细节特别值得抄：

1. **"声明"与"实测"分离**。`interrupt`、`streaming` 是声明值，但注释明写：这是 declared claim，由 harness bench 的探针实测校验，**漂移时告警**。也就是说不相信配置里的自我声明。
2. **不可用原因是枚举，不是字符串**。`harness_availability.py` 定义了 `binary-missing / cli-unresponsive / needs-auth / version-too-low / tmux-unavailable` 五种，类型是三态 `True | False | "reason"`，并且区分 **advisory**（`needs-auth`、`cli-unresponsive` 只提示，仍允许尝试启动）与 **blocking**。

**依赖与工具选型**：Python + uv；前端 pnpm/Node；protobuf；效果型 RPC 契约放在 `contracts/`。

**优点**：多执行体抽象做得最完整；能力/可用性建模是"声明 + 实测"，工程上靠得住；有 `specs/`、`feature-map/` 这种规格先行习惯，改动前先写规格。

**缺点**：体量过大，`omnigent/` 一个目录上百个模块，且大量 `_startup_profile.py`、`_env_compat.py`、`_platform.py` 这种补丁式命名，说明历史包袱重；双栈依赖，对单机轻量工具是负担。

---

### 1.2 Tokonomy — 命题与我方几乎完全重合

- **仓库**：https://github.com/DASaBeR/Tokonomy
- **规模**：C# / .NET 10，4 stars，pre-alpha
- **一句话**："A strong AI plans. A cheaper AI builds. Automatic checks decide what is accepted."

这条 README 的开头，几乎就是我方那句"便宜的干粗活、贵的干细活"的英文版。而且它把自己定位成"检验假设"，不是"宣称结论"。

**整体架构**

单体 CLI，四段流水：`PLAN → BUILD → PROVE → KEEP`。architect（强模型）读仓库产蓝图 → worker（便宜模型）按 unit 实现 → 确定性门禁判定 → 每 unit 一次 commit 落到 `tokonomy/<run-id>` 分支 → 账本记录。

**核心功能实现方式**

- 三个模式：`solo`（强模型全干）、`review`（默认，非阻塞评论 + 收尾修 bug）、`supervise`（提交前阻塞审查 + 拆分超大 unit + architect takeover）。
- **门禁**：`gate_execution` 必须显式声明，**无默认值、无回退**；跑在 Docker/Podman 容器或 Windows Sandbox，默认无网络、不挂宿主目录。
- **铁律**："A review can never override a failing gate."——审查意见永远不能推翻失败的门禁。
- **人工介入**：`tokonomy decide` 查看/应答 pending decisions，规则化 supervisor 决定何时必须问人。
- **恢复**：`tokonomy run --resume <run-id>` 从最后一个已验证 commit 继续，已完成的不重做不重计费。
- **成本**：`ledger.db` 记录每次调用、token、按用途分层的花费；主指标是 **cost per successful task**，明写"a cheap run that fails is not a saving"。

**依赖与工具选型**：.NET 10 单文件二进制；git；Docker/Podman 或 Windows Sandbox；可选 Python（用于让强模型写验收测试）。配置 `policy.yaml` / `executors.yaml` / `prices.yaml`，**未知键直接报错并带行号**。

**优点**

1. 唯一一个把"每个**成功**任务的成本"当主指标、并公开基准的。它甚至公布了自己结果混杂的部分（"Early results are small and mixed"），这种诚实度在同类里罕见。
2. 门禁地位高于任何模型意见，写在设计原则里。
3. 有对照实验臂：`--arms solo,review,supervise,direct,cheap-alone`。**这正是我方最缺的东西**——我方连"路由是否真的择优"都没验证过。

**缺点**：只覆盖代码类任务（门禁是 build/lint/test）；强耦合 git 与分支；pre-alpha，4 star，样本极小；README 自陈基准不具结论性。

---

### 1.3 RouteLLM — 路由这件事的学术做法

- **仓库**：https://github.com/lm-sys/RouteLLM
- **规模**：Python，5.7k stars

**整体架构**：`routellm/` 一个包 + 一个 OpenAI 兼容服务端。核心是"强/弱二选一"，不是多臂择优。

**核心功能实现方式**

`routers/` 下四种路由器：

| 路由器 | 原理 |
|---|---|
| `similarity_weighted` | 用 embedding 算"这个问题更像哪类"，按相似样本的胜率加权 |
| `matrix_factorization` | 矩阵分解，学模型×问题的潜在偏好 |
| `causal_llm` | BERT 分类器直接判"弱模型够不够" |
| `routers.py` | 基类与统一接口 |

关键在于 `calibrate_threshold.py`：**阈值不是拍的，是按"达到目标质量水平"反解出来的**。`evals/` 里有完整评测。

**依赖**：torch、transformers、sentence-transformers、FastAPI/uvicorn——重。

**优点**：路由决策有数据支撑，阈值可校准；单次前向，延迟低；有评测闭环。

**缺点**：只管"选哪个模型"，不管执行体差异（GUI/CLI）、不管产物验收、不管人工批准；需要标注或训练数据，冷启动成本高。

---

### 1.4 humanlayer — 每台机器一个 daemon + 中心化操控

- **仓库**：https://github.com/humanlayer/humanlayer
- **规模**：TypeScript，13.0k stars

**先纠正一个可能的误解**：它已经不是当年那个"审批 SDK"了。现在是一整套产品：per-host daemon 跑 agent 会话（Claude Code / Codex / OpenCode / Pi），桌面端（Electron + Tauri）、Web 端、oRPC + Hono API，Postgres 经 Electric 同步到客户端。

**整体架构**

Turborepo + Bun monorepo。`apps/riptide-daemon`（宿主上的守护进程）、`apps/riptide-api`、`apps/riptide-ui`、`apps/riptide-claude-code-plugin`（把本地 CLI 会话镜像回平台）、`packages/session-sdk-*`（base / auth / sessions / tools / diffs / artifacts）、`contracts/`（oRPC 与 Effect RPC 契约）。

**核心功能实现方式**：**每台机器一个 daemon 承接会话，中心侧只做任务派发与状态同步**。本地 CLI 的会话通过插件镜像到平台，人从任意设备介入。

**优点**：这个"daemon + 中心"的形态，正是我方"本机多成员 + 单控制器"的工业级版本；会话 / 产物 / diff / 工具被拆成独立 SDK 包，边界清楚。

**缺点**：定位已转向团队协作平台，要 Postgres + Docker，自托管成本高；对一个单机插件来说过重。

---

### 1.5 browser-use — GUI 驱动这一层做得最成熟

- **仓库**：https://github.com/browser-use/browser-use
- **规模**：Python，122.7k stars（本次调研中最大）
- **版本口径**：以下按 v1.0.11 的 `pyproject.toml` 与源码读，与 0.x 时代差异很大——0.x 是 Playwright 系，1.0 已改成"裸 CDP + 常驻 Python REPL"。

**整体架构**

`browser_use/` 下 `agent/`（决策循环，基于 Pydantic AI）、`browser/`（只有 `browser.py` / `local.py` 薄薄两层）、`ax.py`（无障碍树抽取与动作原语，**核心**）、`tools.py`、`llm/`、`mcp/`、`skills/`、`cli.py`。底层不是 Playwright，而是 `browser-harness==0.1.14`——一个常驻的 CDP daemon。

依赖清单很能说明取舍：`pydantic-ai-slim`（agent loop）、`browser-harness`（CDP daemon，附带 `cdp-use` / `fetch-use`）、`genai-prices`（**每次运行的成本**）、`pillow`（截图缩放）、`mcp`。**没有 playwright**。

**核心功能实现方式**（三处最值得抄）

1. **元素标识用可访问性树的 backendNodeId，不用 CSS 选择器。**
   `ax.py` 的 `state()` 把整页打成有序清单：`[id] role "name" = value` 加状态（checked / expanded / disabled / focused），新出现的 id 前面标 `*`。id 就是 Chrome 的 `backendNodeId`，在 `bu.*` 和任何 CDP DOM 命令里都通用。

2. **等待是事件式的，没有固定 sleep。**
   `settle()` 的判定条件是：文档已解析、没有新起的在途请求（超过 1.5 秒的视为长轮询/埋点）、**DOM 在 `quiet_ms` 内无变更**。上面还挂了 `MutationObserver` 与 `input/change` 监听，把同源 iframe 也算进页面。源码注释里直接写着"Never add blind sleeps"。这恰好是我方"等 800ms / 轮询 3s"的反面。

3. **动作前有前置校验，失败给精确原因。**
   `POINT_JS` 在点击前逐条检查：目标已脱离文档、`disabled` / 在 `inert` 容器内、不可见、坐标在视口外、**中心点被其他元素遮挡**。命中就抛具体原因，例如 `Target covered by [n] role "xxx"; nothing was clicked`。点完还会回报三种结果之一：`navigated to <url>` / `page changed` / `no change`。

另外两个细节：`alert/confirm` 类弹窗由后台线程自动接受并打印文本，避免阻塞后续 CDP 调用；密码框的值在动作行里以 `<N characters, hidden>` 呈现，不进日志。

**优点**：GUI 驱动这层工程化程度最高——元素定位、等待、动作校验、结果判定四件事都有明确实现，而不是靠经验值。与我方用的是同一套底层手段（CDP），但成熟度差一个量级。

**缺点**：只面向浏览器页面，不面向桌面 Electron 应用（我方驱动的是 WorkBuddy 桌面端，AX 树里没有浏览器的 `accessibility` 域那套现成支持，要自己接 `Accessibility.getFullAXTree` 或退化为 DOM 属性匹配）；单 agent，无多成员路由与产物验收。

---

### 1.6 crewAI — 角色制多智能体

- **仓库**：https://github.com/crewAIInc/crewAI
- **规模**：Python，61.5k stars

**整体架构**：四层抽象 —— `Agent`（role / goal / backstory）、`Task`、`Crew`、`Process`（`sequential` / `hierarchical`）；另有 Flows 做事件驱动编排。仓库按包拆：`lib/crewai`、`crewai-core`、`crewai-tools`、`crewai-files`、`cli`、`devtools`。

**核心功能实现方式**：hierarchical 模式下由 manager agent 派活给成员，成员通过工具委派（delegation）。pydantic 建模，litellm 接多家 provider。

**优点**：角色/任务/流程三层很好理解，hierarchical 天然表达"经理派活"；provider 与工具生态成熟。

**缺点**（与我方的关键差异）：成员是**同构**的——都是一个 LLM 套不同 prompt，不存在"GUI 成员 vs CLI 成员"这种异构性；完成与否靠 agent 自述，**没有产物级机器验收**；路由不是成本择优（有 rpm 限流，但不是"便宜的先上"）。

---

### 1.7 langgraph — 可暂停 / 可恢复 / 可重放

- **仓库**：https://github.com/langchain-ai/langgraph
- **规模**：Python（另有 JS SDK），45.8k stars

**整体架构**：`StateGraph`（节点 / 边 / 条件边）+ checkpointer 持久化 + 人类介入中断。仓库按包拆：`libs/langgraph`（核心）、`libs/checkpoint`、`checkpoint-sqlite`、`checkpoint-postgres`、`checkpoint-conformance`（一致性测试）、`libs/prebuilt`、`libs/cli`、`sdk-py` / `sdk-js`。

**核心功能实现方式**：`interrupt()` 在图里挂起，状态写进 checkpointer，恢复时用 `Command(resume=...)` 接着跑；因为状态全量持久化，可以时间旅行重放。

**优点**：**"挂起—恢复—重放"这一套做得最扎实**，恰好是我方 `approvals` + `resume` 想做但没做完整的事。我方现在靠 `ledger.jsonl` 重放，缺"运行中挂起"。

**缺点**：它是编排原语，不管成员怎么驱动、产物怎么验；成本路由得自己写；图式建模有学习曲线。

---

### 1.8 MetaGPT — SOP 与产物先行

- **仓库**：https://github.com/FoundationAgents/MetaGPT
- **规模**：Python，71.6k stars

**整体架构**：把"软件公司"编码成 SOP：`Role`（产品经理 / 架构师 / 工程师 / QA）+ `Action` + 共享 message pool（发布订阅）+ `Environment`。模块：`roles/`、`actions/`、`environment/`、`memory/`、`team.py`、`software_company.py`、`strategy/`、`prompts/`。

**核心功能实现方式**：角色按 SOP 顺序产出文档与代码（PRD → 设计 → API → 实现），产物落地成文件，角色间通过 message pool 解耦。

**优点**：**产物先行**——先出 PRD 和设计，再写代码。这与我方"任务必须带 outputPath、必须落盘才算数"同源。`strategy/` 里也有成本控制的尝试。

**缺点**：角色仍是同构 LLM；流程硬编码成软件开发；验收靠角色自检（review），不是机器验证；无外部 GUI 执行体。

---

## 2. 三个次要参考

| 仓库 | 规模 | 值得看的一点 |
|---|---|---|
| [openai/swarm](https://github.com/openai/swarm) | Python，22.2k | **handoff 作为一等公民**的最小实现：一个函数返回另一个 Agent 即完成移交，无状态。我方 router "换个成员继续"可以借这个语义。官方自己标注 educational，不宜用于生产 |
| [modu-ai/moai-adk](https://github.com/modu-ai/moai-adk) | Go，1.3k | 单二进制、零依赖承载"SPEC 驱动 + TRUST 5 质量闸 + 模型/effort 路由 + 多 LLM 成本控制"。形态与我方"零依赖单机工具"最接近 |
| [humanlayer/12-factor-agents](https://github.com/humanlayer/12-factor-agents) | TypeScript，27.6k | 方法论清单，可当设计审查表用：掌控自己的控制流、掌控上下文窗口、支持暂停恢复、用工具调用与人接触 |

---

## 3. 横向对比

按开头的五个维度打分。● 完整实现，◐ 部分实现，○ 没有。

| 项目 | A 异构执行体 | B 能力路由 | C 产物验收 | D 人工批准 | E 状态与恢复 |
|---|---|---|---|---|---|
| **agent-collab（我方）** | ● GUI + CLI + mock 混用 | ◐ 加权打分，但能力值是手填常数 | ● 路径 + 字节 + 关键词 + 正则 | ● 带 sha256 指纹 | ◐ 只能重放，不能挂起 |
| omnigent | ● 5 种集成模式 | ◐ 有 `routing_key` / `smart_routing`，能力是声明式 | ○ 无产物契约 | ◐ elicitation 通道，偏交互审批 | ● 会话恢复 + 重连 |
| Tokonomy | ◐ 只接编码 CLI | ● 强弱分工明确 | ● 确定性门禁（build/lint/test） | ● pending decisions | ● run --resume |
| RouteLLM | ○ 只有模型 | ● 阈值可校准 | ○ | ○ | ○ |
| humanlayer | ● 多 CLI + daemon | ○ | ◐ 有 artifacts 包 | ● 核心卖点 | ● 会话持久化 |
| browser-use | ◐ 只浏览器 | ○ | ○ | ○ | ◐ 会话/云端 |
| crewAI | ○ 同构 LLM | ○ | ○ | ◐ human_input 工具 | ◐ 有 memory |
| langgraph | ○ 编排原语 | ○ | ○ | ● interrupt | ● checkpointer |
| MetaGPT | ○ 同构 LLM | ○ | ◐ 产物文档化 | ○ | ○ |

**一张表说清的结论**：没有任何一个项目在五个维度上同时接近我方。最接近的两个是**结构上**（omnigent）和**命题上**（Tokonomy），但一个缺产物验收，一个缺异构执行体。

---

## 4. 可借鉴的设计（按我方改造价值排序）

### 4.1 能力值必须"声明 + 探针实测"，不能手填（来自 omnigent）

我方 `config/collab.json` 里 `capabilities: { "file-write": 0.95 }` 是人拍的数字，没有任何东西校验它。omnigent 的做法是：声明归声明，另有一个 bench 探针实测，**漂移就告警**。

**改造**：给每个 driver 加一个 `probe()`，用最小任务实测核心能力（能否写入指定路径、能否执行命令），把实测值与声明值一起存，偏差超阈值就降级该成员。

### 4.2 不可用原因要枚举化、区分 advisory 与 blocking（来自 omnigent）

我方 `health()` 返回 `{ok, detail}`，`detail` 是自由文本，路由只能看 `ok` 布尔。omnigent 把它拆成五种原因 + 三态，并区分"仅提示"（凭据缺失但仍可能启动）与"真阻塞"。

**改造**：`health()` 返回枚举原因（`binary-missing` / `port-closed` / `needs-auth` / `ui-drift` / `session-locked`），路由据此决定是淘汰还是降权。特别是 `session-locked`——正好能表达我方 R13 那条"界面被用户切走"的状态。

### 4.3 主指标应是"每个成功任务的成本"，不是单价（来自 Tokonomy）

我现在只做了权重里一个 `cost` 系数，没有任何**实测成本账本**。Tokonomy 明确写了"a cheap run that fails is not a saving"，并真的记账。

**改造**：ledger 里加 `cost` 字段（成员单价 × 实际耗时/调用数），验收通过时记账、失败时也记账，最后能算 `总花费 / 通过任务数`。**没有这个数，"便宜的干粗活"就永远只是一句口号。**

### 4.4 门禁地位高于任何意见（来自 Tokonomy）

它写死了"A review can never override a failing gate"。我方虽有 verifier，但批准闸门是"人说了算"——人批准后即使产物不合格也会执行。

**改造**：明确两级——机器验收不可被人覆盖；人工批准只决定"要不要执行"，不能决定"是否算通过"。

### 4.5 阈值要校准，不是拍权重（来自 RouteLLM）

我方 `fit .6 / availability .25 / cost .15` 是拍的，且从未校准。RouteLLM 用 `calibrate_threshold.py` 按目标质量反解阈值。

**改造**：先攒一批"任务 → 哪个成员真的做成了"的观测，再反解权重，而不是反过来。

### 4.6 用 checkpointer 换掉"重放式恢复"（来自 langgraph）

我方 `resume` 是读 `ledger.jsonl` 重新推演，能恢复"派到哪一步"，不能恢复"运行中的上下文"。langgraph 是状态全量持久化 + `interrupt()` 挂起 + `Command(resume=)` 续跑。

**改造**：会话状态整体落盘（不是只追加事件），批准闸门用挂起点实现，而不是"标记 pending 再重新扫描"。

### 4.7 元素标识改用可访问性树，等待改成事件式（来自 browser-use）

我方 driver 的脆弱性都来自这一点：整页 `querySelector` 一个选择器就点，动完固定 sleep 一段再看。结果就是本轮反复出现的三个现象——界面一重挂载就失配、发送按钮 disabled 时"点到但没发"、占位文案被当作用户输入。

browser-use v1.0 的三条做法可以直接搬：

1. 元素用 `backendNodeId` 标识（`Accessibility.getFullAXTree` 一次取全树），动作针对 id 而不是选择器；
2. 等待改成"文档就绪 + 无在途请求 + DOM 静默 N 毫秒"，不用固定 sleep；
3. 动作前校验 `disabled` / 隐藏 / 被遮挡 / 出视口，失败给具体原因，而不是返回 `ok: true` 了事。

**改造**：给 CDP 驱动层加 `snapshot()`（AX 树 → 元素清单）与 `act(id, kind)`；`#waitComposer` 这类轮询全部换成 `settle()`；`clickByLabel` 增加遮挡与禁用判断，失败要报原因。

### 4.8 单一策略文件 + 未知键报错（来自 Tokonomy）

我方 `config/collab.json` 有大量 `$comment`，但没有 schema 校验，键名写错不会报错，只会静默忽略（`enabled: false` 也是静默跳过——上一手就踩过这个坑）。

**改造**：加 schema 校验，未知键直接报错带行号；`enabled: false` 在 `drivers` 输出里显式标注"已禁用"。

---

## 5. 与当前需求的差异点

### 5.1 我方独有、调研中没找到等价物的

1. **把已存在的商业桌面应用当执行体。** WorkBuddy、豆包都是有登录态、有配额的成品软件，我方通过 CDP 附着、复用其登录态，**不需要任何 API Key**。所有候选里：browser-use 驱动的是浏览器页面，不是桌面应用；omnigent 驱动的是 CLI 子进程；没有一个在做"附着到别人已经登录的 GUI 上抢它的活干"。这一条是我方真正的差异化，也是最脆弱的一环（共享界面、选择器易碎）。
2. **产物路径 + 验收条件写进任务契约，并由外部 verifier 判定。** Tokonomy 有门禁但只针对代码（build/lint/test）；crewAI / MetaGPT 的验收仍是 agent 自述。我方是"任何产物都能验"（字节数、关键词、正则）。
3. **批准指纹。** `sha256(taskId|title|brief|outputPath|permission)` 前 16 位，防止"批准的是 A、执行的是 B"。同类里没看到等价物——Tokonomy 的 pending decisions 也没有内容指纹。

### 5.2 别人有、我方缺的

| 缺什么 | 谁做到了 | 后果 |
|---|---|---|
| 能力值的实测校验 | omnigent | 路由依据不可信，择优可能是错觉 |
| 成本账本 | Tokonomy | "省钱"无法证明 |
| 运行中挂起 | langgraph | 批准闸门只能"事后补"，不能"跑到一半停下等" |
| 状态持久化 | langgraph / humanlayer | 重启即丢，长任务不可靠 |
| 元素定位与等待 | browser-use（AX 树 id + 事件式 settle） | 界面一改就碎；固定 sleep 既慢又不可靠 |
| 配置 schema 校验 | Tokonomy | 写错键静默失效 |

### 5.3 定位差异

多数同类是**库或框架**（crewAI、langgraph、RouteLLM、swarm），要求你把业务代码写进它的抽象里。我方是**单机控台 + 宿主插件**：独立目录、独立进程，可脱离宿主单跑，零运行时依赖。这个形态取舍是对的——调研对象里只有 moai-adk 走类似路线（单二进制），而它不做 GUI 附着。

---

## 6. 结论

1. **架构方向没错，且比多数同类更"务实"**：异构执行体 + 产物验收 + 批准指纹这三件，在调研范围内没有并存的第二个。
2. **最该立刻补的是"可证伪性"**：能力值实测、成本账本、路由校准。Tokonomy 的 README 就是最好的镜子——它敢公开"结果混杂"，因为它有账本和对照臂。我方现在连"便宜的干粗活"是否成立都拿不出数据。
3. **最该改的技术债是 GUI 驱动方式**：`querySelector` + 固定 sleep，是这一轮反复失败的根因。browser-use v1.0 的"AX 树 id 定位 + 事件式 settle + 动作前置校验"是成熟解法，而且它用的底层手段和我方一样是 CDP，迁移成本不高。
4. **最不该抄的是体量**：omnigent 与 humanlayer 的能力模型很好，但它们的 monorepo 体量对一个单机插件是灾难。**抄它们的建模方式，不抄它们的工程规模。**
5. 若要重启开发，建议顺序：元素索引驱动 → 健康状态枚举化 → 成本账本 → 路由校准 → 挂起式批准。前两步解决"能不能稳定跑"，后三步解决"跑得好不好能不能证明"。

---

## 附：本次调研的检索口径

- 检索式包括：`multi-agent orchestration framework`、`LLM router cost quality`、`A2A protocol`、`human in the loop approval`、`browser use computer use GUI agent`、`RouteLLM`、以及按名精确检索 `crewAI` / `langgraph` / `MetaGPT` / `browser-use` / `humanlayer`。
- 规模数据取自 `search_repositories` 返回的 `stargazers_count`（2026-12-04 当日）。
- 架构与实现描述依据：根目录与子目录列表（`get_file_contents`）+ 实际读取的关键源码（`harness_capabilities.py`、`harness_availability.py`、Tokonomy README、humanlayer README）。
- 未逐行阅读的项目（crewAI、langgraph、MetaGPT、swarm）仅按目录结构与公开架构描述归类，涉及实现细节的判断均标注为"结构性"而非"实现级"。
