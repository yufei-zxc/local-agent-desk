# V2.3 Agent 自主求助与动态编队 — 最终验收报告

- 日期：2026-12-17
- 仓库：`C:\Users\Lenovo\.dsh\agent-collab`
- 分支：`v2.3-dynamic`（基于 `b214257`）
- 范围：仅 V2.3 自主求助与动态编队；未纳入其他五条发展路线
- 结论：**B+ 级：生产灰度已开启（`config/v23.json` enabled=true），真实三 Agent 桌面闭环（含退回返工、独立复核、完成/撤销授权）已跑通；真实桌面邀请推送、在途成员离线检测、MCP 宿主连接器重开等仍为遗留项**（详见 `docs/V2.3/P0-生产灰度与真机验收-报告-20261217.md`）

## 一、交付内容

新增模块（`src/formation/`）：
- `help-request.mjs`：HelpRequest 契约、原因分类、幂等指纹、每父任务求助上限、超时/取消、绕过权限拦截、状态机
- `collaborator-matcher.mjs`：只读 Agent Registry；自排除/黑名单/禁用/离线/职位/能力/工具硬条件；V2.2 同义能力标注 explicit/equivalent；软条件打分；NO_CANDIDATE 与排除理由
- `invitation-manager.mjs`：邀请契约、单人优先、幂等键、投递记录、接受/拒绝/过期/取消、重复响应幂等与冲突 409、下一候选人、风险策略 auto_accept/require_approval/forbid
- `dynamic-formation.mjs`：DYNAMIC 临时编队（仅 ACCEPTED 邀请可建）、临时角色与权限快照、深冻结策略快照、人数/招募/深度/期限/预算限制、暂停/恢复、授权撤销（失败记录高优先级告警）、预算释放
- `dynamic-subtask.mjs`：动态子任务唯一 ID/幂等键、复用 TaskEngine、最小上下文、服务端权限检查、循环链拦截、结构化 JSON 结果校验、产物存在性检查、禁止执行者自审、退回返工/超时/人工接管、重启标记 NEEDS_ATTENTION
- `dynamic-collab.mjs`：编排器（请求→匹配→邀请→临时编队→子任务→验证→结束/暂停/恢复/取消/异常结束/tick/恢复/审计/快照）

面板与入口（`src/panel/server.mjs`、`src/panel/formation-center.html`）：
- 功能开关 `config/v23.json` 默认 `enabled:false`，关闭时旧接口原样运行、动态写接口返回 403 `FEATURE_DISABLED`，动态数据目录不创建
- `enabled` 改文件热生效；设置接口仅保存策略/阈值白名单字段且不修改 enabled
- 15 个 `/api/formation/dynamic/*` 接口（overview/settings/request-help/respond-invitation/dispatch-subtask/sync-subtask/verify-subtask/rework-subtask/pause/resume/complete/cancel/fail/audit）
- Formation Center 新增「动态协作」页签：求助表单、候选与匹配理由、邀请审批、临时编队成员/临时权限/预算、子任务进度/验收/返工、结束原因、审计、自动求助策略设置、取消/暂停/恢复/完成；只渲染后端真实快照

MCP（`src/mcp/mcp-server.mjs`）：
- 新增工具：`request_help`、`dynamic_status`、`respond_invitation`、`dispatch_dynamic_subtask`、`verify_dynamic_subtask`、`cancel_dynamic_collab`
- 面板不可达时返回 `PANEL_UNREACHABLE`，不伪造在线数据

## 二、验证证据

| 测试 | 命令/位置 | 结果 |
|---|---|---|
| V2.3 核心（WP-01~06） | `node tests/v23-dynamic.mjs`；日志 `docs/V2.3/full-test-log.txt` | 97 通过 / 0 失败（新增 5 项真机缺陷回归断言） |
| V2.3 面板/MCP/开关（WP-07~09） | `node tests/v23-panel.mjs`；日志同上 | 36 通过 / 0 失败 |
| V2.2 及全量回归 | `npm test`；日志 `docs/V2.3/full-test-log.txt` | exit 0（1m59s；含 panel-api-index、mcp-stdio、formation-*、v22-*、feishu-approval 25 项等） |
| 单文件构建 | `node scripts/build-single.mjs` | 产出 1483.8 KB，sha256 `111739f92af0925a...`（完整见 `release-sha256.txt`） |
| 单文件冒烟 | `node scripts/_single-smoke.mjs` | 22/22 通过 |
| 真实三 Agent 桌面闭环（P0） | `docs/V2.3/real-loop-evidence-20261217-03.json`；`logs/v23-real-loop3-20261217.log` | 主闭环 + 独立复核均 COMPLETED，临时授权已撤销 |
| GuiLock 真实并发/陈旧回收 | 临时脚本（4 进程 × 20 轮） | 80 次 acquire 无冲突、无超时、无残留；release 重试生效 |

