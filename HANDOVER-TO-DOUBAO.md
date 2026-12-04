# agent-collab 交接说明（致豆包）

> 写于 2026-12-04 14:42。上一手维护者在这里停下，剩余工作全部交给你。
> 本文件是**执行指令**，不是介绍。看完第 1、2 节就能开始干活；第 6 节是禁区，动之前必读。

---

## 0. 口径决策（2026-12-04 用户拍板，覆盖旧口径）

- **恢复工程化**。PEER-RESEARCH 第 4 行「暂停开发先横向比对」口径作废（调研已交付）；执行顺序见 `docs/REVIEW-RESPONSE-20261204.md` §4。
- **对照实验（同一任务派两个真成员）先不跑**。用户 2026-12-04 拍板暂缓；将来跑时按评审 §3.1 设计（只读、对真值机器验收），控制脚本必须后台跑（豆包臂会向当前豆包会话注入消息）。
- **P0-B 结论口径**：链路 + 配置择优已验证（3/4 成员为 mock）；稳态「便宜干粗活」有实测反例（公平性因子压过成本因子），权重三选项待拍板，见 `docs/P0B-VERIFICATION.md` §3.1。
- **评审落地第一批已完成**（提交见 git log）：config schema 校验带行号、`drivers` 显式打印禁用/跳过与 `[模拟]` 标签、成本账本三字段（proxy 口径）、README 形态级限制、批准不能覆盖验收的回归测试。驱动层动作前校验 + settle 为下一批。
- **入口缺口已关闭 + 单文件分发已落地**（2026-12-04 第二批）：`cli run <tasks.json>` 派自定义任务（17 项测试）；P1-A 三处硬编码路径全部 env 化（`WORKBUDDY_CLI_PATH` / `DSH_DEBATE_PLUGIN`，另加 `AGENT_COLLAB_CONFIG` / `AGENT_COLLAB_SESSIONS`）；资产内嵌 + core 缺失退化（`fallback:'builtin-mock'`）；产物 `agent-collab.single.mjs`（`npm run build:single` / `smoke:single`）。全套 337 项在「env 指向别处」与默认环境双模式全绿。

---

## 1. 你接手时系统的真实状态

一句话：**链路已全部打通，4 个真实/模拟成员均可用，剩下的是工程化收尾和一条从未验证过的核心命题。**

| 项 | 事实 |
|---|---|
| 项目根目录 | `C:\Users\Lenovo\.dsh\agent-collab` |
| 运行时 | Node v22.22.2（要求 `>=22`），**零运行时依赖**，无 `node_modules` |
| 版本控制 | git 已初始化，7 笔提交，HEAD = `bc19814`，50 个跟踪文件 |
| 测试 | `npm test` → 6 个文件 / **277 项** / 全绿（exit 0） |
| 可用成员 | **4 个**：`mock-planner`、`mock-writer`、`doubao`（真 GUI）、`workbuddy-ui`（真 GUI） |
| 未启用成员 | `workbuddy`（CLI 凭据路线，`enabled: false`，已搁置，见 §5） |
| 外部端口 | `9222` 豆包 CDP、`9223` WorkBuddy CDP —— **两者都在监听** |
| 讨论环节 | 恒为 `mock: true`（`src/debateBridge.mjs:79`）——**讨论结论不来自任何真实模型** |
| 面板 | 未常驻（`cli.mjs panel` 是前台阻塞进程），端口配置 7788 |

**别重做的事**（已经做完且验证过，重做只会浪费时间）：

- 不要重跑 T1（豆包回归）——14:01 已完成，真实产物 706B。
- 不要重跑 T3（WorkBuddy CDP 校准）——14:36 已完成，真实产物 1850B，全自动 38 秒。
- **不要再尝试让 WorkBuddy CLI 扫码登录**，也不要再向用户索要 API Key。该账号非标准版，取不到 Key；该安装包只有 lite 构建，没有 TUI、没有 `login` 子命令。这两条路都已证伪。

