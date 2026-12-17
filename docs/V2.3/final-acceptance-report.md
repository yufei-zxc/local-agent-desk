# V2.3 Agent 自主求助与动态编队 — 最终验收报告

- 日期：2026-12-17
- 仓库：`C:\Users\Lenovo\.dsh\agent-collab`
- 分支：`v2.3-dynamic`（基于 `b214257`）
- 范围：仅 V2.3 自主求助与动态编队；未纳入其他五条发展路线
- 结论：**B 级基本可用（隔离环境自动化闭环通过；真实三 Agent 桌面闭环与生产灰度未执行，如实阻塞）**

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
| V2.3 核心（WP-01~06） | `node tests/v23-dynamic.mjs`；日志 `docs/V2.3/full-test-log.txt` | 89 通过 / 0 失败 |
| V2.3 面板/MCP/开关（WP-07~09） | `node tests/v23-panel.mjs`；日志同上 | 36 通过 / 0 失败 |
| V2.2 及全量回归 | `npm test`；日志 `docs/V2.3/full-test-log.txt` | exit 0（含 panel-api-index 117 项、mcp-stdio、formation-*、v22-*、feishu-approval 25 项） |
| 单文件构建 | `node scripts/build-single.mjs` | 产出 1477.2 KB，sha256 `d1cadf988464c975...`（完整见 `release-sha256.txt`） |
| 单文件冒烟 | `node scripts/_single-smoke.mjs` | 22/22 通过 |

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

## 四、未完成 / 阻塞项

1. **真实三 Agent 桌面闭环未执行**（WP-08 01~08）：生产面板 7788 仍为旧进程且功能开关默认关闭；未向真实桌面成员发起真实任务。当前闭环证据来自隔离面板 + HTTP + MCP + Mock/JSON 驱动，不代表真实模型/桌面成员闭环。
2. **生产灰度启用未执行**（WP-09-08）：未修改生产配置为 enabled，未重启面板/MCP；需负责人审批后按「改 `config/v23.json` enabled=true → 自然重启面板 → 真机验收」执行。
3. **WP-03-02 真实邀请发送**：当前投递通道为面板待响应队列 + SSE/审计（可注入 transport），未接桌面聊天/消息通道推送；受邀成员需通过 API/MCP `respond_invitation` 响应。
4. **WP-05-11 真实消息往返**：仅自动化模拟通道验证，真实 Agent 对结构化 JSON 结果的依从性未验。
5. **WP-08-14 成员中途离线**：暂停恢复时离线拒绝已验证；执行中途掉线无主动健康轮询/自动暂停。
6. **WP-07-10 浏览器实点**：已做页面内容与 HTTP 接口自动化检查，未做真实浏览器点击验收（建议面板自然重启后补）。
7. 权限快照/临时授权目前是服务端校验 + 记录 + 撤销，不是 OS 级文件/命令隔离。

## 五、风险与生效边界

- 生产 7788 旧进程与新代码隔离：新接口在旧进程不存在，需自然重启或由用户授权的重启动作才能通过 7788 访问；本次未重启。
- MCP 生产进程（PID 8824）未重启，因此生产 MCP 尚未暴露 V2.3 工具。
- 功能开关默认关闭；若未来误改 `enabled=true`，V2.3 接口会对旧进程不生效（需重启），但代码仓库中单文件产物已包含动态代码。
- 日志证据：`docs/V2.3/full-test-log.txt`、`sessions/.formation/dynamic/audit.jsonl`（隔离测试内已清理；生产目录未创建）。