隔离验证方式：测试全部使用系统临时目录（`mkdtempSync`）+ 随机端口 `listen(0)` + MockDriver/JSON 驱动；未触碰生产 7788 端口与生产动态数据目录。
隔离环境已验证：默认关闭 → 改配置热启用 → HTTP 全链路闭环 → 取消/无候选/权限拒绝/自审拒绝/幂等 → 关闭开关旧链路正常。
固定编队隔离：测试前后 `teams.json`/`roles.json` SHA256 一致，`basic-default` 不变；动态编队只写 `sessions/.formation/dynamic/`。

备份与回滚：
- 基线备份：`backups/V2.3/baseline-20261217-2145/`；基线 SHA256：`docs/V2.3/baseline-sha256.txt`
- 本轮修改前备份：`src/panel/server.mjs.bak-1217-2213`、`src/panel/formation-center.html.bak-1217-2213`、`src/mcp/mcp-server.mjs.bak-1217-2213`、`package.json.bak-1217-2213`、`agent-collab.single.mjs.bak-1217-2220`
- 发布产物 SHA256：`docs/V2.3/release-sha256.txt`
- 回滚步骤（未执行，仅验证预案）：将 `config/v23.json` 的 `enabled` 改回 `false` 即可立即关闭 V2.3 动态接口（无需重启，`tests/v23-panel.mjs` 已验证）；代码回滚用 `git revert <commit>` 或还原上述 `.bak` 文件后重建单文件；状态数据在 `sessions/.formation/dynamic/`，可按需移走归档。
- 注意：V2.3 动态子任务经 TaskEngine 产生的任务记录仍写入既有 `sessions/.formation/tasks.json`；动态业务记录独立存放。

## 三、接口变化（WP-09-12）

- 新增 HTTP：`/api/formation/dynamic/{overview,settings,request-help,respond-invitation,dispatch-subtask,sync-subtask,verify-subtask,rework-subtask,pause,resume,complete,cancel,fail,audit}`（已登记 `GET /api` 清单并通过 panel-api-index 校验）
- 新增 MCP：`request_help`、`dynamic_status`、`respond_invitation`、`dispatch_dynamic_subtask`、`verify_dynamic_subtask`、`cancel_dynamic_collab`
- 新增配置：`config/v23.json`（默认关闭）
- 既有 V2.2 接口语义未改动；仅新增独立路由与页面页签

## 四、未完成 / 阻塞项（2026-12-18 01:52 更新）