---

## 2. 60 秒上手

```bash
cd C:\Users\Lenovo\.dsh\agent-collab

npm test                      # 期望：277 项全绿，exit 0
node src/cli.mjs drivers      # 期望：4 个成员全部 ✓ 探活通过

# 真机派单验证（有真实副作用：会在 WorkBuddy 里新建会话、消耗额度）
node scripts/_wb-once.mjs
# 期望：38~60 秒内输出「最终: {"status":"done"...产物已落盘（xxxx 字节）」
# 全过程写 wb-once.log，截图在 .driver-shots/
```

如果 `drivers` 里 `workbuddy-ui` 探活失败，先查 `9223`：

```bash
curl -s --max-time 4 http://127.0.0.1:9223/json/version
```

不通就双击（或让用户双击）`wb-restart-with-cdp.cmd`。**这一步必须由人来做**：WorkBuddy 有单实例锁，托盘没真正退出时新参数会被静默丢弃；该脚本会先确认进程退干净、带 `--remote-debugging-port=9223` 重启、自检端口，结果写 `wb-restart.log`。

---

## 3. 架构与代码地图（只列你要改的）

```
src/
  cli.mjs                     CLI 入口，10 个子命令：drivers route discuss mock approvals resume approve reject panel demo
  controller/CollabController.mjs   编排：讨论→计划→派单→验收→批准→续跑
  controller/router.mjs      三因子打分（`rankCandidates`，第 159 行）：fit×0.6 + availability×0.25 + cost×0.15
  drivers/
    factory.mjs              成员注册表；enabled:false 会被静默跳过（不报错，易误判为"成员不存在"）
    WorkBuddyDriver.mjs      ★ WorkBuddy（CDP 点界面），今日改动集中在这里
    WorkBuddyCliDriver.mjs   WorkBuddy（CLI 子进程），已搁置
    DoubaoDriver.mjs         豆包（CDP 点界面）
    cdp.mjs                  CDP 客户端：insertTextInto / pressKey / clickByLabel / captureScreenshot
    driverUtils.mjs          buildPrompt / inspectArtifact / isWorking / isDone / checkSelectors
    workbuddy-selectors.json ★ WorkBuddy 选择器 + `_status` 校准闸门
  notify/channels.mjs        json / console / wecom 三个通道，企微默认关闭
  panel/server.mjs + index.html   零依赖面板，7 个接口，可一键批准
config/collab.json           ★ 成员、成本、能力等级、路由权重、通知通道
tests/                       6 个文件 277 项
scripts/_wb-once.mjs         ★ WorkBuddy 真机派单验证（今日新增）
scripts/probe-ui.mjs         通用 Electron CDP 探测器，输出建议选择器
wb-restart-with-cdp.cmd      ★ 带调试端口重启 + 自检
HANDOVER.md                  上一手写的完整进度报告（含 14 条风险清单，可当背景资料）
```

**改动前必读的两个文件**：`config/collab.json` 的 `$comment`（写清了每个成员的启用条件和坑）、`src/drivers/workbuddy-selectors.json` 的 `_evidence`（写清了每个选择器为什么这么取，别凭直觉改）。

---

## 4. 待办（按优先级，每条都有验收标准）

### P0-A：给 WorkBuddy driver 加「会话锁定」校验

**为什么必须先做**：这是 CDP 路线能否用于自动化的前提，不是优化项。

WorkBuddy 的 CDP 目标列表**只有 1 条** `renderer/index.html`——所有会话共用一个渲染进程，切换会话是前端路由。所以 `readResult` 读到的永远是「当前屏幕上显示的会话」。用户一旦切回自己的对话，driver 就会把别人的会话当成任务结果。

**动作**：`assign()` 成功后记录该会话的稳定标识（建议用会话标题 + 首条消息的哈希，或页面 URL 上的会话参数），每次 `readResult()` 先比对；不一致就返回明确的 `failed`（例如 `message: '会话已被切换，无法读取任务结果'`），**不要静默读错**。

**验收**：派单后手动切到另一个会话，`readResult` 必须在一次轮询内返回该失败态，而不是继续报 `running` 或误报 `done`。

**状态（2026-12-04 豆包）：已完成，真机验收通过。**
- 实现：URL 无会话 ID，改用一次性跟踪码（`wb-xxxxxxxx` 追加在指令末尾）作锁指纹；`assign` 布防、`readResult` 每轮先比对（confirmed 后消失→显式 `failed` + `sessionSwitched:true`；未确认过消失→`unknown` 防渲染延迟误判）、`abort` 锁感知（切走后绝不点停止）。导出纯函数 `sessionLockVerdict`，构造器 `spec.connect` 测试接缝。
- 测试：`tests/workbuddy-driver.mjs` 43 项（含 17 项假 CDP 锁断言），全套 294 绿（`npm test`，注意不是 `node --test tests/`）。
- 真机：`scripts/_wb-lock-test.mjs` exit 0——派单→切会话→一次轮询内 `failed/sessionSwitched:true`→还原界面。证据：`wb-lock-test.log`、`.driver-shots/lock-02-switched.png`、`lock-03-restored.png`。
- 首跑失败根因（已修）：WorkBuddy 把旧会话壳以 opacity:0 留在 DOM，标题节点有真实坐标且文档序靠前，侧栏点击命中隐藏节点导致未导航。修复=点击候选加 `checkVisibility({checkOpacity:true})` + 侧栏区域过滤，并等跟踪码离开页面后再验锁。**隐藏壳不泄漏进 `innerText`**（已实证），故跟踪码锁机制本身成立。
- 提交：代码与单测在 `5ed25c9`（上一手维护者混入其 docs 提交），验收脚本修复在 `1cff2bc`。

### P0-B：跑通「便宜的干粗活、贵的干细活」——本项目核心命题

**这是整个项目最初要验证的东西，至今一次都没验证过。** 豆包和 WorkBuddy 各自只证明了「单个成员能用」，从没证明过「跨成员择优」。

**动作**：构造一组能力需求不同的任务（例如一个 `planning` 需求高、一个 `writing` 需求高、一个只需要 `file-write`），让 `routePolicy` 在 4 个成员间自动分配。然后读 `sessions/<会话>/ledger.jsonl` 里的 `ranked` 数组——每一条都记录了全部候选的分数与算式，可完整复盘「为什么派给他」。

**验收**：至少一次真实会话里，便宜成员（cost 1 / 1.2）拿到粗活、贵成员（cost 3）拿到细活；`ledger.jsonl` 能逐条解释淘汰原因。**如果结果不是这样，说明路由权重或能力等级需要调，这本身就是有价值的结论——如实记录，不要为了好看去改数据。**

**状态（2026-12-04 豆包）：已完成，命题成立（4/4 验收通过）。** 详见 `docs/P0B-VERIFICATION.md`。
- 会话 `sessions/20261204072103-p0b-routing`：纯 file-write / planning / writing 三类粗活落 mock-writer(1.2) / mock-planner(1) / mock-writer(1.2)；local-exec 细活真机落 workbuddy-ui(3)。账本含全候选算式与淘汰原因。
- 脚本 `scripts/_p0b-routing-test.mjs`（**必须后台跑**），日志 `p0b-routing.log`。
- 如实记录的发现：①公平性因子 `1/(1+load)` 在成员各接 1 单后可把粗活推给贵成员（avail .25 压过 cost .15），调权重留待 P1；②首跑 t4 验收失败系 minBytes 阈值错（字面产物 24B < 30），非执行错，改 20 重跑通过；③控制器路径强制 outputPath 在会话目录内（normalizeTask），直调 driver 的脚本不受此约束。

### P1-A：硬编码路径参数化（T5）

3 处本机绝对路径，换机即崩，且**都没有环境变量覆盖入口**：