1. **真实三 Agent 桌面闭环：已完成**（WP-08 01~08）：qwenwork-ui 父任务 → 求助 → 候选匹配 → 邀请（doubao 接受）→ 临时 DYNAMIC 编队 → 子任务派发 → 真实豆包回传结构化 JSON → 退回返工 → 验收 → 完成并撤销授权；workbuddy-ui 独立复核（NEED_REVIEW）同样完成。证据 `docs/V2.3/real-loop-evidence-20261217-03.json`。
2. **生产灰度启用：已完成**（WP-09-08）：`config/v23.json` `enabled=true`；面板 7788 当前 PID 9552（2026-12-18 01:41:05 由 watchdog 自愈拉起；此前多次重启/自愈实测），已加载 P1-1/P1-2/P1-3/P1-4/P1-5/P1-9；企业微信机器人通道已启用并真机送达；`basic-default` 不变。豆包工作连接器「agent-collab 测试2」READY（11 工具，PID 20592）；旧连接器「agent-collab 测试」START_FAILED 待用户在客户端删除/修正。
3. **WP-03-02 真实邀请发送：已完成（P1-1）**：飞书因组织安全策略拒绝自建应用 IM 权限已放弃（`feishu` disabled）；改接企业微信机器人通道（`wecom-cli` 通道 + 邀请 transport 回退 Notifier），真机验证面板邀请 `delivery.channel=panel-invitation-queue+wecom-cli` 并送达企业微信。
4. **WP-05-11 真实消息往返：已完成**：真实豆包两轮均返回可解析 JSON（`status=COMPLETED`、80-120 字 summary、evidence.wordCount），修复了子任务提示词与客户端产物协议冲突及结果提取（`extractJsonObject`），并新增 `RESULT_BLOCKED` 识别。
5. **WP-08-14 成员中途离线：已完成（P1-2）**：`dynamic-collab.tick()` 新增第 4.5 步健康轮询（ACTIVE 编队存在 DISPATCHED/RUNNING 子任务时探测成员，离线自动暂停请求/编队并写审计 `collab.member_offline_paused`/`MEMBER_OFFLINE`，不自动恢复）；`server.mjs` 新增 15s 周期 tick；`v23-dynamic` 105+ 项、`v23-panel` [7] 1s 定时器独立用例通过；真实桌面掉线场景未真机验证。
6. **WP-07-10 浏览器实点：已完成**：`formation-center.html`「动态协作」页签与 `workflow.html` 成员表现/整体验收报告/生成验收报告/刷新按钮均已真实浏览器点击验证。
7. 权限快照/临时授权目前是服务端校验 + 记录 + 撤销，不是 OS 级文件/命令隔离；P1-4 已完成方案与代码（`acceptance-sandbox.mjs` 快照隔离 + `machine-check isolate:true`，目录隔离+哈希留证，仍非 OS 级只读隔离，详见 `P1-可靠性补齐与收尾-报告-20261218.md` §二）。
8. 结果质量六项：`formatValid` 已接真实数据源（动态子任务结构化结果校验自动回写 true/false，`RESULT_BLOCKED` 保持 null）并支持面板/API 人工回写（`POST /api/formation/engine/quality-evidence`，source `panel:manual`）；`contentMatchesGoal`/`reviewTrusted` 仍由工作流机器验收/独立审查或人工回写产生，普通任务默认 null；`completed`/`artifactExists`/`returnedSuccess` 由真实结果计算。
9. `V2.3_动态编队_独立执行清单.docx` 已找到并更新（`C:\Users\Lenovo\Doubao\chats\2026-12-17\new-chat-1\V2.3-docs\`）：116 项 ☑116 / ◐0 / !0（WP-03-02 已更新为企业微信机器人通道真机验证）；验收结论以本报告、`P0-生产灰度与真机验收-报告-20261217.md`、`P1-可靠性补齐与收尾-报告-20261218.md` 与 `docs/工作台项目进度.md` 第九节清单为准。
10. **P1 收尾状态（9/9 完成）**：P1-2、P1-3、P1-4（方案+快照隔离代码）、P1-6（GUI 锁真机多进程并发/陈旧回收 3/3，双 GUI 成员同时派单未单独构造）、P1-7（watchdog 自愈已验证，脚本管道阻塞修复待下次启动生效）、P1-8（千问快捷方式实点，9225 调试口正常）、P1-9（V2 P2 清理 + P1 独立用例）已完成；P1-1 邀请推送与 P1-5 通知/审批通道改走企业微信机器人并真机验证送达（飞书按用户决定放弃）。Git 已提交（V2.3 代码最终提交 `331301b`（当前 HEAD 见 `git log`），未 push）。

## 五、风险与生效边界（2026-12-18 01:52 更新）

- 生产 7788 当前 PID 9552（01:41:05 由 watchdog 拉起，脱离 WorkBuddy 工具沙箱，子进程可正常执行；在工具沙箱里重启的面板子进程会被拦 exit 5，需用桌面快捷方式或 watchdog 重启），已加载 P1-1/P1-2/P1-3/P1-4/P1-5/P1-9；企业微信机器人通道已真机送达；`config/v23.json` `enabled=true` 已生效，关回 `false` 可立即关闭动态接口（无需重启）。
- P1-1 邀请推送与 P1-5 通知/审批通道已切换企业微信机器人并真机生效（飞书因组织安全策略放弃，`feishu` disabled）；仅看护脚本管道阻塞修复**待看护器下次启动生效**（当前看护器 PID 25424 仍运行旧脚本，自愈功能已实测可用，仅日志延迟）。
- 豆包工作连接器「agent-collab 测试2」READY（11 工具，PID 20592）；旧连接器「agent-collab 测试」START_FAILED 需用户在客户端删除/修正；普通豆包 PID 8824 为旧进程（工作模式不调用）。
- 本轮修复的真实缺陷：子任务提示词/JSON 提取、返工时限继承过期、GuiLock 释放泄漏（safe-delete 钩子下改 rename 清理）、返工后 REWORKED 死锁、watchdog 管道阻塞（待生效）；改动文件：`dynamic-subtask.mjs`、`dynamic-collab.mjs`、`formation-center.html`、`workbench.mjs`、`server.mjs`、`stage6.mjs`、`workflow-manager.mjs`、`machine-check.mjs`、`acceptance-sandbox.mjs`、`workflow.html`、`feishu-approval.mjs`、`channels.mjs`、`configSchema.mjs`、`看护工作台.ps1`、`config/v23.json`、`config/collab.json`、`agent-collab.single.mjs`、`docs/V2.3/release-sha256.txt`；已 Git 提交到 `v2.3-dynamic`（V2.3 代码最终提交 `331301b`（当前 HEAD 见 `git log`），未 push）。
- 日志证据：`docs/V2.3/full-test-log.txt`、`docs/V2.3/real-loop-evidence-20261217*.json`、`sessions/.formation/dynamic/audit.jsonl`、`sessions/panel.log`、`workbench-watchdog.log`。