| 文件 | 行 | 内容 |
|---|---|---|
| `src/debateBridge.mjs` | 18 | dsh-debate 的 dist 路径 |
| `src/drivers/WorkBuddyCliDriver.mjs` | 31 | codebuddy CLI 路径 |
| `scripts/diagnose-wb.mjs` | 24 | WorkBuddy 安装目录 |

**验收**：在非 `Lenovo` 用户名下（或把路径指向别处）能跑通 `npm test`。

**状态：已完成（2026-12-04 第二批）**。三处路径均加 env 覆盖：`DSH_DEBATE_PLUGIN`（debateBridge）、
`WORKBUDDY_CLI_PATH`（WorkBuddyCliDriver 与 diagnose-wb）。验收证据：
`WORKBUDDY_CLI_PATH=D:/nonexistent/fake-cli DSH_DEBATE_PLUGIN=D:/nonexistent/fake-debate npm test`
337 项全绿（测试内存在性检查改用 tmp stub，不再借真机路径存在性）；默认环境同跑全绿。
单文件分发另见 README「单文件分发」节。

### P1-B：并行调度（T7）

`routePolicy.maxConcurrent` 现在是 `1`，全部串行。提到 2 以上前必须先想清楚：两个任务同时派给同一个 GUI 成员会互相踩界面（原因同 P0-A）。

**验收**：`maxConcurrent: 2` 下，两个任务派给**不同**成员时确实并行（总耗时明显小于串行之和）；派给同一成员时被正确串行化。

### P1-C：企业微信通道（T6）

`config/collab.json` 里 `wecom.enabled` 改 `true`，设 `WECOM_WEBHOOK_URL`，`mentionOnApproval` 填 userid。

**验收**：收到待批准通知，深链可点开对应会话。失败时消息降级写 `sessions/outbox.jsonl` 并标 `meta.deliveryFailed`（已实现，不会静默丢）。

### P2：接真讨论模型（T8）

`src/debateBridge.mjs:79` 恒 `mock: true`。改成真实调用前，**先做完 P1-B**——讨论是串行多轮的，没有并行调度与超时兜底，一次卡住就是整条流程卡住。

---

## 5. 已搁置、不要再投入的方向

**WorkBuddy CLI 路线（`workbuddy-cli`）**，代码完整但无法验证：

- 账号非标准版，`https://copilot.tencent.com/profile/` 取不到 API Key。
- 该安装包（v2.176.0）`cli/dist/` 只有 `codebuddy-lite-wb.mjs`，没有 TUI、没有 `login` 子命令；裸跑报 `Cannot find module '../dist/codebuddy'` 后直接退出。
- 若日后账号升级为标准版：`npm run wb:set-token`（不回显）→ `npm run wb:check` → 把 `workbuddy.enabled` 改 `true` → `npm run verify:wb`。脚本都在，可直接复用。

**另有一条比 CDP 干净的入口，但拿不到钥匙**：WorkBuddy 内部跑着 `codebuddy --serve`（CodeBuddy Gateway，实测端口 62389），有 `POST /api/v1/runs`、`GET /runs/:id/stream`（SSE）、`POST /api/v1/acp`，形态完全适合做 driver，且不碰用户界面。但鉴权密码由主进程 `randomBytes(32)` 启动时生成，只经 `CODEBUDDY_GATEWAY_PASSWORD[_FILE|_FD]` 注入子进程环境，不落盘、不写配置、无界面开关。**读其他进程内存属越权，不要尝试。** 若要启用，只能请用户以固定密码启动，属产品侧改动。

---

## 6. 禁区（动之前必须知道）

1. **不要执行 `dsh-debate` 的 `scripts/coexist.mjs remove`。** agent-collab 通过 `createRequire` 加载它的 `dist/index.js`，删了讨论环节立即失效。该插件处于共存观察期。
2. **不要删 `sessions/`。** 那是唯一的过程证据：`ledger.jsonl` 记录每次派单的完整算分过程，`artifacts/` 是真机产物。删了就无法复盘「为什么派给这个成员」。
3. **不要在派单期间操作 WorkBuddy 界面。** 会把任务派进错误的会话，或让 driver 读串（详见 P0-A）。
4. **不要把 `.credentials/` 或任何 token 写进仓库。** `.gitignore` 已排除，别绕过。
5. **不要用「测试全绿」当作成员可用的证据。** 277 项测试用的是 Mock 和假子进程，只证明链路正确，不证明产物正确。真机验证只有 `scripts/_wb-once.mjs` 和 `tests/doubao-smoke.mjs`。
6. **不要为了通过验收而修改产物或放宽 `acceptance` 条件。** 验收的意义就是不让执行者给自己打分——这条原则写在产物模板里，也适用于改代码的人。

---

## 7. 已踩过的坑（照抄，别再踩一遍）

这些都是今天实测出来的，错误现象和根因都已确认：

| 现象 | 根因 | 已做的修正 |
|---|---|---|
| 点「新建任务」后输入框选择器失配，等 10s 超时 | **首页整页只有 `titlebar-row` 一个 `data-testid`**，会话页那套 `conversation-input` 锚点首页根本没有 | 选择器改为 `div[contenteditable="true"]`（首页/会话页共用、整页唯一） |
| 点击发送后判定「没发出去」，但界面上消息已经在跑 | 首页/新会话输入框**常驻占位文案**「今天帮你做些什么？…」，`innerText` 永远非空 | 改成判断「指令是否还留在输入框里」 |
| 点了发送按钮什么也没发生 | 空输入时按钮 `disabled`，但 `clickByLabel` 找到并点到仍返回 `ok: true`，于是永远走不到回车兜底 | 发送改「先回车、未生效再点按钮」 |
| 上一轮的旧产物被当成本次结果，假通过 | `readResult` 只判 `existsSync` | 要求 `mtimeMs >= assignedAt` 且连续两轮不变 |
| 任务在跑却判定「没在干活」 | 只认「正在执行命令」，而实际显示的是「思考中」 | `markers.working` 补「思考中 / 正在执行 / 正在生成」 |
| 带 `--remote-debugging-port=9223` 重启无效 | WorkBuddy 单实例锁：托盘没真正退出时新参数被静默丢弃 | `wb-restart-with-cdp.cmd` 先确认进程退干净再启动，启动后自检端口 |
| `drivers` 里看不到某个成员，误以为不存在 | `factory.mjs` 对 `enabled: false` 的成员**静默跳过** | 查 `config/collab.json` 的 `enabled` 字段，不要靠 `drivers` 输出判断 |

---

## 8. 什么算「做完」

不要用「代码写完了」「测试过了」自评。用这三条：

1. **真机产物存在且能被机器校验**：文件在你指定的绝对路径、字节数达标、必需关键词包含。
2. **过程可复盘**：`sessions/<会话>/ledger.jsonl` 里有完整的候选分数与淘汰原因；真机任务的运行记录在 `wb-once.log` 与 `.driver-shots/*.png`（CDP 路线），或 `<产物目录>/.driver/<taskId>.<ts>.log`（CLI 路线）。
3. **换个人能复现**：命令写在文档里，别人照着敲能得到同样结果。

---

## 9. 接手第一件事

按这个顺序，别跳：

1. `npm test` → 确认 277 项全绿（若失败，先修环境，不要动代码）。
2. `node src/cli.mjs drivers` → 确认 4 个成员探活通过（`workbuddy-ui` 失败就去重启带 9223）。
3. 读 `HANDOVER.md` 的风险清单（14 条，含本文件未展开的历史背景）。
4. 开工 **P0-A（会话锁定校验）**——它是 P0-B 和 P1-B 的前置。

有不确定的，先跑一遍现有代码看实际行为，再改。这个项目的注释里保留了「为什么这么写」的记录，改动前请先读那段注释，别把踩过的坑重新挖开。
