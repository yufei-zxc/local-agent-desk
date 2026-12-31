#!/usr/bin/env node
/**
 * 面板后端 —— 把 CLI 里那几个动作变成可点的东西。
 *
 * 为什么要有面板：P2 的批准队列落在 approvals.json 里，只能靠 `cli approvals <目录>`
 * 一处处翻。真正要人做决策的时候，「哪几条在等我、批了会发生什么、谁会接单」
 * 必须在一屏里看完，否则人工闸门会被绕过（大家都嫌麻烦直接 --approve）。
 *
 * 设计取舍：
 *  - 零依赖：只用 node:http，不引入 express/vite。这个项目的定位是「随手能跑起来的验证件」，
 *    多一个依赖就多一个装不上的理由；
 *  - 只读优先：除派单、批准、方案与进度的写接口之外全部是 GET，decide 必须显式带 sessionId + taskIds；
 *  - 来源校验：写请求只收 application/json；带 Origin 的请求，Origin 必须是本机面板地址（checkRequestSource）；
 *  - 路径防护：sessionId 只允许 [0-9A-Za-z_-]，解析后还要再校验落在 sessionsRoot 内，
 *    防止 /api/session?dir=../../ 把任意目录的 approvals.json 读出来；
 *  - 同一会话串行：resume 会真派单，双击按钮不能跑两遍，用一个 Promise 锁挡住；
 *  - 前端是同目录 index.html，同源 fetch，不需要 CORS。
 */
import { closeSync, createReadStream, existsSync, fstatSync, mkdirSync, openSync, readFileSync, readdirSync, readSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AgentProfileStore, buildAgentRegistry, RegistryError } from '../formation/agent-registry.mjs';
import { RoleManager, RoleError, CANONICAL_CAPABILITIES, PERMISSION_KEYS, PERMISSION_LABELS, PERMISSION_DESCRIPTIONS } from '../formation/role-manager.mjs';
import { TeamManager, TeamError, normalizeTeam } from '../formation/team-manager.mjs';
import { validateTeam } from '../formation/formation-validator.mjs';
import { recommendTeamMembers } from '../formation/collaborator-matcher.mjs';
import { createFormationSnapshot, readFormationSnapshot, readFormationHistory, listFormationSnapshots, SnapshotError } from '../formation/formation-snapshot.mjs';
import { TaskEngine, EngineError, ENGINE_STATUS } from '../formation/task-engine.mjs';
import { listCollabModes } from '../formation/collab-modes.mjs';
import { WorkflowManager, WorkflowError } from '../formation/workflow-manager.mjs';
import { DynamicCollaboration, DynamicCollabError } from '../formation/dynamic-collab.mjs';
import { runMachineChecks } from '../formation/machine-check.mjs';
import { createAcceptanceSnapshot } from '../formation/acceptance-sandbox.mjs';
import { computePerformance, suggestMembers, compareTeams, buildAcceptanceReport } from '../formation/stage6.mjs';
import { waitForResult, normalizeStatus as normalizeDriverStatus } from '../drivers/MemberDriver.mjs';
import { appendRoomNote } from '../drivers/driverUtils.mjs';
import { ResourceLockManager, resolveResourceKey, resolveAutoOutputPath, invokeAgent } from '../core/invoke.mjs';
import { isGuiDriver } from '../shared/driverMeta.mjs';
import { TASK_STATUS } from '../protocol/task.mjs';
import { ApprovalStore, APPROVAL_STATUS } from '../controller/approvals.mjs';
import { normalizeTask } from '../protocol/task.mjs';
import { embeddedAsset } from '../assets.mjs';
import { GuiLock, GUI_KINDS, SseHub, JobRegistry, dispatch, forwardEvent, listArtifacts, readArtifactFile, readArtifactRaw, readTaskDiff, rolePreferenceOfTask } from './workbench.mjs';
import { createStaticAssetCache } from './static-asset-cache.mjs';
import {
  createSessionIndexCache,
  createDirListCache,
  listPendingApprovalsFast,
  parsePagination,
  applyPagination,
  sendJsonOptimized,
} from './panel-perf-cache.mjs';
import { createHealthSnapshotProvider } from './health-snapshot.mjs';
import { createPerfMetricsCollector, formatMetricsMarkdown } from './perf-metrics-ring.mjs';
import { createStableJsonResponder, DEFAULT_VOLATILE_KEYS, sendStableJson } from './stable-etag.mjs';
import { isSubpathWithin } from '../shared/safe-id-path.mjs';
import { buildRoomDeltaResponse } from '../room/room-event-delta.mjs';
import { redactSensitiveMeta } from '../drivers/driver-url-guard.mjs';
import { PresetStore, PresetError, expandPlan, evaluateGates, ROLES } from './presets.mjs';
import { AgentTaskStore } from './agentTasks.mjs';
import { TaskShareStore } from './taskShare.mjs';
import { PluginCatalog } from './pluginCatalog.mjs';
import { SeatSessionStore } from './seatSessions.mjs';
import { canStartIdleSocial, buildIdleTopic } from './idleSocial.mjs';
import { DynamicScheduler, SchedulerError, buildLiveErrorItems, overflowSummary, taskView } from './dynamicScheduler.mjs';
import { GlobalExperienceLibrary } from './globalExperience.mjs';
import { SharedSyncEngine } from './sharedSync.mjs';
import { BridgeError, loadOrCreateBridgeToken, verifyBridgeToken, isLoopbackAddress, assertAllowedFields } from './bridgeAuth.mjs';
import { MemberBindingStore } from './memberBindings.mjs';
import { ActivityTracker, appendActivity, readActivity, withSummary } from './activity.mjs';
import { AutoReviewer } from './autoReview.mjs';
import { FeishuApprovalBridge } from '../notify/feishu-approval.mjs';
import {
  RoomStore,
  RoomRunner,
  roundtable,
  direct,
  quick,
  groupchat,
  seededRandom,
  makeRoomId,
  DEFAULT_MAX_STEPS,
  MANUAL_FORMAT_IDS,
  ROOM_FORMATS,
  getRoomFormat,
  submitAction,
  WorkbenchHttpClient,
  WorkbenchTaskAgent,
  InvokeRoomAgent,
  QuickAgent,
  JsonlTurnLedger,
  ManualAgent,
  isManualDriver,
  resolveRoomConversation,
} from '../room/index.mjs';
import { joinRoomMember } from '../room/engine.mjs';
import { readFleet } from './fleet.mjs';
import { readConversationUsage } from './conversations-usage.mjs';
import { driverLabel } from '../shared/driverMeta.mjs';
import { readJsonFile, writeJsonAtomic } from '../store/json-store.mjs';
import { TURN_TIMEOUT_PLACEHOLDER, TURN_FAILED_PLACEHOLDER } from '../room/runner.mjs';
import { balancedRound } from './dispatch-pack/load-balance.mjs';
import { groupByColumn, taskShareToLedger } from './dispatch-pack/ledger-sync.mjs';
import { ledgerTimestamps } from './dispatch-pack/dispatch-data.mjs';
import { convertConclusion } from './design-kit/plugins/spark-conclusion-task.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));
// 会话 id 允许中文：自动生成的 label 会进目录名（如「启动动效v12」「代码审查-1740」）。
// 只用 ASCII 白名单会让这些会话在列表、待审批队列里整条消失（实测 179 个目录只列出 176 个）。
// 路径穿越不靠这条正则兜底：读文件前还有 resolve + startsWith(root + sep) 的第二道校验。
const ID_PATTERN = /^[\p{L}\p{N}_-]{1,80}$/u;
const MAX_BODY = 1024 * 1024;

// ------------------------------------------------------------------ 接口清单与来源校验

/**
 * 接口自描述：`GET /api` 原样返回，给只会走接口的调用方（脚本、agent）自己找路用。
 * 新增或删除路由时同步改这里；tests/panel-api-index.mjs 会和实际路由逐条比对。
 */
const API_ROUTES = [
  { method: 'GET', path: '/api', desc: '接口清单（就是本响应）。query、body 列出该接口用到的参数名' },
  { method: 'GET', path: '/api/workbench-conversations', query: ['limit'], desc: '工作台专用对话用量（只读）：按 conversationId 聚合最近若干会话的 results.json，给出单数、累计产物字节与 first/last 时点，level 为 ok/warm/full（到线建议换新对话）' },
  { method: 'GET', path: '/api/fleet', query: ['limit'], desc: '编队视图数据（只读）：读最近若干会话的 ledger.jsonl，按成员归成泳道，给出每单的开始/结束/状态/耗时。不读 results.json。limit 默认 80，上限 300' },
  { method: 'GET', path: '/api/health', desc: '存活探测：进程号、会话根目录、桌面锁快照' },
  { method: 'GET', path: '/api/health-snapshot', desc: '本机资源与运行态健康快照（只读）；采集不可用时返回 503 snapshot_unavailable' },
  { method: 'GET', path: '/api/perf', query: ['format', 'topN'], desc: '接口延迟环形采集只读快照（P50/P95/P99、错误率、慢请求）；format=md 返回 Markdown 摘要' },
  { method: 'GET', path: '/api/sessions', desc: '会话摘要列表。每条带 job：本面板进程登记过的执行阶段，没有则为 null' },
  { method: 'GET', path: '/api/session', query: ['id', 'tail'], desc: '单个会话：任务、结果、批准记录、账本尾部、总结、讨论终稿、动态 activity（谁分派、谁改了哪些文件、受阻或失败、留言、人工决定）、autoReview（执行通过后自动派审查单的状态，没有要求自动审查时为 null）' },
  { method: 'POST', path: '/api/session/notes', body: ['sessionId', 'text', 'by', 'taskId'], desc: '给会话写一条留言。人和 agent 都能写；署名只是提示，不代表身份。下一位成员接单时会在指令开头看到' },
  { method: 'GET', path: '/api/job', query: ['id'], desc: '一张单跑到哪一步。phase 取 running、done、failed、interrupted 之一；pendingApprovals 是等待人工批准的数量' },
  { method: 'GET', path: '/api/approvals', desc: '所有会话里等待批准的任务' },
  { method: 'GET', path: '/api/route', query: ['id', 'taskId'], desc: '路由预览：这张任务会派给谁，其他成员为什么被淘汰' },
  { method: 'GET', path: '/api/drivers', desc: '成员列表与实时探活结果（会触发 CDP 探活），每项带 circuit（是否熔断、何时恢复、是不是手动熔断）与只读身份工牌 card' },
  { method: 'GET', path: '/api/agent-cards', desc: '成员只读身份工牌与缓存运行态（零 CDP 探活）：返回 cards（card + 最近一次探活与熔断快照）、lock 与工牌发现/提权剥离诊断' },
  { method: 'GET', path: '/api/plugins', desc: 'Core 插件注册表只读快照：返回 driver / ruleset / notify / verifier 四类插槽已注册清单与工牌发现诊断' },
  { method: 'POST', path: '/api/drivers/circuit', body: ['driverId', 'action', 'reason', 'cooldownMs'], desc: '手动熔断或解除某个成员。action 取 trip（熔断）或 reset（解除）' },
  { method: 'GET', path: '/api/formation/agents', desc: 'V2 成员仓库（只读）：collab.json 真实 drivers + 现探活 + config/agents.json profile，给出真实在线/忙闲状态、结构化能力、擅长/不擅长描述、可担任职位、当前负载' },
  { method: 'POST', path: '/api/formation/agents/test', body: ['id'], desc: '对指定成员做真实探活（调用驱动 health() 检查连通性），返回 status/detail；不发送测试消息、不改配置' },
  { method: 'POST', path: '/api/formation/agents/profile', body: ['id', 'displayName', 'strengths', 'weaknesses', 'allowedRoles', 'interfaceNote'], desc: '保存成员的文字描述与可担任职位到 config/agents.json（只收白名单字段，不写回 collab.json，不改能力与状态）' },
  { method: 'GET', path: '/api/formation/roles', desc: 'V2 职位列表：11 个系统预设职位 + config/roles.json 里的自定义职位（含职责、调用时机、权限位）' },
  { method: 'POST', path: '/api/formation/roles', body: ['id', 'name', 'description', 'responsibilities', 'whenToUse', 'whenNotToUse', 'requiredCapabilities', 'forbiddenActions', 'permissions'], desc: '新建或更新自定义职位并落盘 config/roles.json；系统预设职位 id 不可覆盖' },
  { method: 'DELETE', path: '/api/formation/roles', query: ['id'], desc: '删除自定义职位；系统预设职位返回 403' },
  { method: 'GET', path: '/api/formation/teams', desc: 'V2 编队列表（长期模板/草稿，config/teams.json）：slots 职位槽（roleId/memberId/isCaptain/roleOverrides）、rules、version、history 历史版本' },
  { method: 'POST', path: '/api/formation/teams', body: ['id', 'name', 'description', 'status', 'slots', 'rules', 'strict'], desc: '新建或更新编队。先校验（职位存在、成员满足必需能力、可担任职位、不重复占槽、不自审、队长唯一），不通过 422 不落盘；通过后 version+1 并留档上一版。status=template 为长期模板，draft 为草稿' },
  { method: 'DELETE', path: '/api/formation/teams', query: ['id'], desc: '删除编队模板/草稿' },
  { method: 'POST', path: '/api/formation/teams/clone', body: ['srcId', 'name'], desc: '复制编队为新 id 的草稿副本（version=1）' },
  { method: 'POST', path: '/api/formation/teams/captain', body: ['teamId', 'slotId'], desc: '更换队长：只保留指定职位槽 isCaptain=true，并生成新版本' },
  { method: 'POST', path: '/api/formation/teams/validate', body: ['team', 'teamId', 'mode'], desc: '校验编队/草稿：返回 ok、errors（拦截级）、warnings（离线成员、空槽等提示），不落盘' },
  { method: 'POST', path: '/api/formation/teams/recommend', body: ['team', 'teamId', 'limit'], desc: 'V3 P3-06 智能配队推荐：复用 collaborator-matcher + validateTeam，按职位槽返回候选排序、匹配理由与淘汰原因；纯只读，不填草稿、不落盘、不自动派发' },
  { method: 'GET', path: '/api/formation/snapshots', query: ['sessionId', 'limit'], desc: '单次任务编队快照：带 sessionId 返回该会话 formation.json 与变更历史；不带则列出所有会话的编队记录' },
  { method: 'POST', path: '/api/formation/snapshots', body: ['sessionId', 'teamId', 'team', 'label', 'reason'], desc: '从模板或给定编队创建单次任务快照（严格校验，失败 422），固化到 sessions/{sessionId}/formation.json；再次创建生成新 revision 并留痕 history' },
  { method: 'GET', path: '/api/formation/engine/roster', query: ['sessionId'], desc: 'V2 任务引擎名册（list_agents 数据源）：成员真实状态/能力/可担任职位 + 职位 + 该会话编队快照（若已生成）' },
  { method: 'POST', path: '/api/formation/engine/ask', body: ['idempotencyKey', 'targetMemberId', 'prompt', 'title', 'context', 'requesterId', 'sessionId', 'targetRoleId', 'timeoutMs', 'maxAttempts', 'parentTaskId', 'requiresApproval', 'waitMs'], desc: 'V2 任务引擎：入队并调度一位成员执行（幂等键去重；入队固化成员/职位权限快照，子任务继承父任务权限边界；成员离线/禁用明确报错；受限二级求助：parentTaskId 计算层级/次数/环路；requiresApproval 进入 waiting_approval；可按 waitMs 同步等待并附结果）' },
  { method: 'POST', path: '/api/formation/engine/ask-batch', body: ['tasks', 'sessionId', 'requesterId', 'depth', 'parentTaskId', 'idempotencyKey', 'waitMs'], desc: '核心一：向多个成员异步并发派发任务，按通用 resourceKey 自动并发或同资源排队，自动补 outputPath，立即返回 batch taskId（可选 waitMs 同步等到结束）；depth >= 1 直接拒绝' },
  { method: 'GET', path: '/api/formation/engine/batch-status', query: ['id', 'offset', 'limit', 'waitMs'], desc: '核心一：按 batch taskId 查询批次与各子任务状态（pending/running/succeeded/failed/timeout/unknown）及输出与锁状态' },
  { method: 'GET', path: '/api/formation/engine/batches', query: ['limit'], desc: '核心一：列出最近的并发任务批次（只读），附带实时资源锁快照' },
  { method: 'GET', path: '/api/formation/engine/locks', desc: '核心一：查询通用资源锁（resourceKey）快照与状态（idle / locked / unknown）' },
  { method: 'POST', path: '/api/formation/engine/locks/reset', body: ['resourceKey', 'mode', 'agentId', 'reason'], desc: '核心一：恢复 unknown 态资源锁（mode=probe 只读探活确认空闲恢复，mode=manual 人工显式解锁）' },
  { method: 'GET', path: '/api/formation/engine/tasks', query: ['status', 'sessionId', 'memberId', 'limit'], desc: 'V2 任务引擎：任务列表（持久化在 sessions/.formation/tasks.json）' },
  { method: 'GET', path: '/api/formation/engine/task', query: ['id'], desc: 'V2 任务引擎：单个任务详情（状态、尝试次数、错误、历史）' },
  { method: 'GET', path: '/api/formation/engine/result', query: ['id', 'offset', 'limit'], desc: 'V2 任务引擎：取结果（摘要 + 分页正文 + 全文路径，防止大结果撑爆上下文）' },
  { method: 'POST', path: '/api/formation/engine/quality-evidence', body: ['taskId', 'formatValid', 'contentMatchesGoal', 'reviewTrusted'], desc: 'V2.2/V2.3：人工回写结果质量证据（仅布尔白名单；by 固定 local-operator、source=panel:manual；无证据不写保持 null）' },
  { method: 'POST', path: '/api/formation/engine/cancel', body: ['id', 'expectedVersion'], desc: 'V2 任务引擎：取消排队中/执行中的任务（终态返回 409；by 由服务端固定为 local-operator，忽略请求体伪造；支持 expectedVersion 乐观锁）' },
  { method: 'POST', path: '/api/formation/engine/retry', body: ['id', 'expectedVersion', 'allowSideEffects'], desc: 'V2 任务引擎：重试失败/超时任务（不超过 maxAttempts；支持 expectedVersion 乐观锁；已实际派发过的任务重试必须 allowSideEffects=true，防止重复副作用）' },
  { method: 'GET', path: '/api/formation/engine/stats', desc: 'V2 任务引擎：成员忙闲与队列长度（每成员 busy/runningTaskId/queued/waitingApproval）、求助上限配置' },
  { method: 'POST', path: '/api/formation/engine/approve', body: ['id', 'decision', 'note', 'expectedVersion'], desc: 'V2 阶段 4：人工审批等待中的任务（approve 入队执行 / reject 取消）；by 由服务端固定为 local-operator 并记录 bindingDigest；支持 expectedVersion 乐观锁' },
  { method: 'GET', path: '/api/formation/workflows', query: ['sessionId', 'status', 'mode', 'limit'], desc: 'V2 阶段 4b/5：协作工作流列表（模式 A 中途求助 / B 聊天后派活 / C 先会议再执行 / D 开发-审查-返工），读取前先推进状态' },
  { method: 'POST', path: '/api/formation/workflows', body: ['mode', 'sessionId', 'objective', 'config', 'requesterId'], desc: '创建并启动协作工作流：A/B 用 config.steps[]；C 用 config.meeting.members[]+question 后等待人工确认；D 用 config.executor/reviewer/maxReworks/prompt/checks（执行者≠审查者）；config.lockedFiles 用于验收脚本哈希锁定' },
  { method: 'GET', path: '/api/formation/workflows/get', query: ['id'], desc: '获取单个工作流详情（节点、返工次数、机器验收结果、等待/失败原因）并推进状态' },
  { method: 'POST', path: '/api/formation/workflows/confirm', body: ['id', 'approved', 'note', 'executionSteps', 'expectedVersion'], desc: '模式 C 会议观点汇总后人工确认：approved=true 按 executionSteps 生成执行任务，false 停止工作流；by 由服务端固定' },
  { method: 'POST', path: '/api/formation/workflows/decide', body: ['id', 'action', 'expectedVersion'], desc: '工作流等待用户决定时（如超过最大返工次数 MAX_REWORKS_REACHED）：action=continue 允许再返工一次，stop 停止；by 由服务端固定' },
  { method: 'POST', path: '/api/formation/machine-check', body: ['checks', 'cwd', 'timeoutMs', 'lockedFiles', 'isolate', 'sourceRoot', 'runId'], desc: 'V2 阶段 5 机器验收：白名单命令、无 shell、cwd realpath 限工作区、逐条超时；lockedFiles 在执行前后校验 SHA-256 防验收脚本被改动；isolate=true 时先复制工作区快照到 sessions/.formation/acceptance/<runId>/workspace 并在快照内执行（目录隔离+哈希留证，非 OS 级只读隔离）' },
  { method: 'GET', path: '/api/lock', desc: '桌面占用情况' },
  { method: 'GET', path: '/api/stream', desc: '事件流（SSE）：ledger.append、job.phase、session.updated、agentTasks.updated、drivers.changed、memberBindings.changed、conversations.changed、presets.changed' },
  { method: 'GET', path: '/api/artifact', query: ['id', 'taskId', 'mode', 'raw', 'download'], desc: '读取任务产物：默认文本（256KB 截断）；raw=1 返回原始字节（图片/PDF 内联，其余附件），download=1 强制附件；mode=diff 时返回该任务改动相对 git HEAD 的统一 diff（非 git 目录明确返回无基线）' },
  { method: 'GET', path: '/api/artifacts', query: ['id'], desc: '本次会话 artifacts 目录的全部产物清单（文件名/大小/修改时间/关联任务号），按时间倒序；用于「一单跑完到底产出了什么」，不用再去 sessions 目录里翻' },
  { method: 'GET', path: '/api/formation/performance', desc: 'V2 阶段 6：按成员统计历史任务表现（总任务数/成功/失败/成功率/平均耗时），只统计终态任务' },
  { method: 'POST', path: '/api/formation/select-members', body: ['capabilities', 'keywords', 'roleId', 'limit', 'candidates'], desc: 'V2 阶段 6：智能选成员——只在授权候选（可用 candidates 限定）内按能力/优势关键词/历史成功率打分排序，离线与越权职位成员列入 excluded' },
  { method: 'POST', path: '/api/formation/teams/compare', body: ['teamA', 'teamB', 'teamAId', 'teamBId'], desc: 'V2 阶段 6：两个编队按真实任务表现对比（成功数/成功率/人均成功率/成员数差值）' },
  { method: 'GET', path: '/api/formation/acceptance-report', desc: 'V2 阶段 6：生成整体验收报告（Markdown，数字来自真实工作流/任务/编队记录），并落盘 sessions/.formation/acceptance-report.md' },
  { method: 'GET', path: '/api/formation/dynamic/overview', desc: 'V2.3 动态协作总览：功能开关、请求/邀请/临时编队/子任务真实持久化快照（开关默认关闭；关闭时仅返回 enabled=false）' },
  { method: 'GET', path: '/api/formation/dynamic/settings', desc: 'V2.3 动态协作策略设置读取（自动接受/禁止风险等级、人数/深度/预算/期限等）' },
  { method: 'POST', path: '/api/formation/dynamic/settings', body: ['invitationPolicy', 'policy', 'invitationTtlMs', 'subtaskTimeoutMs', 'maxAutoRequestsPerTask'], desc: 'V2.3 动态协作策略设置保存（白名单+范围校验；不通过此接口开启功能开关，enabled 由 config/v23.json 控制）' },
  { method: 'POST', path: '/api/formation/dynamic/request-help', body: ['parentTaskId', 'requesterId', 'reason', 'requiredCapabilities', 'requiredTools', 'taskDescription', 'expectedOutput', 'priority', 'deadline', 'requestedTempRole', 'by'], desc: 'V2.3：发起自主求助 → 服务端权限校验 → 成员匹配 → 邀请/策略自动接受 → 临时编队' },
  { method: 'POST', path: '/api/formation/dynamic/respond-invitation', body: ['invitationId', 'response', 'by', 'reason'], desc: 'V2.3：受邀成员响应邀请 ACCEPT/REJECT；接受建临时编队，拒绝切下一候选，无候选结束' },
  { method: 'POST', path: '/api/formation/dynamic/dispatch-subtask', body: ['formationId', 'assigneeId', 'objective', 'inputRefs', 'expectedOutput', 'allowedTools', 'forbiddenActions', 'idempotencyKey', 'timeoutMs', 'budgetUnits'], desc: 'V2.3：动态子任务派发（ACTIVE 编队 + 服务端权限/循环/预算校验 + 复用 TaskEngine 幂等执行）' },
  { method: 'POST', path: '/api/formation/dynamic/sync-subtask', body: ['subtaskId'], desc: 'V2.3：从 TaskEngine 同步子任务状态与结构化结果' },
  { method: 'POST', path: '/api/formation/dynamic/verify-subtask', body: ['subtaskId', 'accepted', 'by', 'reason', 'evidence'], desc: 'V2.3：父任务负责人验证子任务结果（禁止执行者自审；不通过 RETURNED 可返工）' },
  { method: 'POST', path: '/api/formation/dynamic/rework-subtask', body: ['subtaskId', 'by', 'reason', 'objective', 'expectedOutput', 'idempotencyKey'], desc: 'V2.3：退回返工创建新子任务（受 maxReworks 与预算限制）' },
  { method: 'POST', path: '/api/formation/dynamic/pause', body: ['requestId', 'by', 'note'], desc: 'V2.3：暂停协作请求与临时编队' },
  { method: 'POST', path: '/api/formation/dynamic/resume', body: ['requestId', 'by'], desc: 'V2.3：恢复协作（检查期限、授权未撤销、成员在线）' },
  { method: 'POST', path: '/api/formation/dynamic/complete', body: ['requestId', 'by', 'reason'], desc: 'V2.3：受控完成协作（要求无未验证/返工/在途子任务；撤销临时授权并留审计）' },
  { method: 'POST', path: '/api/formation/dynamic/cancel', body: ['requestId', 'by', 'reason', 'inFlight'], desc: 'V2.3：取消协作（inFlight=cancel 立即终止/ wait 等待在途完成；撤销临时授权失败返回 500 不宣称结束）' },
  { method: 'POST', path: '/api/formation/dynamic/fail', body: ['requestId', 'by', 'reason'], desc: 'V2.3：异常结束协作并撤销临时授权、保留审计' },
  { method: 'GET', path: '/api/formation/dynamic/audit', query: ['limit'], desc: 'V2.3：动态协作审计事件（只读真实 audit.jsonl）' },
  { method: 'GET', path: '/api/rooms', desc: '会议厅房间列表（只读）：sessions/rooms 下合法房间，按 createdAt 降序；坏目录跳过。不含 internal / driverId，带成员显示名与形式名（format.name）' },
  { method: 'POST', path: '/api/rooms', body: ['topic', 'format', 'members', 'rounds', 'reviewRounds', 'summarizer', 'passes', 'openingMessage'], desc: '按会议形式创建一个房间并立即在后台开跑。format 取 /api/room-formats 里的 id，默认 roundtable。圆桌（roundtable）：2–5 人，title 必填，rounds 讨论轮数 1–5，reviewRounds 总结轮数 1–3，summarizer 指定收尾人；直聊（direct）：2–6 人，无主席、无总结轮，passes 每人发言遍数 1–3，title 可留空；快聊（quick）：2–6 人，发言走快通道 inline-capture，passes 每人发言遍数 1–3；群聊（groupchat）：1–8 人，不限字数，rounds 0–30（0=不限轮数一直聊），由 1 号位发起者先发问题（成员含 caller/manual 自动排 1 号位，可传 openingMessage 直接开场）；狼人杀在面板不可建房。members 为 [{name, driverId, title?, conversationId?}]；caller/manual 表示主控 AI 或本人自控席位。' },
  { method: 'GET', path: '/api/room-formats', desc: '会议形式清单：id / 名称 / 一句话定位 / 说明 / 人数区间 / 表单字段 / 是否可在面板建房（狼人杀 false，附命令行启动命令）' },
  { method: 'GET', path: '/api/room', query: ['id', 'waitMs', 'waitTurn', 'afterSeq'], desc: '会议厅房间详情（只读）：只返回 audience=all 的事件，剥掉 internalPatch；participants 不含 driverId；turns 的 driverId 恒为 null。支持 waitMs 等待结束或（waitTurn=1）等待轮回发起者席位。id 非法或越界返回 400，不存在返回 404' },
  { method: 'GET', path: '/api/room/manual', query: ['id'], desc: '无调试口/自控席位当前待发言题面：返回 pending（actorId/actionId/round/phase/prompt）或 null。只读，不暴露 driverId' },
  { method: 'POST', path: '/api/room/speak', body: ['roomId', 'actorId', 'actionId', 'content', 'action', 'autoPending'], desc: '自控/主控 AI 席位提交一条发言或结束群聊（action=end）。默认校验 actionId/actorId 匹配当前 pending；autoPending=true 时自动匹配当前 pending，写房间 manual/action.json' },
  { method: 'POST', path: '/api/room/invite', body: ['roomId', 'members'], desc: '向进行中的群聊（groupchat）动态邀请新的 AI 成员加入（1–8 人上限，自动探活并注册席位，触发 member.joined 事件）' },
  { method: 'POST', path: '/api/room/end', body: ['roomId', 'reason'], desc: '主动优雅结束进行中的房间（主要用于群聊无限续聊场景的随时收尾）' },
  { method: 'POST', path: '/api/room/chair', body: ['roomId', 'content'], desc: '主席（#0）越序插一句话：不排队、不占讨论轮、只认 p0；房间已结束或无主席位时 409' },
  { method: 'POST', path: '/api/dispatch', body: ['objective', 'tasks', 'planId', 'teamId', 'sessionLabel', 'driverId', 'excludeMocks', 'skipDiscussion', 'workspace', 'allowedPaths', 'autoReview'], desc: '派单。请求返回时执行已在后台开始，进度用 /api/job 查。默认不派给模拟成员，演练时传 excludeMocks:false。workspace 是要改的项目目录（绝对路径），allowedPaths 是允许改动的相对路径，两者都可写在单条任务里；任务结束后会记录改了哪些文件。单条任务可以写 role（由哪个位置做：decide、execute、review），位置对应的成员取自所选方案。选了方案且方案有审查成员时，执行全部通过后自动另发一张审查单；传 autoReview:false 关闭' },
  { method: 'POST', path: '/api/decide', body: ['sessionId', 'taskIds', 'decision', 'decidedBy', 'note', 'resume'], desc: '批准或拒绝任务。resume 不是 false 时，等后续跑结束才返回；同一会话已有续跑在执行时返回 409，code 为 resume-in-progress' },
  { method: 'GET', path: '/api/agent-tasks', query: ['id'], desc: '助手自己的任务拆解与进度' },
  { method: 'POST', path: '/api/agent-tasks', body: ['id', 'title', 'note', 'tasks'], desc: '新建或合并一个进度批次' },
  { method: 'POST', path: '/api/agent-tasks/status', body: ['runId', 'taskId', 'status', 'detail'], desc: '更新一条进度的状态' },
  { method: 'GET', path: '/api/task-share', query: ['limit'], desc: '任务共享列表（只读）：各 agent 报的开始/预计时长/完成，超过预计 150% 未报完成标 overdue（防断链）' },
  { method: 'GET', path: '/api/ledger/timestamps', query: ['source', 'limit'], desc: '账本标准字段与时间戳视图（只读不改状态）：source=scheduler（默认，读调度台任务）或 task-share（读任务共享），返回统一 10 项时间戳的 epoch ms 与 ISO 双格式及实况数据年龄，时间戳取自持久化原始值不随读取漂移' },
  { method: 'GET', path: '/api/dispatch-round', desc: '调度建议（只读）：balancedRound 轻重搭配建议+延后+四栏计数，不真派单' },
  { method: 'GET', path: '/api/seats/health-forecast', desc: '席位健康预测（只读）：心跳间隔/失败卡住率/近期坏率→风险等级与可用性，高风险席位选席避让' },
  { method: 'GET', path: '/api/dispatch/cost-route', query: ['taskId'], desc: '成本路由预览（只读）：按任务轻重与席位成本档位推荐席位，轻走免费、重可走付费、赶时间按分优先，免费全忙兜底' },
  { method: 'GET', path: '/api/mobile/notifications', query: ['since'], desc: '手机实况通知队列（只读、只本机）：任务完成/失败/卡住/待点头事件，since 为 epoch ms 或 ISO，只返回其后新通知，不外发' },
  { method: 'POST', path: '/api/task-share/start', body: ['agentId', 'title', 'etaMinutes', 'note'], desc: '任务共享：报开始。etaMinutes 是预计分钟数，返回任务 id，报完成时凭 id' },
  { method: 'POST', path: '/api/task-share/finish', body: ['id', 'status', 'note'], desc: '任务共享：报完成。status 只认 done/failed，重复报完成幂等' },
  { method: 'GET', path: '/api/seat-sessions', desc: '席位会话配置卡清单（只读）：每席位模型/思考强度/会话/上下文上限/换会话阈值，附旧会话归档记录' },
  { method: 'POST', path: '/api/seat-sessions/update', body: ['seatId', 'model', 'thinking', 'sessionId', 'contextLimit', 'rotateAt'], desc: '更新某席位配置卡的可调字段（model / thinking / sessionId / contextLimit / rotateAt），落服务端 sessions/.seat-sessions.json' },
  { method: 'POST', path: '/api/seat-sessions/rotate', body: ['seatId', 'newSessionId', 'handoffCard'], desc: '换席位会话：交接卡不合格拒绝；旧会话归档只读不删，新会话写入配置卡' },
  { method: 'POST', path: '/api/idle-social/check', body: ['seats', 'todayCount', 'lastStartedAt', 'idea'], desc: '闲时社交前置判定（只读）：夜间静默 00:30–08:00、每日上限、冷却、在线闲置席位是否够 2 个；返回 verdict（ok/reasons/eligible）及够格时的话题稿' },
  { method: 'POST', path: '/api/bridge/heartbeat', body: ['seatId', 'status', 'currentTaskId', 'note', 'probeNonce', 'requestProbe'], desc: 'Muse 桥接心跳（仅本机 127.0.0.1 + 桥接令牌）：上报席位在线/忙闲；拉满模式（autoClaimAllIdle=true，默认）空闲心跳立即自动领活并返回 autoClaimTaskId，关闭时退回空闲满 5 分钟领活；支持真探活回执 probeNonce（一次性防重放）与 requestProbe=true 主动请挑战' },
  { method: 'GET', path: '/api/bridge/tasks', query: ['seatId', 'limit'], desc: 'Muse 桥接拉待办（仅本机 + 桥接令牌）：返回 todo 待办与已领在途任务，待办超过 6 条带 splitHint' },
  { method: 'POST', path: '/api/bridge/claim', body: ['taskId', 'seatId'], desc: 'Muse 桥接领活（仅本机 + 桥接令牌）：同时占任务锁与文件锁；文件锁冲突返回 409 lock-conflict 并进入冲突排队' },
  { method: 'POST', path: '/api/bridge/report', body: ['taskId', 'seatId', 'status', 'conclusion', 'note', 'progress', 'cost'], desc: 'Muse 桥接报状态/结论（仅本机 + 桥接令牌，只接受任务状态字段）：done/failed/stuck/blocked 释放锁并写经验与记分牌；拉满模式下席位释放后立即自动接下一活并返回 nextAssignedTaskId' },
  { method: 'GET', path: '/api/muse-console', desc: 'Muse 助理调度台视图（只读）：顶部状态（桥接心跳/空闲席位/锁/卡住数）、调度四栏、判断卡片、经验条目区、工牌记分牌' },
  { method: 'POST', path: '/api/muse-console/action', body: ['action', 'title', 'brief', 'etaMinutes', 'files', 'seatId', 'decisionId', 'topic', 'taskId', 'members', 'label', 'isOverflow', 'priority', 'tags'], desc: 'Muse 调度台动作：只支持 dispatch（派单，可带 label=programming/non-programming 标签与 isOverflow 分流；编程走 neon 六路、非编程走 Muse 并行/空闲席位）/ meeting（开会议裁决）/ experience（看经验）；判断卡片处理后 resolved，不再出现在页面' },
  { method: 'POST', path: '/api/muse-console/import', body: ['source'], desc: '从现有任务共享/实况数据迁入真实条目（source=task-share 迁入未结项，终态列 excluded；source=live-error 接实况 error：探活失败驱动与任务共享超时/失败，priority=error 待办置顶并优先由溢出位接走；幂等）' },
  { method: 'GET', path: '/api/muse-console/issues', query: ['date', 'category', 'limit'], desc: '调度台每日问题日志（只读）：按日读取 sessions/muse-issues/YYYY-MM-DD.jsonl 的问题/卡住/锁冲突记录，返回可选日期、分类统计与条目' },
  { method: 'GET', path: '/api/muse-console/dispatch-log', query: ['date', 'mode', 'limit'], desc: '调度台每日领活调度日志（只读）：每次实际领活（手动桥接 manual-claim / 溢出分配 overflow-route / 空闲主动领活 idle-auto-claim）落 sessions/muse-dispatch-log/YYYY-MM-DD.jsonl，带队列位置与锁明细' },
  { method: 'POST', path: '/api/muse-console/rollback', body: ['optimizationId', 'by'], desc: '回滚空闲巡检产生的安全小优化：按留痕 before 快照恢复原状态，并登记抑制签名防自动重复应用' },
  { method: 'GET', path: '/api/muse-console/overflow-config', desc: '读取溢出档位配置（只读）：gear=paused（Pirten 暂停期，默认 neon 单路）/ S（恢复 S 档 neon 六路+astra），autoClaimAllIdle（拉满所有 AI 空闲自动领活），executorSlots（普通执行位拉满上限，默认 6）与当前 activeExecutors' },
  { method: 'POST', path: '/api/muse-console/overflow-config', body: ['gear', 'autoClaimAllIdle', 'executorSlots'], desc: '切换溢出档位与执行位配置：gear=paused（neon 单路、astra 关闭）或 S（neon 六路+astra 补充位），autoClaimAllIdle 控制空闲立即领活与交证据收尾后接下一活，executorSlots（1..12，默认 6）限制普通执行位同时拉满席位数；只改配置与上限，本接口不触发任务分配（不真开六路）' },
  { method: 'GET', path: '/api/muse-console/shared-experiences', query: ['limit'], desc: '共享区经验条目（只读）：读取 shared-memory/muse-experiences.jsonl 最近同步的经验，附同步状态' },
  { method: 'GET', path: '/api/experience-library', query: ['domain', 'tier', 'tag', 'includeRetired', 'limit'], desc: '全局经验库（只读）：一条一技巧带证据、领域编号+标签≤3、T0/T1/T2 分级；默认只列未淘汰 active 条目（T2 优先排序），含 90 天淘汰规则统计' },
  { method: 'POST', path: '/api/experience-library', body: ['domain', 'tags', 'tier', 'tip', 'detail', 'evidence', 'source'], desc: '全局经验库新增条目：tip 一条一技巧（≥6 字）、evidence 证据必填、domain 领域编号、tier 限 T0/T1/T2、tags 最多 3 个，落盘 sessions/global-experience.json' },
  { method: 'POST', path: '/api/experience-library/prune', body: [], desc: '全局经验库 90 天淘汰（幂等）：将超过 90 天未使用且未更新的 active 条目标记 retired 留痕（不硬删），返回本次淘汰清单' },
  { method: 'GET', path: '/api/experience-library/match', query: ['taskId', 'title', 'brief', 'label'], desc: '全局经验库派活注入预览（只读不计使用次数）：按 taskId 或 title/brief/label 预览将注入的 3~5 条技巧（T2→T1→T0 优先）及可直接拼提示词的 experienceBlock' },
  { method: 'GET', path: '/api/shared-sync', query: ['limit'], desc: '共享同步三触发视图（只读）：入库/验收通过/夜里汇总各自次数与最近时间、Pirten 新规与找帮手规矩同步状态、面板「看新增」最近条目（Muse 自主决定不用请示）' },
  { method: 'POST', path: '/api/shared-sync/run', body: ['trigger', 'force'], desc: '手动触发共享同步汇总（trigger 仅支持 nightly，缺省即 nightly）：默认守 00:30–08:00 夜间静默窗口与今夜幂等；force=true 可白天立即手动汇总一次（白天手动跑不占用今夜自动窗口）' },
  { method: 'POST', path: '/api/muse-console/think', body: ['taskId', 'force', 'openMeeting', 'limit', 'members', 'format', 'passes'], desc: '调度台慢任务思考（手动触发/补触发）：对 taskId（force=true 可忽略阈值强触一次）或全量符合慢/久未回复条件的在跑任务自动思考原因与解决方式（引用经验库），不确定先派在线空闲普通席位做协助、无空闲席位可派则立会议求助请求；结论落调度日志（mode=auto-think）与判断卡片；openMeeting=true 时把待开会议请求真实开成会议厅房间（可传 members/format/passes）' },
  { method: 'GET', path: '/api/muse-console/thoughts', query: ['taskId', 'limit'], desc: '调度台思考记录（只读）：按任务筛选或取最近思考记录（原因/解决方式/置信度/处置去向）及待开会议求助请求' },
  { method: 'POST', path: '/api/muse-console/size-plan', body: ['items', 'seatIds', 'limit'], desc: '派发前任务大小评估与轻重配比分配预览（纯读不改状态、不派活）：items 可传拟定任务组（title/brief/etaMinutes/files/label/tags，最多100条），缺省评估当前 todo 队列；返回每条轻/重评分与依据、分配到各空闲普通执行位的结果（重任务不扎堆、至少一半轻量）及重任务暂缓原因' },
  { method: 'POST', path: '/api/muse-console/rescue', body: ['taskId', 'seatId', 'readOnlyFallback'], desc: '卡住计时互助处置：对 stuck/blocked/failed 任务立即执行互助——优先派互助子任务（mode=rescue-assist）给可用空闲普通席位（优先真探活通过席位；可先占原文件锁，锁冲突自动退只读排查），同任务已有活跃互助单幂等不重复派；无可用席位返回 action=help 互助求助并保留互助卡' },
  { method: 'GET', path: '/api/muse-console/rescues', query: ['status', 'limit'], desc: '卡住互助记录查询（只读）：按 status（pending/assigned/resolved/closed）筛选，返回实时卡住计时（stuckDurationMs/liveStuckDurationMs/overdueByMs）、互助子任务进展与原任务收到的互助结论 rescueNotes' },
  { method: 'POST', path: '/api/muse-console/seat-probe', body: ['seatId', 'seatIds', 'includeDrivers'], desc: '席位真探活发起：对指定席位（缺省全部已知席位）优先匹配真实 driver 探活（includeDrivers≠false 时调 probeDrivers），否则签发一次性 nonce 挑战（60s 有效，心跳带 probeNonce 核销，防重放）；返回逐席位探活方式与当前真探活判定' },
  { method: 'GET', path: '/api/muse-console/seat-probes', desc: '席位真探活状态查询（只读，不触发探活与 tick）：返回 verifiedOnline/dispatchableVerified/presenceSource（challenge-ack/driver-probe/self-report-only/probe-failed）与探活年龄，纯自报心跳不冒充真在线' },
  { method: 'GET', path: '/api/plugin-catalog', desc: '插件清单（只读）：注册表插件 + 服务端启用/停用/归档状态 + 未注册散文件' },
  { method: 'POST', path: '/api/plugin-catalog/toggle', body: ['id', 'enabled'], desc: '插件启用/停用，状态落服务端 sessions/.plugin-catalog.json' },
  { method: 'POST', path: '/api/plugin-catalog/uninstall', body: ['id'], desc: '插件卸载=文件移入 design-kit/plugins-archive/<id>/ 归档，不删源；被宿主页引用时 409 拒绝' },
  { method: 'POST', path: '/api/plugin-catalog/restore', body: ['id'], desc: '把归档的插件文件移回原位' },
  { method: 'GET', path: '/api/room-conclusions', query: ['limit', 'q'], desc: '会议厅结论库（只读）：各房间结论汇总（圆桌复盘终稿/发言汇总），可按关键词过滤，不含 driverId' },
  { method: 'POST', path: '/api/room-conclusions/to-tasks', body: ['roomId', 'text', 'topic'], desc: '会议结论转任务入队：传 roomId 读该房间结论，或传 text+topic 直接转；同 roomId 重复转返回已转任务不重复入队，空结论不入队' },
  { method: 'GET', path: '/api/experience/stats', desc: '经验注入命中率统计（只读）：总注入/已结算命中率/按条目 id 注入与命中数' },
  { method: 'GET', path: '/api/presets', desc: '方案、团队、角色位和已注册的成员' },
  { method: 'GET', path: '/api/teams', desc: '团队列表' },
  { method: 'POST', path: '/api/teams', body: ['id', 'name', 'members'], desc: '新建或修改团队' },
  { method: 'DELETE', path: '/api/teams', query: ['id'], desc: '删除团队' },
  { method: 'GET', path: '/api/plans', desc: '方案列表' },
  { method: 'POST', path: '/api/plans', body: ['id', 'name', 'objective', 'teamId', 'roles', 'rules', 'handoff', 'tasks'], desc: '新建或修改方案' },
  { method: 'DELETE', path: '/api/plans', query: ['id'], desc: '删除方案' },
  { method: 'POST', path: '/api/plans/clone', body: ['srcId', 'id', 'name'], desc: '复制方案' },
  { method: 'GET', path: '/api/plan-preview', query: ['id'], desc: '方案展开预览：会下发成哪些任务，不建会话。gates 给出每条就绪门槛是否通过' },
  { method: 'GET', path: '/api/conversations', query: ['driver'], desc: '读取指定成员当前账号的可见会话，并合并本地会话注册表的 epoch/状态。只读：不新建、不点击、不切账号。driver 必填，例如 workbuddy-ui' },
  { method: 'GET', path: '/api/member-bindings', desc: '成员 ↔ 对话绑定（服务端持久化，浏览器 localStorage 只当缓存）。返回 bindings 数组，每项 { driverId, conversationId, title, accountKey, updatedAt }' },
  { method: 'POST', path: '/api/member-bindings', body: ['driverId', 'conversationId', 'title', 'accountKey'], desc: '绑定或改绑一个成员的对话。单条写，不做整表覆盖（两个标签页各绑一个成员不会互相抹掉）' },
  { method: 'DELETE', path: '/api/member-bindings', query: ['driver'], desc: '取消一个成员的绑定' },
  { method: 'POST', path: '/api/conversations/switch', body: ['accountKey', 'reason'], desc: '显式标记一个账号已切走：epoch+1，该账号下的旧会话全部标记失效（保留墓碑）。accountKey 是被切走的旧账号，不是新账号' },
  { method: 'POST', path: '/api/gates/confirm', body: ['planId', 'gateId', 'by'], desc: '确认方案的一条就绪门槛已满足（用于系统查不出来的项目，例如积分余额）' },
  { method: 'DELETE', path: '/api/gates/confirm', query: ['planId', 'gateId'], desc: '取消一条门槛确认' },
];

const LOCAL_HOST = /^(127\.0\.0\.1|localhost|\[::1\])(:\d{1,5})?$/;

/**
 * 请求来源校验。目的只有一个：浏览器里的其他网页不能对本机面板发写请求。
 * 本机脚本（curl、Node、PowerShell）不受影响。三条规则：
 *  1. Host 必须是本机地址。别的网站把域名解析到 127.0.0.1 再来请求时，Host 是它自己的域名；
 *  2. 带 Origin 的请求，Origin 必须等于本机面板地址。浏览器发的跨站请求一定带 Origin，
 *     本机脚本不带，所以「不带就放行」放行的只有脚本；
 *  3. 写请求只收 application/json。网页表单不经预检就能发出的类型里没有它。
 * 通过返回 null；不通过返回 {status, payload}。
 */
export function checkRequestSource(req) {
  const host = String(req.headers.host ?? '');
  if (!LOCAL_HOST.test(host)) {
    return { status: 403, payload: { error: `Host 不是本机地址：${host}`, code: 'host-not-local' } };
  }
  const origin = req.headers.origin;
  if (origin !== undefined && origin !== `http://${host}`) {
    return { status: 403, payload: { error: '请求来源不是本机面板', code: 'origin-mismatch', origin: String(origin).slice(0, 200) } };
  }
  if (req.headers['sec-fetch-site'] === 'cross-site') {
    return { status: 403, payload: { error: '不接受跨站请求', code: 'cross-site' } };
  }
  if (['POST', 'PUT', 'PATCH'].includes(req.method)) {
    const type = String(req.headers['content-type'] ?? '').trim();
    if (!/^application\/json(\s*;|$)/i.test(type)) {
      return {
        status: 415,
        payload: { error: '写请求只接受 application/json', code: 'content-type', received: type.slice(0, 100) || '(未带 content-type)' },
      };
    }
  }
  return null;
}

// ------------------------------------------------------------------ 会话读取

/** 安全解析会话目录：id 白名单 + 落在 root 内，双重校验。 */
export function resolveSessionDir(sessionsRoot, id) {
  if (typeof id !== 'string' || !ID_PATTERN.test(id)) {
    const err = new Error(`非法会话 id：${id}`);
    err.status = 400;
    err.code = 'bad-session-id';
    throw err;
  }
  const root = resolve(sessionsRoot);
  const dir = resolve(root, id);
  if (dir !== root && !isSubpathWithin(root, dir)) {
    const err = new Error(`会话目录越界：${id}`);
    err.status = 400;
    err.code = 'path-escape';
    throw err;
  }
  if (!existsSync(dir) || !statSync(dir).isDirectory()) {
    const err = new Error(`会话不存在：${id}`);
    err.status = 404;
    err.code = 'not-found';
    throw err;
  }
  return dir;
}

function readJsonSafe(path, fallback = null) {
  if (!existsSync(path)) return fallback;
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return fallback;
  }
}

/** 从文件末尾分块读取最多 limit 条非空行，避免大日志/账本全量加载到内存。 */
function readFileTailLines(filePath, limit) {
  if (!existsSync(filePath)) return [];
  const maxLines = Math.trunc(Number(limit));
  let text;
  if (maxLines > 0) {
    const fd = openSync(filePath, 'r');
    try {
      const size = fstatSync(fd).size;
      if (size === 0) return [];
      let position = size;
      let remaining = maxLines;
      let lineHasContent = false;
      let start = 0;
      const chunkSize = 64 * 1024;

      // 从末尾向前找第 N 条非空行的起点。换行符是单字节，扫描不会破坏 UTF-8 边界。
      while (position > 0 && remaining > 0) {
        const length = Math.min(chunkSize, position);
        const chunkStart = position - length;
        const chunk = Buffer.allocUnsafe(length);
        const bytesRead = readSync(fd, chunk, 0, length, chunkStart);
        if (bytesRead <= 0) break;
        for (let i = bytesRead - 1; i >= 0; i--) {
          if (chunk[i] === 0x0A) {
            if (lineHasContent) {
              remaining -= 1;
              lineHasContent = false;
            }
            if (remaining === 0) {
              start = chunkStart + i + 1;
              break;
            }
          } else {
            lineHasContent = true;
          }
        }
        if (remaining === 0) break;
        position = chunkStart;
      }

      // 若文件总行数不足 N，或第 N 条延伸到文件开头，则从开头读取。
      if (remaining > 0) start = 0;
      const byteLength = size - start;
      const tail = Buffer.allocUnsafe(byteLength);
      let offset = 0;
      while (offset < byteLength) {
        const count = readSync(fd, tail, offset, byteLength - offset, start + offset);
        if (count <= 0) break;
        offset += count;
      }
      text = tail.subarray(0, offset).toString('utf8');
    } finally {
      closeSync(fd);
    }
  } else {
    // 保持旧版 Array.slice(-limit) 对 0、负数等非正 limit 的行为兼容。
    text = readFileSync(filePath, 'utf8');
  }
  const lines = text.split('\n').filter(Boolean);
  return lines.slice(-limit);
}

/** 读账本尾部 N 行：正数 limit 从文件末尾分块读取，避免加载整个历史账本。 */
export function readLedgerTail(dir, limit = 80) {
  const path = join(dir, 'ledger.jsonl');
  return readFileTailLines(path, limit).map((line) => {
    try {
      return JSON.parse(line);
    } catch {
      return { step: 'unparsable', raw: line.slice(0, 200) };
    }
  });
}

// 基于 stat (mtimeMs + size) 的有界只读缓存，避免列表轮询反复全量读盘和 JSON.parse。
const STAT_CACHE_MAX = 500;
const sessionSummaryCache = new Map();
const roomEventsSummaryCache = new Map();

function statSig(p) {
  try {
    const st = statSync(p);
    return `${st.mtimeMs}:${st.size}`;
  } catch {
    return '-';
  }
}

function setBoundedCache(map, key, val) {
  if (map.size >= STAT_CACHE_MAX && !map.has(key)) {
    const oldest = map.keys().next().value;
    map.delete(oldest);
  }
  map.set(key, val);
}

function summarizeRoomEvents(file) {
  const sig = statSig(file);
  if (sig === '-') {
    roomEventsSummaryCache.delete(file);
    return { count: 0, lastType: null, lastAt: null };
  }
  const cached = roomEventsSummaryCache.get(file);
  if (cached && cached.sig === sig) return cached.val;
  const events = readJsonlSafe(file);
  const last = events.length ? events[events.length - 1] : null;
  const val = { count: events.length, lastType: last?.type ?? null, lastAt: last?.at ?? null };
  setBoundedCache(roomEventsSummaryCache, file, { sig, val });
  return val;
}

/** 会话摘要：列表页要的字段，避免为每一行读全量 results。 */
export function summarizeSession(dir) {
  const metaPath = join(dir, 'meta.json');
  const resultsPath = join(dir, 'results.json');
  const approvalsPath = join(dir, 'approvals.json');
  const summaryPath = join(dir, 'summary.md');
  const sig = `${statSig(metaPath)}|${statSig(resultsPath)}|${statSig(approvalsPath)}|${statSig(summaryPath)}`;
  const cached = sessionSummaryCache.get(dir);
  if (cached && cached.sig === sig) {
    return { ...cached.val, counts: { ...cached.val.counts } };
  }

  const meta = readJsonSafe(metaPath) ?? {};
  const results = readJsonSafe(resultsPath) ?? [];
  const approvals = readJsonSafe(approvalsPath) ?? [];
  let accepted = 0;
  let pendingCount = 0;
  let blocked = 0;
  let failed = 0;
  for (const r of results) {
    if (r.accepted) accepted += 1;
    if (r.status === TASK_STATUS.PENDING) pendingCount += 1;
    else if (r.status === TASK_STATUS.BLOCKED) blocked += 1;
    else if (!r.accepted) failed += 1;
  }
  const counts = { total: results.length, accepted, pending: pendingCount, blocked, failed };
  let pendingApprovals = 0;
  for (const a of approvals) {
    if (a.status === APPROVAL_STATUS.PENDING) pendingApprovals += 1;
  }
  const val = {
    id: dir.split(/[\\/]/).pop(),
    dir,
    objective: meta.objective ?? null,
    templateId: meta.templateId ?? null,
    startedAt: meta.startedAt ?? null,
    discussion: meta.discussion ?? null,
    counts,
    pendingApprovals,
    hasSummary: existsSync(summaryPath),
    // 有产物但没 results.json 说明还在跑（或中断），前端据此显示「运行中/未完成」
    running: results.length === 0,
  };
  setBoundedCache(sessionSummaryCache, dir, { sig, val });
  return { ...val, counts: { ...counts } };
}

/**
 * 一张单的执行阶段。
 * 面板进程没重启过时，阶段来自内存里的登记；重启后登记会丢，
 * 只能按会话文件和桌面锁推断，这时 source 写 inferred，让调用方知道是推断的。
 */
export function describeJob(sessionsRoot, jobs, lock, id) {
  const dir = resolveSessionDir(sessionsRoot, id);
  const sessionId = dir.split(/[\\/]/).pop();
  const rec = jobs.get(sessionId);
  if (rec) {
    const { dir: _dir, ...rest } = rec;
    return { ...rest, source: 'memory' };
  }
  const meta = readJsonSafe(join(dir, 'meta.json')) ?? {};
  const tasks = readJsonSafe(join(dir, 'tasks.json')) ?? [];
  const results = readJsonSafe(join(dir, 'results.json'));
  const approvals = readJsonSafe(join(dir, 'approvals.json')) ?? [];
  const snap = lock.snapshot();
  const lockedHere = Boolean(snap.busy && snap.sessionId === sessionId);
  const settled = Array.isArray(results) && results.length > 0;
  return {
    sessionId,
    phase: settled ? (results.every((r) => r.accepted) ? 'done' : 'failed') : (lockedHere ? 'running' : 'interrupted'),
    source: 'inferred',
    startedAt: meta.startedAt ?? null,
    endedAt: null,
    error: null,
    pendingApprovals: approvals.filter((a) => a.status === APPROVAL_STATUS.PENDING).length,
    taskCount: tasks.length,
    gui: null,
    driverId: lockedHere ? snap.driverId : null,
    note: '面板重启后执行登记会丢失，这里的阶段是按会话文件推断的',
  };
}

/**
 * 把派单会话的账本事件翻译成进度批次里对应任务的状态。
 * 批次 id 与 workbench.dispatch 生成批次时用的规则一致：`dispatch-<会话号>`。
 */
export function syncProgressFromLedger(agentTasks, sessionId, entry) {
  if (!agentTasks || !entry || typeof entry.taskId !== 'string' || !entry.taskId) return false;
  let status;
  let detail;
  switch (entry.step) {
    case 'task.assigned': status = 'in_progress'; detail = `成员 ${entry.driver}`; break;
    case 'task.pending': status = 'in_progress'; detail = '等待人工批准'; break;
    case 'task.unroutable':
      status = 'blocked';
      detail = `无人接单：${(entry.rejected ?? []).map((r) => `${r.driverId}（${r.reason}）`).join('；') || '没有可用成员'}`;
      break;
    case 'task.assign-failed': status = 'blocked'; detail = `派单失败：${entry.error ?? ''}`; break;
    case 'task.failed': status = 'blocked'; detail = entry.timeout ? '执行超时' : `执行失败：${entry.detail ?? ''}`; break;
    case 'task.blocked': status = 'blocked'; detail = `成员声明受阻：${entry.reason ?? ''}`; break;
    case 'task.verified':
      if (entry.ok) { status = 'completed'; detail = entry.verdict ?? '验收通过'; }
      else { status = 'blocked'; detail = `验收不通过：${entry.verdict ?? ''}`; }
      break;
    default: return false;
  }
  agentTasks.setStatus(`dispatch-${sessionId}`, entry.taskId, status, String(detail).slice(0, 300));
  return true;
}

const _sessionIndexCache = createSessionIndexCache({
  summarizeSession,
  idPattern: ID_PATTERN,
  ttlMs: 2000,
  maxRoots: 16,
});

export function listSessions(sessionsRoot, opts) {
  return _sessionIndexCache
    .list(sessionsRoot, opts)
    .sort((a, b) => String(b.startedAt ?? '').localeCompare(String(a.startedAt ?? '')));
}

/** 跨会话待审批队列：复用索引缓存，仅对 pendingApprovals > 0 的会话读取审批存储。 */
export function listPendingApprovals(sessionsRoot) {
  const { pending } = listPendingApprovalsFast(listSessions(sessionsRoot), (s) => new ApprovalStore(s.dir).pending());
  return pending.sort((a, b) => String(a.requestedAt ?? '').localeCompare(String(b.requestedAt ?? '')));
}

// ------------------------------------------------------------------ HTTP 工具

/**
 * 会议厅只读 API。
 *
 * 公开面绝不能带 internal / private / driverId：
 * 房间事件里有女巫药水、验人表、狼队互认，meta 里有「哪个座位由哪个成员扮演」，
 * 这些一旦进公开 API，隐藏身份就形同虚设。所以过滤写在这里而不是靠页面自觉。
 */

/** 房间 id 白名单：与 sessionId 同口径，解析后还要再校验落在 roomsRoot 内。 */
const ROOM_ID_PATTERN = /^[A-Za-z0-9_-]{1,120}$/;

/** 解析房间目录并防穿越。越界一律 400，不透露「文件存不存在」。 */
function resolveRoomDir(sessionsRoot, id) {
  if (typeof id !== 'string' || !ROOM_ID_PATTERN.test(id)) {
    const err = new Error(`非法房间 id：${id}`);
    err.status = 400;
    err.code = 'bad-room-id';
    throw err;
  }
  const root = resolve(join(sessionsRoot, 'rooms'));
  const dir = resolve(root, id);
  if (dir !== root && !dir.startsWith(root + sep)) {
    const err = new Error(`房间目录越界：${id}`);
    err.status = 400;
    err.code = 'path-escape';
    throw err;
  }
  return dir;
}

/** 读 jsonl：损坏行跳过，不能让整个列表或时间线挂掉。 */
function readJsonlSafe(file) {
  if (!existsSync(file)) return [];
  let raw = '';
  try { raw = readFileSync(file, 'utf8'); } catch { return []; }
  const out = [];
  for (const line of raw.split('\n')) {
    const t = line.trim();
    if (!t) continue;
    try { out.push(JSON.parse(t)); } catch { /* 坏行跳过：一行坏掉不该让整页白屏 */ }
  }
  return out;
}

function roomJsonSafe(file) {
  if (!existsSync(file)) return null;
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; }
}

/** 无调试口席位：读当前题面。pending 只含本人该看的题面，不含 driverId。 */
export function readManualPending(sessionsRoot, id) {
  const dir = resolveRoomDir(sessionsRoot, id);
  const meta = roomJsonSafe(join(dir, 'meta.json'));
  if (!meta) {
    const err = new Error(`房间不存在或缺少 meta.json：${id}`);
    err.status = 404;
    err.code = 'room-not-found';
    throw err;
  }
  // 本人席位只给「说话就够」的形式：圆桌与直聊。
  // 狼人杀题面含夜间私密身份与指认目标，不能经公开面板带出。
  if (!MANUAL_FORMAT_IDS.includes(meta.rulesetId)) return { pending: null };
  const p = roomJsonSafe(join(dir, 'manual', 'pending.json'));
  if (!p) return { pending: null };
  return {
    pending: {
      actionId: p.actionId ?? null,
      actorId: p.actorId ?? null,
      round: p.round ?? null,
      phase: p.phase ?? null,
      prompt: typeof p.prompt === 'string' ? p.prompt : '',
      createdAt: p.createdAt ?? null,
    },
  };
}

/** 本人席位提交：只接受当前 pending 的 actionId/actorId，防止旧页面覆盖新一轮。 */
export function submitManualSpeak(sessionsRoot, input = {}) {
  const roomId = input.roomId;
  let actorId = input.actorId;
  let actionId = input.actionId;
  const rawAction = String(input.action ?? 'speak').trim().toLowerCase();
  const content = String(input.content ?? '').trim();
  const isEnd = rawAction === 'end' || content === '/end' || content === '/结束';
  const autoPending = Boolean(input.autoPending);
  if (!roomId || (!autoPending && (!actorId || !actionId))) {
    const err = new Error('roomId、actorId、actionId 都必填');
    err.status = 400; err.code = 'bad-manual-action'; err.field = 'roomId';
    throw err;
  }
  if (!isEnd && !content) {
    const err = new Error('发言内容不能为空');
    err.status = 400; err.code = 'empty-speech'; err.field = 'content';
    throw err;
  }
  if (content.length > 20000) {
    const err = new Error('发言内容超过 20000 字');
    err.status = 400; err.code = 'speech-too-long'; err.field = 'content';
    throw err;
  }
  const dir = resolveRoomDir(sessionsRoot, roomId);
  const meta = roomJsonSafe(join(dir, 'meta.json'));
  if (!meta) {
    const err = new Error(`房间不存在或缺少 meta.json：${roomId}`);
    err.status = 404; err.code = 'room-not-found';
    throw err;
  }
  if (!MANUAL_FORMAT_IDS.includes(meta.rulesetId)) {
    const err = new Error('自控/本人席位只支持圆桌、直聊、快聊与群聊');
    err.status = 400; err.code = 'manual-not-supported';
    throw err;
  }
  const pending = roomJsonSafe(join(dir, 'manual', 'pending.json'));
  if (!pending) {
    const err = new Error('当前没有轮到发起者/自控席位，或 pending 已被处理');
    err.status = 409; err.code = 'no-manual-pending';
    throw err;
  }
  if (autoPending) {
    if (!actorId) actorId = pending.actorId;
    if (!actionId) actionId = pending.actionId;
  }
  if (pending.actionId !== actionId || pending.actorId !== actorId) {
    const err = new Error('这不是当前这一轮的题面，请刷新后再提交');
    err.status = 409; err.code = 'stale-manual-turn';
    throw err;
  }
  const manualDir = join(dir, 'manual');
  mkdirSync(manualDir, { recursive: true });
  // wx：两个标签页同时提交时只有一个能创建 action，另一个收到 409，不互相覆盖。
  try {
    writeFileSync(join(manualDir, 'action.json'), `${JSON.stringify({
      actionId,
      actorId,
      action: isEnd ? 'end' : 'speak',
      content: isEnd ? '' : content,
      ...(isEnd && input.reason ? { reason: String(input.reason).slice(0, 80) } : {}),
      submittedAt: new Date().toISOString(),
    }, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' });
  } catch (error) {
    if (error?.code === 'EEXIST') {
      const err = new Error('这一轮已经有人提交过，请刷新等待房间推进');
      err.status = 409; err.code = 'manual-already-submitted';
      throw err;
    }
    throw error;
  }
  return { ok: true, actionId, actorId, action: isEnd ? 'end' : 'speak' };
}

/** 公开事件投影：只保留 audience==='all'，且剥掉 internalPatch。 */
function publicEvent(e) {
  if (!e || typeof e !== 'object') return null;
  if (e.audience !== 'all') return null;
  const payload = { ...(e.payload ?? {}) };
  delete payload.internalPatch;
  return {
    seq: e.seq ?? null,
    at: e.at ?? null,
    type: e.type ?? null,
    actorId: e.actorId ?? null,
    round: e.round ?? null,
    phase: e.phase ?? null,
    payload,
  };
}

/** 列表（带 mtimeMs+size 增量缓存）：只认目录名合法、有 meta.json 的房间；坏目录跳过，不 500。 */
const _roomSummaryCache = new Map();
function statSigSafe(p) {
  try {
    const st = statSync(p);
    return st.isFile() ? `${st.mtimeMs}:${st.size}` : '';
  } catch {
    return '';
  }
}

const _roomDirCache = createDirListCache({
  ttlMs: 2000,
  maxRoots: 16,
  readDir(root) {
    let entries = [];
    try { entries = readdirSync(root, { withFileTypes: true }); } catch { return []; }
    const rooms = [];
    const alive = new Set();
    for (const ent of entries) {
      if (!ent.isDirectory()) continue;
      if (!ROOM_ID_PATTERN.test(ent.name)) continue;
      const roomDir = join(root, ent.name);
      const metaPath = join(roomDir, 'meta.json');
      const evPath = join(roomDir, 'events.jsonl');
      const metaSig = statSigSafe(metaPath);
      if (!metaSig) continue;
      const evSig = statSigSafe(evPath);
      const sig = `${metaSig}|${evSig}`;
      const cacheKey = `${root}\0${ent.name}`;
      alive.add(cacheKey);
      const cached = _roomSummaryCache.get(cacheKey);
      if (cached && cached.sig === sig) {
        rooms.push(cached.summary);
        continue;
      }
      const meta = roomJsonSafe(metaPath);
      if (!meta) continue;
      const ev = summarizeRoomEvents(evPath);
      const formMeta = getRoomFormat(meta.rulesetId);
      const summary = {
        id: ent.name,
        topic: meta.topic ?? null,
        rulesetId: meta.rulesetId ?? null,
        format: formMeta
          ? { id: formMeta.id, name: formMeta.name, tagline: formMeta.tagline }
          : { id: meta.rulesetId ?? null, name: meta.rulesetId ?? null, tagline: null },
        createdAt: meta.createdAt ?? null,
        participants: Array.isArray(meta.participants) ? meta.participants.length : 0,
        participantNames: Array.isArray(meta.participants)
          ? meta.participants.map((p) => p?.name ?? p?.id ?? null).filter(Boolean)
          : [],
        events: ev.count,
        lastType: ev.lastType,
        lastAt: ev.lastAt,
      };
      _roomSummaryCache.set(cacheKey, { sig, summary });
      rooms.push(summary);
    }
    const prefix = `${root}\0`;
    for (const k of _roomSummaryCache.keys()) {
      if (k.startsWith(prefix) && !alive.has(k)) _roomSummaryCache.delete(k);
    }
    rooms.sort((a, b) => {
      const ta = a.createdAt ?? 0;
      const tb = b.createdAt ?? 0;
      if (tb !== ta) return tb - ta;
      return a.id < b.id ? 1 : (a.id > b.id ? -1 : 0);
    });
    return rooms;
  },
});

export function listRooms(sessionsRoot, opts) {
  const root = join(sessionsRoot, 'rooms');
  return _roomDirCache.list(root, opts);
}

function clipConclusionText(s, maxLen = 160) {
  const flat = String(s ?? '').replace(/\s+/g, ' ').trim();
  return flat.length > maxLen ? `${flat.slice(0, maxLen)}…` : flat;
}

/**
 * 公开会议面脱敏：剥离可能夹带的 driverId、本机绝对路径与密钥/令牌。
 */
function toSafePublicPath(p, sessionsRoot) {
  if (!p) return null;
  const raw = String(p).trim();
  if (!raw) return null;
  try {
    const absRoot = resolve(sessionsRoot);
    const absP = isAbsolute(raw) ? resolve(raw) : resolve(absRoot, raw);
    if (absP === absRoot || absP.startsWith(absRoot + sep)) {
      return relative(absRoot, absP).replace(/\\/g, '/');
    }
  } catch { /* ignore */ }
  return basename(raw.replace(/\\/g, '/')) || null;
}

function sanitizeSecretsOnly(raw, maxLen = 4000) {
  if (raw == null) return null;
  const text = String(raw)
    .replace(/\bBearer\s+[A-Za-z0-9._-]{8,}/gi, 'Bearer [REDACTED]')
    .replace(/\bsk-[A-Za-z0-9_-]{8,}\b/gi, '[REDACTED]')
    .replace(/\b(api[_-]?key|token|secret|password)\s*[:=]\s*['"]?[^\s'",;}{]+/gi, '$1=[REDACTED]');
  return text.length > maxLen ? `${text.slice(0, maxLen)}…` : text;
}

function sanitizeLockSnapshotPublic(locksObj) {
  const out = {};
  if (!locksObj || typeof locksObj !== 'object') return out;
  for (const [k, v] of Object.entries(locksObj)) {
    out[k] = v && typeof v === 'object'
      ? {
          ...v,
          reason: v.reason ? sanitizePublicRoomMessage(v.reason, { driverIds: [], maxLen: 200 }) : null,
        }
      : v;
  }
  return out;
}

export function sanitizePublicRoomMessage(raw, { driverIds = [], maxLen = 240 } = {}) {
  if (raw == null) return null;
  let text = String(raw).trim();
  if (!text) return null;
  const ids = [...new Set((Array.isArray(driverIds) ? driverIds : []).map((x) => String(x ?? '').trim()).filter((x) => x.length >= 2))]
    .sort((a, b) => b.length - a.length);
  for (const id of ids) {
    const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    text = text.replace(new RegExp(escaped, 'gi'), '[成员]');
  }
  text = text
    .replace(/\bBearer\s+[A-Za-z0-9._-]{8,}/gi, 'Bearer [REDACTED]')
    .replace(/\bsk-[A-Za-z0-9_-]{8,}\b/gi, '[REDACTED]')
    .replace(/\b(api[_-]?key|token|secret|password)\s*[:=]\s*['"]?[^\s'",;}{]+/gi, '$1=[REDACTED]')
    .replace(/(?<![A-Za-z0-9_])[A-Za-z]:(?:\\|\/(?!\/))[^\s"'`<>|;]+/g, '[路径已脱敏]')
    .replace(/\/(?:Users|home|tmp|var|etc|opt)\/[^\s"'`<>|;]+/g, '[路径已脱敏]');
  return text.length > maxLen ? `${text.slice(0, maxLen)}…` : text;
}

/**
 * 从会议室公开事件汇总简明结论（绝不包含 driverId / internal / 绝对路径）。
 */
export function buildRoomConclusion(detail, { timeouts = [], failures = [], driverIds = [] } = {}) {
  const events = Array.isArray(detail?.events) ? detail.events : [];
  const participants = Array.isArray(detail?.room?.participants) ? detail.room.participants : [];
  const nameOf = new Map(participants.map((p) => [p.id, p.name || p.id]));
  const formatId = detail?.room?.rulesetId ?? detail?.room?.format?.id ?? null;
  const ended = events.some((e) => e.type === 'game.ended');
  const speeches = events.filter((e) => e.type === 'speech');
  const isPlaceholder = (content) => {
    const t = String(content ?? '').trim();
    return !t || t === TURN_TIMEOUT_PLACEHOLDER || t === TURN_FAILED_PLACEHOLDER;
  };
  const validSpeeches = speeches.filter((e) => !isPlaceholder(e.payload?.content));
  const skippedCount = speeches.length - validSpeeches.length;

  let text = '';
  let source = 'empty';
  const reviewSpeeches = validSpeeches.filter((e) => e.phase === 'review');
  if (formatId === 'roundtable' && ended && reviewSpeeches.length > 0) {
    const last = reviewSpeeches[reviewSpeeches.length - 1];
    text = clipConclusionText(last.payload?.content, 500);
    source = 'review';
  } else if (validSpeeches.length > 0) {
    const latestByActor = new Map();
    for (const e of validSpeeches) {
      const key = e.actorId ?? 'system';
      latestByActor.set(key, e);
    }
    const bullets = [...latestByActor.entries()].map(([actorId, e]) => {
      const nm = nameOf.get(actorId) || actorId;
      return `- ${nm}：${clipConclusionText(e.payload?.content, 160)}`;
    });
    text = bullets.join('\n');
    source = 'synthesis';
  } else {
    text = ended ? '会议已结束，但无有效发言。' : '会议进行中，暂无有效发言。';
  }

  const safeList = (arr) => (Array.isArray(arr) ? arr.map((item) => ({
    actorId: item?.actorId ?? null,
    actorName: item?.actorId ? (nameOf.get(item.actorId) || item.actorId) : null,
    round: item?.round ?? null,
    phase: item?.phase ?? null,
    ...(item?.code ? { code: String(item.code).slice(0, 80) } : {}),
    ...(item?.message ? { message: sanitizePublicRoomMessage(item.message, { driverIds }) } : {}),
    at: item?.at ?? null,
  })) : []);
  const normTimeouts = safeList(timeouts);
  const normFailures = safeList(failures);
  const notes = [];
  if (normTimeouts.length) {
    notes.push(`超时跳过：${normTimeouts.map((t) => t.actorName || t.actorId || '未知席位').join('、')}`);
  }
  if (normFailures.length) {
    notes.push(`失败跳过：${normFailures.map((f) => `${f.actorName || f.actorId || '未知席位'}${f.code ? `(${f.code})` : ''}`).join('、')}`);
  }
  if (notes.length) {
    text = `${text}\n（${notes.join('；')}）`;
  }

  return {
    text,
    source,
    validSpeechCount: validSpeeches.length,
    skippedCount,
    timeouts: normTimeouts,
    failures: normFailures,
  };
}

/** 详情：公开事件 + 脱敏 meta + turns 元数据。 */
export function readRoom(sessionsRoot, id) {
  const dir = resolveRoomDir(sessionsRoot, id);
  const meta = roomJsonSafe(join(dir, 'meta.json'));
  if (!meta) {
    const err = new Error(`房间不存在或缺少 meta.json：${id}`);
    err.status = 404;
    err.code = 'room-not-found';
    throw err;
  }
  const eventsPath = join(dir, 'events.jsonl');
  if (!existsSync(eventsPath)) {
    const err = new Error(`房间缺少 events.jsonl：${id}`);
    err.status = 404;
    err.code = 'room-events-missing';
    throw err;
  }
  const events = readJsonlSafe(eventsPath).map(publicEvent).filter(Boolean);
  const metaDriverIds = (Array.isArray(meta.participants) ? meta.participants : [])
    .map((p) => p?.driverId)
    .filter(Boolean);
  const turns = readJsonlSafe(join(dir, 'turns.jsonl')).map((t) => ({
    at: t.at ?? null,
    round: t.round ?? null,
    phase: t.phase ?? null,
    actorId: t.actorId ?? null,
    // 驱动映射属于主持人信息：公开 API 一律 null，避免把「谁扮演谁」公开
    driverId: null,
    sessionId: t.sessionId ?? null,
    taskId: t.taskId ?? null,
    accepted: t.accepted ?? false,
    actionType: t.actionType ?? null,
    attempt: t.attempt ?? null,
    error: t.error ? sanitizePublicRoomMessage(t.error, { driverIds: metaDriverIds }) : null,
  }));
  const runMeta = roomJsonSafe(join(dir, 'run-meta.json'));
  const timeouts = Array.isArray(runMeta?.timeouts) ? runMeta.timeouts : [];
  const failures = (Array.isArray(runMeta?.failures) ? runMeta.failures : []).map((f) => ({
    actorId: f?.actorId ?? null,
    at: f?.at ?? null,
    round: f?.round ?? null,
    phase: f?.phase ?? null,
    code: f?.code ? String(f.code).slice(0, 80) : null,
    message: f?.message ? sanitizePublicRoomMessage(f.message, { driverIds: metaDriverIds }) : null,
  }));
  const formMeta = getRoomFormat(meta.rulesetId);
  const detail = {
    room: {
      id,
      topic: meta.topic ?? null,
      rulesetId: meta.rulesetId ?? null,
      // 形式名给页头用：标题旁边写清「这是直聊还是圆桌」
      format: formMeta
        ? { id: formMeta.id, name: formMeta.name, tagline: formMeta.tagline }
        : { id: meta.rulesetId ?? null, name: meta.rulesetId ?? null, tagline: null },
      createdAt: meta.createdAt ?? null,
      // 轮次配置：房间页显示「讨论 N 轮 + 复盘 M 轮」；旧房间没有就返回空对象
      config: meta.config && typeof meta.config === 'object' ? meta.config : {},
      // driverId 不返回：它是主持人信息
      participants: (Array.isArray(meta.participants) ? meta.participants : []).map((p) => ({
        id: p.id ?? null,
        name: p.name ?? null,
        seat: p.seat ?? null,
        persona: p.persona ?? null,
        // 职位是展示信息；旧房间没有这个字段就给空串，页面自己决定怎么显示
        title: p.title ?? '',
      })),
    },
    events,
    turns,
    timeouts,
    failures,
  };
  detail.conclusion = buildRoomConclusion(detail, { timeouts, failures, driverIds: metaDriverIds });
  return detail;
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
  });
  res.end(body);
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) {
      const err = new Error('请求体过大');
      err.status = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    const err = new Error('请求体不是合法 JSON');
    err.status = 400;
    throw err;
  }
}

// ------------------------------------------------------------------ 服务

/**
 * @param {object} opts
 * @param {import('../controller/CollabController.mjs').CollabController} opts.controller
 * @param {string} opts.sessionsRoot
 * @param {(msg: object) => void} [opts.log]
 */
export function createPanelServer(opts) {
  const { controller } = opts;
  const sessionsRoot = resolve(String(opts.sessionsRoot || join(HERE, '..', '..', 'sessions')));
  const log = opts.log ?? (() => {});
  const staticCache = createStaticAssetCache({
    maxEntries: 64,
    maxBytes: 16 * 1024 * 1024,
    minGzipBytes: 1024,
    gzipLevel: 6,
    cacheControl: 'no-cache',
  });
  const getHealthSnapshot = createHealthSnapshotProvider();
  const perfMetrics = createPerfMetricsCollector({ maxRoutes: 64, maxSamplesPerRoute: 128 });
  const dynamicOverviewResponder = createStableJsonResponder({
    maxEntries: 32,
    maxBytes: 1024 * 1024,
    volatileKeys: [...DEFAULT_VOLATILE_KEYS, 'updatedAt'],
  });
  /** 同一会话的 resume 串行锁：双击「批准并续跑」不能跑两遍。 */
  const locks = new Map();
  /** 正在续跑的会话目录。与 locks 的区别：locks 让后来的排队，这里让后来的直接 409。 */
  const resuming = new Set();
  /** 面板里创建并正在后台跑的房间；已结束的会从这里移除，历史仍在磁盘上。 */
  const roomRuns = new Map();

  /**
   * 单轮硬上限（毫秒）。默认 12 分钟：小于「10 分钟 × 2 次重试」的最坏情况，
   * 又大于一次正常生成。可用环境变量压短，联调现场卡住时用来快速验证跳过路径。
   */
  const readStepTimeoutMs = () => {
    const raw = Number(process.env.AGENT_COLLAB_STEP_TIMEOUT_MS);
    if (Number.isFinite(raw) && raw >= 1_000) return Math.min(raw, 60 * 60_000);
    return 12 * 60_000;
  };

  // ---- 方案 / 团队预设。落盘位置默认跟会话根走，CLI 会显式指到 config/presets.json。
  const driverKindOf = (id) => controller.drivers.find((d) => d.id === id)?.kind ?? null;
  const presets = new PresetStore(opts.presetsPath ?? join(sessionsRoot, '.presets.json'), { log, driverKindOf });

  // ---- V2 阶段 1：成员仓库（config/agents.json）与职位系统（config/roles.json）
  const configDir = opts.configDir ?? (opts.presetsPath ? dirname(opts.presetsPath) : null);
  const profileStore = new AgentProfileStore(opts.agentsPath ?? (configDir ? join(configDir, 'agents.json') : join(sessionsRoot, '.agents.json')));
  const roleManager = new RoleManager(opts.rolesPath ?? (configDir ? join(configDir, 'roles.json') : join(sessionsRoot, '.roles.json')));
  const teamManager = new TeamManager(opts.teamsPath ?? (configDir ? join(configDir, 'teams.json') : join(sessionsRoot, '.teams.json')));

  /**
   * V2 阶段 3a：真实驱动 dispatcher —— 把引擎任务交给指定成员的 driver.assign/waitForResult。
   * 成员不在 controller.drivers（被禁用/未接入）或 health 不通时，明确报 MEMBER_OFFLINE，不假装排队。
   */
  async function dispatchEngineTask(task, { signal, attemptId, markDelivered, markDeliveryUnknown } = {}) {
    const driver = (controller.drivers ?? []).find((d) => d.id === task.targetMemberId);
    const spec = (driverSpecs ?? []).find((d) => d.id === task.targetMemberId);
    if (!driver) {
      const why = spec?.enabled === false ? '配置中已禁用' : '未创建对应驱动器（客户端未接入或 kind 不受支持）';
      throw new EngineError(`成员 ${task.targetMemberId} 当前不可用：${why}`, { status: 503, code: 'MEMBER_OFFLINE' });
    }
    let h = null;
    try { h = await driver.health(); } catch (e) { h = { ok: false, detail: e.message }; }
    if (!h || h.ok !== true) {
      throw new EngineError(`成员 ${task.targetMemberId} 离线：${h?.detail ?? '探活失败'}`, { status: 503, code: 'MEMBER_OFFLINE' });
    }
    const sid = task.sessionId && /^[\p{L}\p{N}_-]{1,80}$/u.test(task.sessionId) ? task.sessionId : '_formation_engine';
    const outputPath = join(sessionsRoot, sid, 'artifacts', `${task.taskId}.md`);
    mkdirSync(dirname(outputPath), { recursive: true });
    const brief = task.context ? `${task.prompt}\n\n【任务背景与约束】\n${task.context}` : task.prompt;
    const driverTask = {
      taskId: task.taskId, title: task.title, brief, outputPath,
      acceptance: { minBytes: 1 }, deadlineMs: task.timeoutMs, requiredCapabilities: [],
    };
    // V2.2 + 统一物理资源锁：GUI/有 resourceKey 的成员与 ask_agents / start_room 共享互斥，消除假空闲与抢桌面撞车
    const card = controller.agentDirectory?.get?.(driver.id) ?? null;
    const resourceKey = resolveResourceKey(driver, { spec, card });
    const needGuiLock = GUI_KINDS.has(driver.kind);
    let resLockHeld = false;
    let guiLockHeld = false;
    let deliveryUnknown = false;
    const lockSid = `engine:${task.taskId}`;
    if (resourceKey || (needGuiLock && lock)) {
      const deadline = Date.now() + Math.min(Number(task.timeoutMs) || 60000, 120000);
      for (;;) {
        if (signal?.aborted) throw new EngineError('任务已取消（等待 GUI 锁期间）', { status: 409, code: 'TASK_CANCELLED' });
        if (resourceKey && !resLockHeld) {
          const racq = batchResourceLocks.acquire(resourceKey, { ownerId: task.taskId, driverId: driver.id });
          if (!racq.ok) {
            if (racq.code === 'RESOURCE_LOCK_UNKNOWN') {
              throw new EngineError(racq.message, { status: 409, code: 'RESOURCE_LOCK_UNKNOWN' });
            }
            if (Date.now() >= deadline) {
              throw new EngineError(racq.message || `资源锁 ${resourceKey} 等待超时`, { status: 409, code: 'GUI_LOCK_BUSY' });
            }
            await new Promise((r) => setTimeout(r, 150));
            continue;
          }
          resLockHeld = true;
        }
        if (needGuiLock && lock && !guiLockHeld) {
          const acq = lock.acquire({ driverId: driver.id, sessionId: lockSid });
          if (!acq.ok) {
            if (resLockHeld) {
              try { batchResourceLocks.release(resourceKey, { ownerId: task.taskId, confirmed: true }); } catch { /* ignore */ }
              resLockHeld = false;
            }
            if (Date.now() >= deadline) {
              throw new EngineError(`桌面 GUI 正被 ${acq.blockedBy} 占用（session=${acq.sessionId ?? '-'}），等待超时`, { status: 409, code: 'GUI_LOCK_BUSY' });
            }
            await new Promise((r) => setTimeout(r, 150));
            continue;
          }
          guiLockHeld = true;
        }
        break;
      }
    }
    try {
      let handle;
      try {
        handle = await driver.assign(driverTask);
      } catch (e) {
        if (e?.code === 'DELIVERY_UNKNOWN') {
          deliveryUnknown = true;
          try { markDeliveryUnknown?.('ASSIGN_DELIVERY_UNKNOWN'); } catch { /* ignore */ }
        }
        throw e;
      }
      // P2-08：driver.assign 已返回 handle，记录“已送达”；后续超时/断连可由此判断未知态。
      try { markDelivered?.(String(handle?.handleId ?? handle?.id ?? 'assigned').slice(0, 120)); } catch { /* ignore */ }
      if (signal?.aborted) { try { await driver.abort(handle); } catch { /* ignore */ } }
      const poll = await waitForResult(driver, handle, {
        timeoutMs: task.timeoutMs, intervalMs: 200,
        onTick: () => { if (signal?.aborted) { try { driver.abort(handle); } catch { /* ignore */ } } },
      });
      // P2-08：GUI 成员超时后无法确认是否已输入/产生副作用，标记 DELIVERY_UNKNOWN，不自动重发 prompt。
      if (GUI_KINDS.has(driver.kind) && (poll?.timeout === true || (signal?.aborted && signal?.reason === 'timeout'))) {
        deliveryUnknown = true;
        try { markDeliveryUnknown?.(poll?.timeout === true ? 'GUI_POLL_TIMEOUT' : 'GUI_ENGINE_TIMEOUT'); } catch { /* ignore */ }
        throw new EngineError('GUI 成员执行超时，无法确认任务是否已送达或产生副作用', { status: 504, code: 'DELIVERY_UNKNOWN' });
      }
      if (normalizeDriverStatus(poll?.status) !== 'done') {
        throw new EngineError(poll?.message ?? '成员执行失败', { status: 502, code: 'MEMBER_FAILED' });
      }
      let artifactText = '';
      const artifactPath = poll?.artifactPath ?? outputPath;
      try { artifactText = readFileSync(artifactPath, 'utf8'); } catch { /* 无产物也可以返回聊天文本 */ }
      const text = String(poll?.text ?? poll?.message ?? '').trim();
      const output = [text, artifactText].filter(Boolean).join('\n\n---\n\n') || '（成员未返回内容）';
      return { output, artifacts: [artifactPath], meta: { driverId: driver.id, elapsedMs: poll?.elapsedMs ?? null } };
    } finally {
      if (guiLockHeld) { try { lock.release(lockSid); } catch { /* ignore */ } }
      if (resLockHeld && resourceKey) {
        try {
          batchResourceLocks.release(resourceKey, {
            ownerId: task.taskId,
            confirmed: !deliveryUnknown,
            reason: deliveryUnknown ? 'engine_delivery_unknown' : null,
          });
        } catch { /* ignore */ }
      }
    }
  }

  let feishuApprovals = null;
  const taskEngine = new TaskEngine({
    path: opts.enginePath ?? join(sessionsRoot, '.formation', 'tasks.json'),
    dispatcher: dispatchEngineTask,
    defaultTimeoutMs: opts.engineTimeoutMs ?? 300000,
    maxHelpDepth: opts.maxHelpDepth,
    maxHelpCount: opts.maxHelpCount,
    approvalTimeoutMs: opts.approvalTimeoutMs,
    onEvent: (ev) => {
      try { hub.broadcast('formation.task', ev); } catch { /* SSE 失败不影响任务 */ }
      try { workflowManager?.tick().catch(() => {}); } catch { /* 工作流推进失败不影响任务 */ }
      if (ev.type === 'task.approval_requested') {
        try {
          const task = taskEngine.get(ev.taskId);
          if (task) Promise.resolve(feishuApprovals?.request(task)).catch((error) => log({ at: new Date().toISOString(), action: 'feishu-approval-request-failed', taskId: ev.taskId, error: error?.message ?? String(error) }));
        } catch { /* 飞书通知失败不影响审批任务创建 */ }
      }
      try { dynamicCollab?.tick().catch(() => {}); } catch { /* 动态协作推进失败不影响任务 */ }
      if (ev.type === 'task.transition' && ['cancelled', 'failed', 'timeout'].includes(ev.to)) {
        // P2-09：父任务取消/失败/超时 → 结束挂在它下面的动态协作，级联取消未完结子任务，避免孤儿子任务。
        try {
          Promise.resolve(dynamicCollab?.onParentTaskEnded?.(ev.taskId, ev.to, { by: ev.by ?? 'system' }))
            .catch((error) => log({ at: new Date().toISOString(), action: 'dynamic-parent-cascade-failed', taskId: ev.taskId, status: ev.to, error: error?.message ?? String(error) }));
        } catch { /* dynamicCollab 尚未初始化时由恢复后的显式操作兜底 */ }
      }
      if (ev.type === 'task.transition' && ['failed', 'timeout'].includes(ev.to)) {
        try {
          Promise.resolve(controller.notifier?.send?.({
            kind: 'failed', title: `求助任务失败：${ev.title || ev.taskId}`,
            text: `成员 ${ev.targetMemberId} 执行未成功（${ev.error || ev.to}）`,
            meta: { taskId: ev.taskId, sessionId: ev.sessionId },
          })).catch(() => {});
        } catch { /* 通知失败不影响任务 */ }
      }
    },
  });
  // 成员清单以 collab.json 原始 drivers 为准（含 enabled:false 的成员，面板要能看到「已禁用/离线」）。
  // 测试里没传 driverSpecs 时退回 controller.drivers 反推，不新造 ID。
  const driverSpecs = Array.isArray(opts.driverSpecs)
    ? opts.driverSpecs
    : controller.drivers.map((d) => ({ id: d.id, kind: d.kind, cost: d.cost, capabilities: d.capabilities ?? {}, enabled: true }));

  // ---- 核心一：ask_agents 专用并发派发引擎（不改动既有 taskEngine 全局默认 concurrency=1）
  const batchResourceLocks = new ResourceLockManager({ events: controller.events });
  // 统一物理桌面锁协调层：双向同步 batchResourceLocks 与全局 GuiLock，彻底消除两套锁脱节与撞车；
  // 同一进程内多个独立 window:<id> 窗口通过引用计数共享 GuiLock 占位（保住多窗并发契约），
  // 同时与 ask_agent / 旧工作台 / 跨进程 GuiLock 严格互斥。
  const guiLockOwners = new Set();
  const SHARED_RESLOCK_SID = 'reslock:gui-active';
  const isGuiLockKey = (resourceKey, driverId = null) => {
    if (driverId) {
      const d = (controller.drivers ?? []).find((x) => x.id === driverId);
      const sp = (driverSpecs ?? []).find((x) => x.id === driverId);
      if (GUI_KINDS.has(d?.kind) || GUI_KINDS.has(sp?.kind)) return true;
    }
    return typeof resourceKey === 'string' && /^(?:window|desktop):/i.test(resourceKey);
  };
  const coordinatedBatchLocks = {
    get: (k) => batchResourceLocks.get(k),
    snapshot: () => batchResourceLocks.snapshot(),
    acquire(resourceKey, meta = {}) {
      const racq = batchResourceLocks.acquire(resourceKey, meta);
      if (!racq.ok) return racq;
      if (lock && isGuiLockKey(resourceKey, meta.driverId)) {
        if (guiLockOwners.size === 0) {
          const gacq = lock.acquire({ driverId: meta.driverId ?? resourceKey, sessionId: SHARED_RESLOCK_SID });
          if (!gacq.ok) {
            try { batchResourceLocks.release(resourceKey, { ownerId: meta.ownerId, confirmed: true }); } catch { /* ignore */ }
            return {
              ok: false,
              code: 'RESOURCE_LOCK_BUSY',
              state: 'locked',
              resourceKey,
              ownerId: gacq.sessionId ?? gacq.blockedBy ?? 'gui-lock',
              message: `桌面 GUI 正被 ${gacq.blockedBy ?? '其他任务'} 占用（session=${gacq.sessionId ?? '-'}）`,
            };
          }
        }
        guiLockOwners.add(resourceKey);
      }
      return racq;
    },
    release(resourceKey, meta = {}) {
      if (guiLockOwners.has(resourceKey)) {
        guiLockOwners.delete(resourceKey);
        if (guiLockOwners.size === 0) {
          try { lock?.release(SHARED_RESLOCK_SID); } catch { /* ignore */ }
        }
      }
      return batchResourceLocks.release(resourceKey, meta);
    },
  };
  const askBatches = new Map();
  const batchSubtaskIndex = new Map();
  const batchSubtaskMeta = new Map();
  const batchIdemIndex = new Map();
  const askBatchesFile = opts.askBatchesPath ?? join(sessionsRoot, '.formation', 'ask-batches.json');

  function loadPersistedBatches() {
    try {
      const saved = readJsonFile(askBatchesFile);
      const list = Array.isArray(saved?.batches) ? saved.batches : [];
      for (const b of list) {
        if (!b || !b.taskId) continue;
        askBatches.set(b.taskId, b);
        if (b.idempotencyKey) batchIdemIndex.set(b.idempotencyKey, b.taskId);
        for (const s of (Array.isArray(b.subtasks) ? b.subtasks : [])) {
          if (!s?.subtaskId) continue;
          batchSubtaskIndex.set(s.subtaskId, { batchId: b.taskId, depth: Number(s.depth) || 1, agentId: s.agentId });
          if (s.outputPath) {
            const absOut = isAbsolute(s.outputPath) ? resolve(s.outputPath) : resolve(sessionsRoot, s.outputPath);
            batchSubtaskMeta.set(s.subtaskId, { outputPath: absOut });
          }
        }
      }
    } catch { /* 损坏或缺失时忽略，不影响启动 */ }
  }

  function persistBatches() {
    try {
      const list = [...askBatches.values()]
        .sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')))
        .slice(0, 100);
      writeJsonAtomic(askBatchesFile, { version: 1, batches: list });
    } catch (e) {
      log({ at: new Date().toISOString(), action: 'ask-batches-persist-failed', error: e?.message ?? String(e) });
    }
  }
  loadPersistedBatches();

  async function dispatchBatchSubtask(task, { signal, markDeliveryUnknown } = {}) {
    const driver = (controller.drivers ?? []).find((d) => d.id === task.targetMemberId);
    const spec = (driverSpecs ?? []).find((d) => d.id === task.targetMemberId);
    if (!driver) {
      const why = spec?.enabled === false ? '配置中已禁用' : '未创建对应驱动器（成员未接入或不可用）';
      throw new EngineError(`成员 ${task.targetMemberId} 当前不可用：${why}`, { status: 503, code: 'MEMBER_OFFLINE' });
    }
    const card = controller.agentDirectory?.get?.(driver.id) ?? null;
    const resourceKey = resolveResourceKey(driver, { spec, card });
    const meta = batchSubtaskMeta.get(task.taskId) ?? {};
    const effectiveTimeoutMs = Number(meta.requestedTimeoutMs) > 0 ? Number(meta.requestedTimeoutMs) : task.timeoutMs;
    const res = await invokeAgent(
      driver,
      {
        agentId: driver.id,
        taskId: task.taskId,
        prompt: task.prompt,
        title: task.title,
        context: task.context,
        outputPath: meta.outputPath ?? null,
        timeoutMs: effectiveTimeoutMs,
        signal,
      },
      {
        sessionsRoot,
        sessionId: task.sessionId,
        resourceKey,
        locks: coordinatedBatchLocks,
        lockWaitMs: meta.lockWaitMs ?? Math.min(Number(effectiveTimeoutMs) || 60000, 120000),
        pollIntervalMs: 40,
        events: controller.events,
      },
    );
    if (res.status === 'succeeded') {
      return {
        output: res.text,
        artifacts: res.artifacts,
        meta: { driverId: driver.id, resourceKey, outputPath: res.outputPath, elapsedMs: res.elapsedMs },
      };
    }
    if (res.status === 'timeout') {
      throw new EngineError(res.error?.message || '任务超时', { status: 408, code: 'TASK_TIMEOUT' });
    }
    if (res.status === 'unknown') {
      try { markDeliveryUnknown?.(res.error?.message || 'timeout_abort_unconfirmed'); } catch { /* ignore */ }
      throw new EngineError(res.error?.message || '任务超时且未确认停止', { status: 504, code: 'DELIVERY_UNKNOWN' });
    }
    throw new EngineError(res.error?.message || '成员执行失败', { status: 502, code: res.error?.code || 'MEMBER_FAILED' });
  }

  const batchTaskEngine = new TaskEngine({
    path: opts.batchEnginePath ?? join(sessionsRoot, '.formation', 'ask-agents-tasks.json'),
    dispatcher: dispatchBatchSubtask,
    concurrency: Math.max(2, Number(opts.batchConcurrency) || 8),
    defaultTimeoutMs: opts.engineTimeoutMs ?? 300000,
    pollIntervalMs: 25,
    onEvent: (ev) => {
      try { controller.events?.emit?.({ type: 'ask_agents.task', ...ev }); } catch { /* 隔离事件监听器异常 */ }
    },
  });

  function mapBatchSubtaskStatus(rawStatus, errorCode = null) {
    if (errorCode === 'DELIVERY_UNKNOWN') return 'unknown';
    if (rawStatus === ENGINE_STATUS.QUEUED || rawStatus === ENGINE_STATUS.WAITING_APPROVAL) return 'pending';
    if (rawStatus === ENGINE_STATUS.RUNNING) return 'running';
    if (rawStatus === ENGINE_STATUS.SUCCEEDED) return 'succeeded';
    if (rawStatus === ENGINE_STATUS.TIMEOUT) return 'timeout';
    return 'failed';
  }

  function buildBatchStatusPayload(batch, { offset = 0, limit = 4000, publicView = false, localPath = false } = {}) {
    const counts = { pending: 0, running: 0, succeeded: 0, failed: 0, timeout: 0, unknown: 0 };
    const subtasks = batch.subtasks.map((item) => {
      const live = batchTaskEngine.get(item.subtaskId);
      const status = live ? mapBatchSubtaskStatus(live.status, live?.error?.code ?? null) : 'failed';
      counts[status] = (counts[status] ?? 0) + 1;
      let res = null;
      if (live) {
        try { res = batchTaskEngine.getResult(item.subtaskId, { offset, limit }); } catch { res = null; }
      }
      const startedMs = live?.startedAt ? Date.parse(live.startedAt) : NaN;
      const finishedMs = live?.finishedAt ? Date.parse(live.finishedAt) : NaN;
      const elapsedMs = res?.meta?.elapsedMs
        ?? (Number.isFinite(startedMs) && Number.isFinite(finishedMs) ? Math.max(0, finishedMs - startedMs) : null);
      const resourceKey = res?.meta?.resourceKey ?? item.resourceKey ?? null;
      const lockInfo = resourceKey ? batchResourceLocks.get(resourceKey) : null;
      const rawOutputPath = res?.meta?.outputPath ?? item.outputPath ?? null;
      const safeError = live?.error
        ? {
            ...live.error,
            message: sanitizePublicRoomMessage(live.error.message, { driverIds: [], maxLen: 400 }),
          }
        : null;
      return {
        subtaskId: item.subtaskId,
        agentId: item.agentId,
        depth: item.depth,
        resourceKey,
        status,
        abortConfirmed: status !== 'unknown',
        lockState: lockInfo?.state ?? 'idle',
        lockReason: lockInfo?.reason
          ? sanitizePublicRoomMessage(lockInfo.reason, { driverIds: [], maxLen: 200 })
          : null,
        outputPath: localPath && !publicView ? rawOutputPath : toSafePublicPath(rawOutputPath, sessionsRoot),
        output: res?.output
          ? sanitizePublicRoomMessage(res.output, { driverIds: [], maxLen: limit })
          : null,
        summary: res?.summary
          ? sanitizePublicRoomMessage(res.summary, { driverIds: [], maxLen: 600 })
          : null,
        artifacts: (res?.artifacts ?? []).map((a) => toSafePublicPath(a, sessionsRoot)).filter(Boolean),
        error: safeError,
        startedAt: live?.startedAt ?? null,
        finishedAt: live?.finishedAt ?? null,
        elapsedMs,
      };
    });
    const done = counts.pending === 0 && counts.running === 0;
    let status = 'pending';
    if (!done) {
      status = counts.running > 0 || (counts.succeeded + counts.failed + counts.timeout + counts.unknown) > 0 ? 'running' : 'pending';
    } else if (counts.succeeded === subtasks.length) {
      status = 'succeeded';
    } else if (counts.succeeded > 0) {
      status = 'partial';
    } else if (counts.timeout === subtasks.length) {
      status = 'timeout';
    } else if (counts.unknown > 0) {
      status = 'unknown';
    } else {
      status = 'failed';
    }
    const rawLocks = batchResourceLocks.snapshot();
    return {
      ok: true,
      taskId: batch.taskId,
      status,
      done,
      depth: batch.depth,
      childDepth: batch.childDepth,
      requesterId: batch.requesterId,
      sessionId: batch.sessionId,
      createdAt: batch.createdAt,
      counts,
      subtasks,
      locks: sanitizeLockSnapshotPublic(rawLocks),
    };
  }

  async function waitForBatchDone(batch, waitMs) {
    const capped = Math.max(0, Math.min(Number(waitMs) || 0, 120000));
    if (capped <= 0) return;
    const deadline = Date.now() + capped;
    while (Date.now() < deadline) {
      const snap = buildBatchStatusPayload(batch, { limit: 1 });
      if (snap.done) return;
      await new Promise((r) => setTimeout(r, Math.min(35, Math.max(10, deadline - Date.now()))));
    }
  }
  // V2.2 审批身份（B 方案）：notify.channels 里 enabled 的 feishu 通道启用消息确认码审批
  feishuApprovals = new FeishuApprovalBridge({
    engine: taskEngine,
    channels: opts.notifyChannels ?? [],
    log,
    ...(opts.feishuApprovalRunner ? { runCli: opts.feishuApprovalRunner } : {}),
  });
  feishuApprovals.start();
  /** 本进程内真实探活成功过的最近时间（ISO），只增不编。 */
  const lastConnectedAt = new Map();

  // ---- S1 工作台：GUI 派单锁 / SSE bus / 后台任务登记（编排核心零改动）
  const hub = new SseHub({ pingMs: opts.ssePingMs ?? 15000, log });
  const lock = new GuiLock(join(sessionsRoot, '.gui-lock.json'), {
    log,
    onChange: (snap) => hub.broadcast('job.phase', { sessionId: snap.sessionId ?? null, phase: snap.busy ? 'lock' : 'unlock', lock: snap }),
  });
  lock.init();
  const jobs = new JobRegistry(hub, { log });
  hub.start();
  // 豆包自己的执行步骤进度（与派给成员的 session 任务是两回事，分开存）
  const agentTasks = new AgentTaskStore(opts.agentTasksPath ?? join(sessionsRoot, '.agent-tasks.json'), {
    log,
    onChange: (run) => hub.broadcast('agentTasks.updated', { runId: run.id, progress: run.progress }),
  });
  // 任务共享：各 agent 报开始/预计时长/完成，超时未报完成标 overdue（防断链）
  const taskShare = new TaskShareStore(opts.taskSharePath ?? join(sessionsRoot, '.task-share.json'), {
    log,
    onChange: (task) => hub.broadcast('taskShare.updated', { id: task.id, agentId: task.agentId, state: task.state }),
  });
  // 插件清单：启用/停用/卸载（归档）状态落服务端，抽屉与清单页共用一份
  const pluginCatalog = new PluginCatalog({
    registryPath: join(HERE, 'design-kit', 'registry', 'plugins.example.json'),
    pluginsDir: join(HERE, 'design-kit', 'plugins'),
    archiveDir: join(HERE, 'design-kit', 'plugins-archive'),
    statePath: opts.pluginCatalogPath ?? join(sessionsRoot, '.plugin-catalog.json'),
    hostDirs: [HERE, join(HERE, 'design-kit'), join(HERE, 'design-kit', 'src')],
    log,
  });
  // 成员 ↔ 对话绑定：落服务端，浏览器 localStorage 只当缓存（端口顺延/换浏览器都不该掉）
  const memberBindings = new MemberBindingStore(opts.memberBindingsPath ?? join(sessionsRoot, '.member-bindings.json'), { log });
  // 专属会话注册表：席位配置卡 + 交接归档
  const seatSessions = new SeatSessionStore(opts.seatSessionsPath ?? join(sessionsRoot, '.seat-sessions.json'));
  // Muse 桥接 + 动态调度：令牌只存本机（sessions/bridge.token，*.token 已忽略），不进仓库不回显
  const schedulerNow = typeof opts.now === 'function' ? opts.now : () => Date.now();
  const repoSharedMemoryDir = join(dirname(sessionsRoot), 'shared-memory');
  const sharedMemoryDir = opts.sharedMemoryDir
    ?? (existsSync(join(repoSharedMemoryDir, 'INDEX.md')) ? repoSharedMemoryDir : join(sessionsRoot, 'shared-memory'));
  const globalExperience = opts.globalExperience || new GlobalExperienceLibrary({
    path: opts.globalExperiencePath ?? join(sessionsRoot, 'global-experience.json'),
    log,
    now: schedulerNow,
  });
  const sharedSync = opts.sharedSync || new SharedSyncEngine({
    rootDir: opts.sharedSyncRootDir ?? dirname(sessionsRoot),
    statePath: opts.sharedSyncStatePath ?? join(sessionsRoot, 'shared-sync-state.json'),
    library: globalExperience,
    log,
    now: schedulerNow,
    quietHours: opts.sharedSyncQuietHours,
    getSchedulerState: () => scheduler.state,
  });
  const scheduler = new DynamicScheduler({
    path: opts.dynamicSchedulerPath ?? join(sessionsRoot, '.dynamic-scheduler.json'),
    issueLogDir: opts.dynamicIssueLogDir ?? join(sessionsRoot, 'muse-issues'),
    dispatchLogDir: opts.dynamicDispatchLogDir ?? join(sessionsRoot, 'muse-dispatch-log'),
    sharedMemoryDir,
    experienceLibrary: globalExperience,
    sharedSync,
    log,
    now: schedulerNow,
  });
  try {
    sharedSync.ensureInitialRules(schedulerNow());
  } catch (error) {
    log({ at: new Date().toISOString(), action: 'shared-sync-init-failed', error: error?.message ?? String(error) });
  }
  let bridgeToken = null;
  try {
    bridgeToken = loadOrCreateBridgeToken(opts.bridgeTokenPath ?? join(sessionsRoot, 'bridge.token'), opts.bridgeToken);
  } catch (error) {
    log({ at: new Date().toISOString(), action: 'bridge-token-init-failed', error: error?.message ?? String(error) });
  }
  const sendBridgeError = (res, error) => {
    const status = error?.status ?? 400;
    return sendJson(res, status, {
      ok: false,
      error: error?.message ?? String(error),
      code: error?.code ?? 'bridge-bad-request',
      field: error?.field ?? null,
      ...(error?.details && typeof error.details === 'object' ? error.details : {}),
    });
  };
  // 订阅控制器事件（优先 EventBus 多播订阅，兼容旧式 onEvent 链式包装）
  const onControllerEvent = (evt) => {
    forwardEvent(evt, { controller, jobs, hub, lock, log });
    // 进度只是给人看的附属信息：同步失败只记日志，不能影响上面两步
    if (evt?.type === 'ledger.append' && typeof evt.sessionId === 'string') {
      try { syncProgressFromLedger(agentTasks, evt.sessionId, evt.entry); }
      catch (error) { log({ at: new Date().toISOString(), action: 'progress-sync-failed', sessionId: evt.sessionId, error: error?.message ?? String(error) }); }
    }
  };
  if (typeof controller.events?.on === 'function') {
    controller.events.on('*', onControllerEvent);
  } else {
    const prevEvent = controller.onEvent;
    controller.onEvent = (evt) => {
      prevEvent(evt);
      onControllerEvent(evt);
    };
  }

  function withLock(key, fn) {
    const prev = locks.get(key) ?? Promise.resolve();
    const next = prev.then(fn, fn);
    // 记住结果链条但不让异常冒泡成未处理拒绝
    locks.set(key, next.catch(() => {}));
    return next;
  }

  /**
   * 任务动态的挂钩：成员接单前把进度摘要放到指令前面，任务结束后采集改动。
   * 每次派单或续跑各建一个采集器，互不串状态。
   */
  function activityHooks() {
    const tracker = new ActivityTracker({ log });
    const hooks = {
      beforeAssign: async (ctx) => withSummary(ctx.task, await tracker.beforeAssign(ctx)),
      // 控制核心不等待这个挂钩，这里的拒绝必须在内部接住，不能变成未处理拒绝
      afterTask: (ctx) => { tracker.settle(ctx).catch((error) => log({ at: new Date().toISOString(), action: 'activity-settle-failed', error: error?.message ?? String(error) })); },
    };
    // 采集器挂在挂钩上：收尾后要读改动记录的调用方（自动派审查单）用它等快照做完
    hooks.tracker = tracker;
    return hooks;
  }

  /**
   * 执行通过后自动派审查单。审查单是另一个会话，在执行会话收尾、桌面锁释放之后才派，
   * 所以挂在 dispatch 的 onSettled 上，不在任务事件里派（那时桌面锁还没释放，会被 409 挡住）。
   */
  const autoReview = new AutoReviewer({
    dispatch: async (body) => {
      await controller.probeDrivers();
      return dispatch({ controller, sessionsRoot, lock, jobs, hub, log, agentTasks }, body, activityHooks());
    },
    pickPreview: (task, driverId) => controller.previewRoute(task, ['mock'], driverId)?.picked?.driver?.id ?? null,
    readSession: (sessionId) => {
      const dir = resolveSessionDir(sessionsRoot, sessionId);
      if (!existsSync(join(dir, 'tasks.json'))) return null;
      const file = join(dir, 'auto-review.json');
      let config = null;
      try { config = JSON.parse(readFileSync(file, 'utf8')); } catch { /* 没有要求自动审查 */ }
      return {
        dir,
        objective: (readJsonSafe(join(dir, 'meta.json')) ?? {}).objective ?? '',
        tasks: readJsonSafe(join(dir, 'tasks.json')) ?? [],
        results: readJsonSafe(join(dir, 'results.json')) ?? [],
        activity: readActivity(dir),
        autoReview: config,
      };
    },
    note: (dir, record) => appendActivity(dir, record),
    log,
  });

  /**
   * 面板建房：按会议形式创建（圆桌 / 直聊），建房后立即在后台跑。
   * 驱动映射只留在 meta 与内部事件里；返回给页面的 participants 不带 driverId。
   */
  async function startRoomFromPanel(input, req) {
    const fail = (message, code = 'bad-room-request', field = null) => {
      const err = new Error(message);
      err.status = 400;
      err.code = code;
      if (field) err.field = field;
      return err;
    };
    // 形式先定下来：人数上下限、必填字段、有没有主席和收尾，全部跟着形式走。
    // 不写死圆桌，是因为直聊（direct）和群聊（groupchat）都是独立规则集。
    const rawFormat = String(input?.format ?? input?.rulesetId ?? 'roundtable').trim() || 'roundtable';
    const form = getRoomFormat(rawFormat);
    if (!form) throw fail(`不认识的会议形式：${rawFormat}`, 'unknown-format', 'format');
    if (!form.panelCreate) {
      throw fail(`${form.name}不能在面板建房${form.cliNote ? `：${form.cliNote}` : ''}`, 'format-not-creatable', 'format');
    }
    const ruleset = form.id === 'direct'
      ? direct
      : form.id === 'quick'
        ? quick
        : form.id === 'groupchat'
          ? groupchat
          : roundtable;

    const rawTopic = String(input?.topic ?? '').trim();
    const topic = rawTopic || (form.id === 'groupchat' ? '自由群聊' : '');
    if (!topic) throw fail('议题不能为空', 'empty-topic', 'topic');
    if (topic.length > 2000) throw fail('议题超过 2000 字', 'topic-too-long', 'topic');

    const rawMembers = input?.members;
    if (!Array.isArray(rawMembers)) throw fail('members 必须是数组', 'bad-members', 'members');
    if (rawMembers.length < form.minPlayers || rawMembers.length > form.maxPlayers) {
      throw fail(
        `${form.name}人数必须是 ${form.minPlayers}–${form.maxPlayers} 人：现在 ${rawMembers.length} 人`,
        'bad-member-count',
        'members',
      );
    }
    const names = new Set();
    const members = rawMembers.map((m, i) => {
      const name = String(m?.name ?? '').trim();
      const driverId = String(m?.driverId ?? '').trim();
      const title = String(m?.title ?? '').trim();
      if (!name) throw fail(`第 ${i + 1} 位成员缺名字`, 'empty-member-name', `members[${i}].name`);
      if (name.length > 40) throw fail(`第 ${i + 1} 位成员名字超过 40 字`, 'member-name-too-long', `members[${i}].name`);
      if (names.has(name)) throw fail(`成员名字重复：${name}`, 'duplicate-member-name', `members[${i}].name`);
      names.add(name);
      if (!driverId) throw fail(`第 ${i + 1} 位成员没有选执行者`, 'empty-driver', `members[${i}].driverId`);
      if (driverId.length > 80) throw fail(`第 ${i + 1} 位成员的执行者 id 过长`, 'driver-too-long', `members[${i}].driverId`);
      // 职位：圆桌必填（席位卡上得能看出这个人在这张桌前负责什么）；
      // 直聊没有主席、也不排收尾，职位只是可填可不填的说明，不强求。
      // 双职位用「·」隔开写在同一格（例如「审查·出方案」），不拆成两个座位。
      if (form.requiresTitle && !title) {
        throw fail(`第 ${i + 1} 位成员缺职位（例如：主席、审查、出方案）`, 'empty-title', `members[${i}].title`);
      }
      if (title.length > 40) throw fail(`第 ${i + 1} 位成员职位超过 40 字`, 'member-title-too-long', `members[${i}].title`);
      // 绑定对话：填了就一直用这个对话，不再每轮新开一个。
      // 只做形状校验；能不能真打开由 driver 在派单时判，开着会不改结论。
      const conversationId = String(m?.conversationId ?? '').trim();
      if (conversationId.length > 200) {
        throw fail(`第 ${i + 1} 位成员的对话 id 过长`, 'conversation-too-long', `members[${i}].conversationId`);
      }
      if (conversationId && /[\s\0]/.test(conversationId)) {
        throw fail(`第 ${i + 1} 位成员的对话 id 不能含空白`, 'bad-conversation-id', `members[${i}].conversationId`);
      }
      return { name, driverId, title, conversationId };
    });

    // 主席位只在有主席的形式里存在，最多一位，且只能坐本人席位。
    // 主席可选：讨论本身不需要主席也能开（2026-12-07 21:10 定）。
    let chairIndex = -1;
    if (form.chair) {
      const chairIndexes = members.map((m, i) => (m.title === '主席' ? i : -1)).filter((i) => i >= 0);
      if (chairIndexes.length > 1) {
        throw fail('主席只能有一位', 'double-chair', 'members');
      }
      chairIndex = chairIndexes.length ? chairIndexes[0] : -1;
      if (chairIndex >= 0 && !isManualDriver(members[chairIndex].driverId)) {
        throw fail('主席只由本人席位坐（driverId 用 manual），不能挂在其他成员身上', 'chair-not-manual', 'members');
      }
    }

    // 群聊若包含 caller/manual 席位，自动把第一位自控席位挪到 1 号位，保证由使用者先抛出问题。
    if (form.id === 'groupchat') {
      const firstManualIdx = members.findIndex((m) => isManualDriver(m.driverId));
      if (firstManualIdx > 0) {
        const [starter] = members.splice(firstManualIdx, 1);
        members.unshift(starter);
      }
    }

    // 字段按形式取：圆桌读 rounds/reviewRounds，直聊/快聊读 passes，群聊读 rounds（0=不限）。
    let rounds = 2;
    let reviewRounds = 1;
    let passes = 1;
    if (form.id === 'roundtable') {
      rounds = Number(input?.rounds ?? 2);
      if (!Number.isInteger(rounds) || rounds < 1 || rounds > 5) {
        throw fail('讨论轮数必须是 1–5 的整数', 'bad-rounds', 'rounds');
      }
      reviewRounds = Number(input?.reviewRounds ?? 1);
      if (!Number.isInteger(reviewRounds) || reviewRounds < 1 || reviewRounds > 3) {
        throw fail('总结轮数必须是 1–3 的整数', 'bad-review-rounds', 'reviewRounds');
      }
    } else if (form.id === 'direct' || form.id === 'quick') {
      passes = Number(input?.passes ?? 1);
      if (!Number.isInteger(passes) || passes < 1 || passes > 3) {
        throw fail('每人发言遍数必须是 1–3 的整数', 'bad-passes', 'passes');
      }
    } else if (form.id === 'groupchat') {
      const hasManualStarter = members.some((m) => isManualDriver(m.driverId));
      const rawRounds = input?.rounds ?? input?.maxRounds;
      // 含主控席位默认 0（不限轮数一直聊）；全 AI 自动群聊默认 6 轮（也可显式传 0 无限聊并随时点结束）
      rounds = rawRounds === undefined || rawRounds === null || rawRounds === ''
        ? (hasManualStarter ? 0 : 6)
        : Number(rawRounds);
      if (!Number.isInteger(rounds) || rounds < 0 || rounds > 30) {
        throw fail('群聊轮数上限必须是 0–30 的整数（0 表示不限）', 'bad-rounds', 'rounds');
      }
    }


    // 先探活：建房后第一个成员就不可用会让整局卡死在第一步，不如在入口拒绝。
    const probes = await controller.probeDrivers();
    const probeById = new Map(probes.map((p) => [p.id, p]));
    const known = new Set(controller.drivers.map((d) => d.id));
    for (const m of members) {
      if (isManualDriver(m.driverId)) continue;
      if (!known.has(m.driverId)) {
        throw fail(`执行者不存在或未启用：${m.driverId}`, 'unknown-driver', 'members');
      }
      const p = probeById.get(m.driverId);
      if (p && p.ok === false) {
        const safeDetail = sanitizePublicRoomMessage(p.detail ?? '', { driverIds: [], maxLen: 160 }) ?? '';
        throw fail(`成员「${m.name}」的执行者当前不可用：${m.driverId}${safeDetail ? `（${safeDetail}）` : ''}`, 'member-unavailable', 'members');
      }
    }

    const seed = Number.isInteger(input?.seed) ? (input.seed >>> 0) : (Date.now() % 1000000007);
    const roomId = makeRoomId({ ruleset: form.id, seed, now: Date.now() });
    const store = new RoomStore(join(sessionsRoot, 'rooms'));
    let tick = Date.now();
    const clock = () => { tick += 1000; return tick; };
    // 座位编号：主席固定 p0，不占别人的 1..N；其余成员按顺序 p1..pN。
    // 这样主席不是「第一个座位」，而是桌外的一个位置——他不排进任何一轮讨论，却能随时插话。
    // 直聊没有主席，所有人就是 1..N。
    let nextSeat = 1;
    const participants = members.map((m, i) => {
      const isChair = i === chairIndex;
      const seatNo = isChair ? 0 : nextSeat;
      if (!isChair) nextSeat += 1;
      return {
        id: isChair ? 'p0' : `p${seatNo}`,
        name: m.name,
        seat: seatNo,
        persona: `你是 ${m.name}。你只扮演这一个角色，不要替其他成员发言。`,
        title: m.title,
        driverId: m.driverId,
      };
    });
    // 圆桌才有总结人：默认主席收尾（p0）；没主席就最后入座的那位。也可显式指定（名字或座位号）。
    let summarizer = null;
    if (form.id === 'roundtable') {
      summarizer = chairIndex >= 0 ? 'p0' : `p${nextSeat - 1}`;
      const rawSummarizer = input?.summarizer;
      if (rawSummarizer !== undefined && rawSummarizer !== null && String(rawSummarizer).trim() !== '') {
        const wanted = String(rawSummarizer).trim();
        const byName = participants.find((x) => x.name === wanted);
        if (byName) {
          summarizer = byName.id;
        } else {
          const asSeat = Number(wanted);
          const bySeat = Number.isInteger(asSeat) ? participants.find((x) => x.seat === asSeat) : null;
          if (!bySeat) throw fail(`总结人不是本房间成员：${wanted}`, 'bad-summarizer', 'summarizer');
          summarizer = bySeat.id;
        }
      }
    }
    // 配置也按形式写：直聊/快聊认 passes，群聊认 maxRounds + openingMessage，圆桌认轮次与收尾人。
    let openingMessage = String(input?.openingMessage ?? '').trim();
    if (form.id === 'groupchat' && !openingMessage && isManualDriver(members[0]?.driverId) && rawTopic && rawTopic !== '自由群聊' && input?.waitForOpening !== true) {
      // 主控 AI / 发起者把开场问题直接写在 topic 里时，直接作为 1 号位第 1 句发出，省去二次输入
      openingMessage = rawTopic;
    }
    const roomConfig = form.id === 'roundtable'
      ? { seed, discussionRounds: rounds, reviewRounds, ...(summarizer ? { summarizer } : {}) }
      : form.id === 'groupchat'
        ? { seed, maxRounds: rounds, ...(openingMessage ? { openingMessage } : {}) }
        : { seed, passes };
    const knownRoomDriverIds = [
      ...participants.map((x) => x.driverId),
      ...(controller.drivers ?? []).map((d) => d.id),
      ...(driverSpecs ?? []).map((s) => s.id),
    ].filter(Boolean);
    const runner = new RoomRunner({
      store,
      ruleset,
      agents: new Map(),
      clock,
      eventBus: controller.events,
      random: seededRandom(seed),
      roomId,
      // 单轮墙钟上限：请求层已经各自带 abort，这里是最后一道「房间必须往下走」的保险
      stepTimeoutMs: readStepTimeoutMs(),
      onHeartbeat: (beat) => {
        const rec = roomRuns.get(roomId);
        if (!rec) return;
        rec.lastBeatAt = Date.now();
        rec.actorId = beat?.actorId ?? rec.actorId;
        rec.beatKind = beat?.kind ?? null;
        if (beat?.kind === 'turn.timeout') {
          rec.timeouts.push({ actorId: beat.actorId ?? null, at: beat.at ?? null, round: beat.round ?? null, phase: beat.phase ?? null });
        }
        if (beat?.kind === 'turn.failed') {
          rec.failures.push({
            actorId: beat.actorId ?? null,
            at: beat.at ?? null,
            round: beat.round ?? null,
            phase: beat.phase ?? null,
            code: beat.code ?? 'agent_failed',
            message: beat.message ? sanitizePublicRoomMessage(beat.message, { driverIds: knownRoomDriverIds }) : null,
          });
        }
        log({ at: new Date().toISOString(), action: 'room-beat', roomId, ...beat });
      },
    });
    try {
      runner.start({
        topic,
        participants,
        config: roomConfig,
      });
    } catch (error) {
      if (error?.name === 'RoomEngineError') throw fail(error.message, 'room-create-invalid');
      throw error;
    }

    // 房间跑在面板进程里；每个座位一张 workbench 单，manual 座位等本人提交。
    const roomDir = store.dirOf(roomId);
    const ledger = new JsonlTurnLedger(roomDir);
    const host = String(req.headers.host ?? '').trim();
    const baseUrl = /^[A-Za-z0-9.\-:\[\]]{1,80}$/.test(host) ? `http://${host}` : 'http://127.0.0.1:7788';
    const client = new WorkbenchHttpClient({ baseUrl });
    // 没显式指定对话时，按 driver 复用一条已登记的老对话。
    // 不这么做的话，每轮派单都会在成员的 UI 里新开一个对话：三人三轮的会能开出 9 个
    // （2026-12-08 那场会就是这样，成员端多开了一堆新对话）。
    const autoConversation = (driverId) => {
      try {
        const list = controller.conversations?.listConversations?.(driverId)?.conversations ?? [];
        const row = list.find((c) => c.status !== 'revoked');
        return row?.conversationId ?? null;
      } catch {
        return null;
      }
    };
    // 多账号：WorkBuddy 这类成员本机登录多个账号，「当前账号」由 GUI 决定、随时切走。
    // 建房时探活每个真成员的当前登录账号 + 可见会话，按当前账号解析归属（用户选定 A）：
    // 绑定会话还在当前账号就用它，不在就复用当前账号一条可见会话；探活失败退回绑定值。
    // 并行探活，单驱动 8 秒上限，避免建房被某个 GUI 卡住。
    const resolved = await Promise.all(participants.map(async (p) => {
      if (isManualDriver(p.driverId)) return { p, conversationId: null, accountKey: null };
      const member = members[Number(String(p.id).slice(1)) - 1] ?? null;
      const binding = memberBindings.list().find((b) => b.driverId === p.driverId) ?? null;
      const driver = controller.drivers.find((d) => d.id === p.driverId) ?? null;
      const r = await resolveRoomConversation({
        driver,
        wantedConversationId: member?.conversationId || binding?.conversationId || null,
        bindingAccountKey: binding?.accountKey ?? null,
        fallbackConversationId: autoConversation(p.driverId),
        probeTimeoutMs: 8000,
      });
      return { p, conversationId: r.conversationId, accountKey: r.accountKey, driver };
    }));
    const isQuick = form.id === 'quick';
    for (const { p, conversationId, accountKey, driver } of resolved) {
      let agent;
      if (isManualDriver(p.driverId)) {
        agent = new ManualAgent({
          id: p.id,
          roomDir,
          ledger,
          now: clock,
          ...(form.id === 'groupchat' ? { timeoutMs: 24 * 60 * 60 * 1000 } : {}),
        });
      } else {
        const spec = (driverSpecs ?? []).find((d) => d.id === p.driverId) ?? null;
        const card = controller.agentDirectory?.get?.(p.driverId) ?? null;
        const resourceKey = resolveResourceKey(driver, { spec, card });
        const conversationRef = conversationId
          ? { driverId: p.driverId, accountKey: accountKey || p.driverId, conversationId }
          : null;
        // 统一经由核心共享底座 invokeAgent + ResourceLockManager + EventBus 调度发言：
        // quick 走 inline-capture 快通道，direct/roundtable 走 task 通道并自动补齐 outputPath。
        const driverTimeoutMs = Number(driver?.timeoutMs ?? spec?.timeoutMs);
        const stepCapMs = isQuick ? 90_000 : readStepTimeoutMs();
        const agentTimeoutMs = Number.isFinite(driverTimeoutMs) && driverTimeoutMs > 0
          ? Math.min(driverTimeoutMs, stepCapMs)
          : stepCapMs;
        agent = new InvokeRoomAgent({
          id: p.id,
          driver,
          driverId: p.driverId,
          ruleset,
          sessionsRoot,
          locks: coordinatedBatchLocks,
          resourceKey,
          eventBus: controller.events,
          mode: isQuick ? 'inline' : 'task',
          conversationRef,
          ledger,
          now: clock,
          timeoutMs: agentTimeoutMs,
        });
      }
      runner.agents.set(p.id, agent);
    }
    const persistRoomRunMeta = (meta) => {
      try {
        mkdirSync(roomDir, { recursive: true });
        writeFileSync(join(roomDir, 'run-meta.json'), JSON.stringify(meta, null, 2), 'utf8');
      } catch { /* ignore */ }
    };
    const job = runner.run({ maxSteps: DEFAULT_MAX_STEPS[form.id] ?? DEFAULT_MAX_STEPS.roundtable })
      .then((result) => {
        const safeFailures = (Array.isArray(result.failures) ? result.failures : []).map((f) => ({
          actorId: f?.actorId ?? null,
          at: f?.at ?? null,
          round: f?.round ?? null,
          phase: f?.phase ?? null,
          code: f?.code ? String(f.code).slice(0, 80) : null,
          message: f?.message ? sanitizePublicRoomMessage(f.message, { driverIds: knownRoomDriverIds }) : null,
        }));
        persistRoomRunMeta({
          finishedAt: new Date().toISOString(),
          status: result.status,
          reason: result.reason ?? null,
          timeouts: Array.isArray(result.timeouts) ? result.timeouts : [],
          failures: safeFailures,
          error: null,
        });
        try {
          const finalParticipants = runner.state?.participants ?? participants;
          const driverMap = runner.state?.internal?.driverMap ?? {};
          const nameById = new Map(finalParticipants.map((p) => [p.id, p.name || p.id]));
          const memoryTargets = new Set();
          for (const p of finalParticipants) {
            const dId = driverMap[p.id] ?? p.driverId ?? null;
            const drv = dId ? controller.drivers.find((d) => d.id === dId) : null;
            if (drv?.memoryFile) memoryTargets.add(drv.memoryFile);
          }
          if (memoryTargets.size > 0) {
            const evs = readJsonlSafe(join(roomDir, 'events.jsonl'));
            const speeches = evs
              .filter((e) => e?.type === 'speech')
              .map((e) => ({
                actorId: e.actorId,
                name: nameById.get(e.actorId) || e.actorId || '成员',
                content: e.payload?.content ?? '',
                failed: Boolean(e.payload?.failed),
                timeout: Boolean(e.payload?.timeout),
              }));
            for (const mf of memoryTargets) {
              appendRoomNote(mf, {
                roomId,
                topic: runner.state?.topic ?? topic,
                participants: finalParticipants,
                speeches,
                at: Date.now(),
              });
            }
          }
        } catch { /* 记事本落盘异常隔离，不影响房间收尾 */ }
        log({ at: new Date().toISOString(), action: 'room-finished', roomId, status: result.status, steps: result.steps, timeouts: result.timeouts?.length ?? 0, failures: safeFailures.length });
        return { ...result, failures: safeFailures };
      })
      .catch((error) => {
        const rec = roomRuns.get(roomId);
        const errMsg = sanitizePublicRoomMessage(error?.message ?? String(error), { driverIds: knownRoomDriverIds });
        const errCode = error?.code ?? 'room_failed';
        const timeouts = Array.isArray(rec?.timeouts) ? rec.timeouts.slice() : [];
        const failures = [
          ...(Array.isArray(rec?.failures) ? rec.failures : []),
          { actorId: null, at: clock(), round: runner.state?.round ?? null, phase: runner.state?.phase ?? null, code: errCode, message: errMsg },
        ];
        persistRoomRunMeta({
          finishedAt: new Date().toISOString(),
          status: 'ended',
          reason: 'aborted_error',
          timeouts,
          failures,
          error: errMsg,
        });
        try {
          const existingEvents = readJsonlSafe(join(roomDir, 'events.jsonl'));
          if (!existingEvents.some((e) => e?.type === 'game.ended')) {
            const endedEvt = {
              seq: runner.seq,
              at: clock(),
              type: 'game.ended',
              actorId: null,
              audience: 'all',
              round: runner.state?.round ?? 0,
              phase: runner.state?.phase ?? null,
              payload: { winner: null, reason: 'aborted_error', error: errCode },
            };
            runner.seq += 1;
            store.append(roomId, [endedEvt]);
            try {
              controller.events?.emit?.({
                type: 'room.game.ended',
                roomId,
                round: endedEvt.round,
                seq: endedEvt.seq,
                phase: endedEvt.phase,
                actorId: null,
                at: endedEvt.at,
                payload: endedEvt.payload,
              });
            } catch { /* 隔离 EventBus 异常 */ }
          }
        } catch { /* 补写终局失败不遮蔽原始日志 */ }
        log({ at: new Date().toISOString(), action: 'room-run-failed', roomId, error: errMsg, code: errCode });
      })
      .finally(() => { roomRuns.delete(roomId); });
    roomRuns.set(roomId, {
      runner,
      roomDir,
      ledger,
      clock,
      form,
      job,
      startedAt: Date.now(),
      lastBeatAt: Date.now(),
      actorId: null,
      beatKind: null,
      timeouts: [],
      failures: [],
    });

    return {
      ok: true,
      roomId,
      topic,
      rulesetId: form.id,
      // 形式元数据随建房结果回一次：页面不用再单独拉一遍才知道自己刚建的是哪种会
      format: { id: form.id, name: form.name, tagline: form.tagline },
      config: roomConfig,
      participants: participants.map((p) => ({ id: p.id, name: p.name, seat: p.seat, persona: p.persona, title: p.title, bound: Boolean(members[p.seat - 1]?.conversationId) })),
    };
  }

  /** 向进行中的群聊（groupchat）动态邀请新成员，不中断当前房间。 */
  async function inviteRoomMembers(input) {
    const fail = (message, code = 'bad-invite', field = null, status = 400) => {
      const err = new Error(message);
      err.status = status;
      err.code = code;
      if (field) err.field = field;
      return err;
    };
    const roomId = String(input?.roomId ?? '').trim();
    if (!roomId) throw fail('roomId 必填', 'bad-room', 'roomId');
    const rec = roomRuns.get(roomId);
    if (!rec) throw fail('这个房间没在跑（可能已结束）', 'room-not-running', 'roomId', 409);
    if (rec.runner.ruleset?.id !== 'groupchat') {
      throw fail('只有群聊（groupchat）支持中途邀请新成员', 'invite-not-supported', 'roomId', 400);
    }
    const rawMembers = Array.isArray(input?.members) ? input.members : (input?.member ? [input.member] : []);
    if (!rawMembers.length) throw fail('members 至少包含 1 位要邀请的成员', 'empty-members', 'members');

    const state = rec.runner.state;
    const maxPlayers = rec.runner.ruleset.maxPlayers ?? 8;
    const existing = Array.isArray(state.participants) ? state.participants : [];
    if (existing.length + rawMembers.length > maxPlayers) {
      throw fail(`群聊最多 ${maxPlayers} 人：当前已有 ${existing.length} 人，无法再邀 ${rawMembers.length} 人`, 'room-full', 'members');
    }

    const usedNames = new Set(existing.map((p) => p.name));
    const parsed = rawMembers.map((m, i) => {
      const obj = typeof m === 'string' ? { driverId: m.trim(), name: m.trim() } : (m ?? {});
      const driverId = String(obj.agentId ?? obj.driverId ?? '').trim();
      const rawName = String(obj.name ?? '').trim();
      const name = rawName || driverLabel(driverId) || driverId;
      const title = String(obj.title ?? '').trim().slice(0, 40);
      const conversationId = String(obj.conversationId ?? '').trim();
      if (!driverId) throw fail(`第 ${i + 1} 位受邀成员缺 agentId / driverId`, 'empty-driver', `members[${i}].agentId`);
      if (!name || name.length > 40) throw fail(`第 ${i + 1} 位受邀成员名字不合法`, 'bad-member-name', `members[${i}].name`);
      if (usedNames.has(name)) throw fail(`群里已有同名成员：${name}`, 'duplicate-member-name', `members[${i}].name`);
      usedNames.add(name);
      return { driverId, name, title, conversationId };
    });

    const probes = await controller.probeDrivers();
    const probeById = new Map(probes.map((p) => [p.id, p]));
    const known = new Set(controller.drivers.map((d) => d.id));
    for (const m of parsed) {
      if (isManualDriver(m.driverId)) continue;
      if (!known.has(m.driverId)) throw fail(`受邀成员不存在或未启用：${m.driverId}`, 'unknown-driver', 'members');
      const p = probeById.get(m.driverId);
      if (p && p.ok === false) {
        const safeDetail = sanitizePublicRoomMessage(p.detail ?? '', { driverIds: [], maxLen: 160 }) ?? '';
        throw fail(`受邀成员「${m.name}」当前不可用：${m.driverId}${safeDetail ? `（${safeDetail}）` : ''}`, 'member-unavailable', 'members');
      }
    }

    let maxSeat = existing.reduce((acc, p) => Math.max(acc, Number(p.seat) || 0), 0);
    const added = [];
    const clock = rec.clock ?? (() => Date.now());
    const stepCapMs = readStepTimeoutMs();

    for (const m of parsed) {
      maxSeat += 1;
      const participant = {
        id: `p${maxSeat}`,
        name: m.name,
        seat: maxSeat,
        persona: `你是 ${m.name}。你只扮演这一个角色，不要替其他成员发言。`,
        title: m.title,
        driverId: m.driverId,
      };
      let agent;
      if (isManualDriver(m.driverId)) {
        agent = new ManualAgent({
          id: participant.id,
          roomDir: rec.roomDir,
          ledger: rec.ledger,
          now: clock,
          timeoutMs: 24 * 60 * 60 * 1000,
        });
      } else {
        const driver = controller.drivers.find((d) => d.id === m.driverId) ?? null;
        const spec = (driverSpecs ?? []).find((d) => d.id === m.driverId) ?? null;
        const card = controller.agentDirectory?.get?.(m.driverId) ?? null;
        const resourceKey = resolveResourceKey(driver, { spec, card });
        const driverTimeoutMs = Number(driver?.timeoutMs ?? spec?.timeoutMs);
        const agentTimeoutMs = Number.isFinite(driverTimeoutMs) && driverTimeoutMs > 0
          ? Math.min(driverTimeoutMs, stepCapMs)
          : stepCapMs;
        agent = new InvokeRoomAgent({
          id: participant.id,
          driver,
          driverId: m.driverId,
          ruleset: rec.runner.ruleset,
          sessionsRoot,
          locks: coordinatedBatchLocks,
          resourceKey,
          eventBus: controller.events,
          mode: 'task',
          conversationRef: m.conversationId ? { driverId: m.driverId, accountKey: m.driverId, conversationId: m.conversationId } : null,
          ledger: rec.ledger,
          now: clock,
          timeoutMs: agentTimeoutMs,
        });
      }
      rec.runner.agents.set(participant.id, agent);

      const curOrder = Array.isArray(rec.runner.state.internal?.order) ? rec.runner.state.internal.order.slice() : [];
      const curDriverMap = { ...(rec.runner.state.internal?.driverMap ?? {}) };
      curOrder.push(participant.id);
      curDriverMap[participant.id] = m.driverId;

      const joined = joinRoomMember(
        rec.runner.state,
        rec.runner.ruleset,
        {
          participant,
          internalPatch: { order: curOrder, driverMap: curDriverMap },
          actorId: rec.runner.state.internal?.starterId ?? null,
        },
        { now: clock(), seq: rec.runner.seq },
      );
      rec.runner.state = joined.state;
      rec.runner.seq = joined.nextSeq;
      if (rec.runner.store) rec.runner.store.append(roomId, [joined.event]);
      try {
        controller.events?.emit?.({
          type: 'room.member.joined',
          roomId,
          round: joined.event.round ?? 0,
          seq: joined.event.seq,
          phase: joined.event.phase ?? null,
          actorId: joined.event.actorId ?? null,
          at: joined.event.at,
          payload: { participant: joined.event.payload.participant },
        });
      } catch { /* 隔离 EventBus 异常 */ }
      added.push({ id: participant.id, name: participant.name, seat: participant.seat });
    }

    // 同步更新 meta.json 参与者清单，保证列表与详情立即可见新成员
    try {
      const metaPath = join(rec.roomDir, 'meta.json');
      const meta = roomJsonSafe(metaPath);
      if (meta && Array.isArray(meta.participants)) {
        const curMap = rec.runner.state.internal?.driverMap ?? {};
        meta.participants = rec.runner.state.participants.map((p) => ({
          id: p.id,
          name: p.name,
          seat: p.seat,
          persona: p.persona,
          title: p.title ?? '',
          driverId: curMap[p.id] ?? p.driverId ?? null,
        }));
        writeJsonAtomic(metaPath, meta);
      }
    } catch { /* ignore */ }

    log({ at: new Date().toISOString(), action: 'room-invite', roomId, added: added.map((a) => a.name) });
    return {
      ok: true,
      roomId,
      added,
      participants: rec.runner.state.participants.map((p) => ({ id: p.id, name: p.name, seat: p.seat, title: p.title ?? '' })),
    };
  }

  /**
   * V2 阶段 1：成员仓库实时视图 = collab.json 原始 drivers + 真实探活 + 可选 profile + 控制器运行时负载。
   * 每次读取都现探活（与 /api/drivers 同源），不用缓存冒充在线。
   */
  let agentRosterCache = null; // 最近一次探活名册缓存：供工作流同步建节点时固化权限快照

  async function formationAgentList() {
    const probes = await controller.probeDrivers();
    const now = new Date().toISOString();
    for (const p of probes) if (p.ok) lastConnectedAt.set(p.id, now);
    const stats = typeof controller.runtimeStats === 'function' ? controller.runtimeStats() : null;
    const runtime = stats
      ? { loadOf: (id) => stats.load[id] ?? 0, inFlightOf: (id) => stats.inFlight[id] ?? 0 }
      : null;
    const agents = buildAgentRegistry({ driverSpecs, probes, profileStore, runtime, lastConnectedAt });
    agentRosterCache = { agents, at: now };
    return { agents, probedAt: now, profilesPath: profileStore.path, profileLoadError: profileStore.loadError ?? null, profileLoadErrorCode: profileStore.loadErrorCode ?? null, profileCorruptBackupPath: profileStore.corruptBackupPath ?? null };
  }

  /** 阶段 2 校验/快照共用上下文：当前职位表 + 现探活的成员表（校验时离线成员会出现在 warnings） */
  async function formationContext() {
    const { agents } = await formationAgentList();
    return { roles: roleManager.list(), agents };
  }

  function composeTaskPermissionSnapshot(agent, targetMemberId, { targetRoleId = null, sessionId = null } = {}) {
    let roleId = targetRoleId ? String(targetRoleId) : null;
    if (!roleId && sessionId) {
      try {
        const snap = readFormationSnapshot(sessionsRoot, sessionId);
        const slot = (snap?.slots ?? []).find((s) => s.memberId === targetMemberId);
        if (slot?.roleId) roleId = slot.roleId;
      } catch { /* 没有编队快照就不推断职位 */ }
    }
    const role = roleId ? roleManager.get(roleId) : null;
    return {
      capturedAt: new Date().toISOString(),
      memberId: agent?.id ?? targetMemberId,
      memberName: agent?.name ?? null,
      roleId: role?.id ?? roleId,
      roleName: role?.name ?? null,
      capabilities: agent?.capabilities ?? null,
      allowedRoles: agent?.allowedRoles ?? null,
      permissions: role?.permissions ? { ...role.permissions } : null,
    };
  }

  /** V2.2：入队时固化成员能力与职位权限快照（只读现探活名册 + 职位表，不写配置文件） */
  async function buildTaskPermissionSnapshot(targetMemberId, { targetRoleId = null, sessionId = null } = {}) {
    try {
      const { agents } = await formationAgentList();
      const agent = (agents ?? []).find((a) => a.id === targetMemberId || a.memberId === targetMemberId) ?? null;
      return composeTaskPermissionSnapshot(agent, targetMemberId, { targetRoleId, sessionId });
    } catch {
      return null;
    }
  }

  /** V2.2：工作流同步建节点时用最近一次探活名册缓存 + 职位表固化快照（不阻塞同步 create/confirm） */
  function buildTaskPermissionSnapshotSync(targetMemberId, { targetRoleId = null, sessionId = null } = {}) {
    try {
      const agent = (agentRosterCache?.agents ?? []).find((a) => a.id === targetMemberId || a.memberId === targetMemberId) ?? null;
      return composeTaskPermissionSnapshot(agent, targetMemberId, { targetRoleId, sessionId });
    } catch {
      return null;
    }
  }

  const workspaceRoot = opts.workspaceRoot ?? resolve(HERE, '..', '..');
  const workflowManager = new WorkflowManager({
    path: opts.workflowsPath ?? join(sessionsRoot, '.formation', 'workflows.json'),
    engine: taskEngine,
    workspaceRoot,
    permissionSnapshotProvider: (memberId, meta = {}) => buildTaskPermissionSnapshotSync(memberId, { targetRoleId: meta.roleId ?? null, sessionId: meta.sessionId ?? null }),
  });

  // ---- V2.3 动态协作：功能开关默认关闭（config/v23.json 的 enabled=false），关闭时旧系统保持原行为
  const v23ConfigPath = opts.v23ConfigPath ?? (configDir ? join(configDir, 'v23.json') : join(sessionsRoot, '.formation', 'v23.json'));
  const dynamicDir = opts.dynamicDir ?? join(sessionsRoot, '.formation', 'dynamic');
  const DEFAULT_V23_CONFIG = {
    enabled: false,
    invitationPolicy: { autoAccept: false, autoAcceptRiskLevels: ['low'], forbiddenRiskLevels: [] },
    policy: { maxCollaboratorsPerRequest: 1, maxCollaboratorsPerParent: 3, maxRecruitmentsPerParent: 3, maxDepth: 2, maxBudgetUnits: 20, defaultTtlMs: 30 * 60 * 1000 },
    invitationTtlMs: 60000,
    subtaskTimeoutMs: 300000,
    maxAutoRequestsPerTask: 2,
  };
  const RISK_LEVELS = ['low', 'medium', 'high'];
  function readV23Raw() {
    try { if (existsSync(v23ConfigPath)) return JSON.parse(readFileSync(v23ConfigPath, 'utf8')) ?? {}; } catch { /* 配置损坏按默认关闭处理，不抛出 */ }
    return {};
  }
  function readV23Config() {
    const raw = readV23Raw();
    return {
      enabled: typeof opts.v23Enabled === 'boolean' ? opts.v23Enabled : raw.enabled === true,
      invitationPolicy: { ...DEFAULT_V23_CONFIG.invitationPolicy, ...(raw.invitationPolicy && typeof raw.invitationPolicy === 'object' ? raw.invitationPolicy : {}) },
      policy: { ...DEFAULT_V23_CONFIG.policy, ...(raw.policy && typeof raw.policy === 'object' ? raw.policy : {}) },
      invitationTtlMs: Math.max(1000, Number(raw.invitationTtlMs) || DEFAULT_V23_CONFIG.invitationTtlMs),
      subtaskTimeoutMs: Math.max(1000, Number(raw.subtaskTimeoutMs) || DEFAULT_V23_CONFIG.subtaskTimeoutMs),
      maxAutoRequestsPerTask: Math.max(1, Math.min(10, Number(raw.maxAutoRequestsPerTask) || DEFAULT_V23_CONFIG.maxAutoRequestsPerTask)),
      configPath: v23ConfigPath,
    };
  }
  let dynamicCollab = null;
  function getDynamicCollab() {
    const cfg = readV23Config();
    if (!cfg.enabled) {
      const err = new Error(`V2.3 动态协作功能开关未开启（${v23ConfigPath} 的 enabled 不是 true）`);
      err.status = 403; err.code = 'FEATURE_DISABLED'; err.field = 'enabled';
      throw err;
    }
    if (!dynamicCollab) {
      dynamicCollab = new DynamicCollaboration({
        dir: dynamicDir,
        engine: taskEngine,
        workspaceRoot,
        agentsProvider: async () => (await formationAgentList()).agents,
        policy: cfg.policy,
        invitationPolicy: cfg.invitationPolicy,
        invitationTtlMs: cfg.invitationTtlMs,
        subtaskTimeoutMs: cfg.subtaskTimeoutMs,
        maxAutoRequestsPerTask: cfg.maxAutoRequestsPerTask,
        snapshotProvider: (task) => {
          try { return task?.sessionId ? readFormationSnapshot(sessionsRoot, task.sessionId) : null; } catch { return null; }
        },
        transport: async (inv) => {
          log({ at: new Date().toISOString(), action: 'v23-invitation-queued', invitationId: inv.invitationId, inviteeId: inv.inviteeId, requestId: inv.requestId });
          try { hub.broadcast('formation.dynamic', { type: 'invitation', invitationId: inv.invitationId, inviteeId: inv.inviteeId }); } catch { /* ignore */ }
          // P1-1：面板待响应队列 + SSE 之外，尝试通过飞书消息通道真实推送邀请；
          // 无凭据/失败时如实记录并回退队列（不阻塞邀请创建、不伪造已推送）。
          let push = null;
          try {
            if (feishuApprovals && typeof feishuApprovals.sendText === 'function' && feishuApprovals.enabled) {
              const text = [
                '【Agent 工作台协作邀请】',
                `邀请：${inv.invitationId}`,
                `受邀成员：${inv.inviteeId}`,
                `发起成员：${inv.requesterId ?? '-'}`,
                `请求：${inv.requestId ?? '-'}`,
                `说明：${String(inv.note ?? inv.taskDescription ?? '请在面板「动态协作」页或通过 respond_invitation 接受/拒绝').slice(0, 300)}`,
              ].join('\n');
              const res = await feishuApprovals.sendText(text, { idempotencyKey: `invite-${inv.invitationId}` });
              push = { ...res, channel: res?.ok ? 'feishu' : null };
              log({ at: new Date().toISOString(), action: 'v23-invitation-pushed', invitationId: inv.invitationId, inviteeId: inv.inviteeId, ok: Boolean(res?.ok), channel: res?.ok ? 'feishu' : null, error: res?.error ?? null });
            }
          } catch (e) {
            push = { ok: false, error: e?.message ?? String(e) };
            log({ at: new Date().toISOString(), action: 'v23-invitation-push-failed', invitationId: inv.invitationId, error: push.error });
          }
          // P1-1：飞书不可用/失败时，尝试通过 Notifier 配置的真实消息通道（企业微信机器人等）推送邀请
          if (!push?.ok) {
            try {
              const notifyRes = await controller.notifier?.send?.({
                kind: 'invitation',
                title: 'Agent 工作台协作邀请',
                text: [
                  `邀请：${inv.invitationId}`,
                  `受邀成员：${inv.inviteeId}`,
                  `发起成员：${inv.requesterId ?? '-'}`,
                  `请求：${inv.requestId ?? '-'}`,
                  `说明：${String(inv.note ?? inv.taskDescription ?? '请在面板「动态协作」页或通过 respond_invitation 接受/拒绝').slice(0, 300)}`,
                ].join('\n'),
                meta: { invitationId: inv.invitationId, requestId: inv.requestId, inviteeId: inv.inviteeId },
              });
              const ext = (notifyRes?.results ?? []).filter((r) => r.ok && ['wecom-cli', 'wecom'].includes(r.channel));
              if (ext.length) {
                push = { ok: true, channel: ext.map((r) => r.channel).join('+') };
                log({ at: new Date().toISOString(), action: 'v23-invitation-pushed', invitationId: inv.invitationId, inviteeId: inv.inviteeId, ok: true, channel: push.channel });
              } else {
                const failed = (notifyRes?.results ?? []).filter((r) => !r.ok && !r.skipped);
                if (failed.length) log({ at: new Date().toISOString(), action: 'v23-invitation-push-failed', invitationId: inv.invitationId, error: failed.map((r) => `${r.channel}:${r.error}`).join('; ').slice(0, 300) });
              }
            } catch (e) {
              log({ at: new Date().toISOString(), action: 'v23-invitation-push-failed', invitationId: inv.invitationId, error: e?.message ?? String(e) });
            }
          }
          const pushChannel = push?.ok ? push.channel : null;
          return {
            ok: true,
            channel: pushChannel ? `panel-invitation-queue+${pushChannel}` : 'panel-invitation-queue',
            detail: pushChannel ? `邀请已写入待响应队列并通过 ${pushChannel} 推送` : '邀请已写入待响应队列，需受邀成员通过响应接口明确接受或拒绝',
          };
        },
        autoRecover: false,
      });
      dynamicCollab.recover();
    } else {
      // 配置热更新：只刷新策略，不重建状态、不误伤在途任务
      dynamicCollab.invitationPolicy = { ...cfg.invitationPolicy };
      dynamicCollab.invitations.defaultTtlMs = Math.max(1000, cfg.invitationTtlMs);
      dynamicCollab.formations.policy = { ...dynamicCollab.formations.policy, ...cfg.policy };
    }
    return dynamicCollab;
  }
  function sanitizeV23Settings(body = {}) {
    const out = {};
    const ip = body.invitationPolicy && typeof body.invitationPolicy === 'object' ? body.invitationPolicy : null;
    if (ip) {
      const pick = (arr) => (Array.isArray(arr) ? [...new Set(arr.map((x) => String(x).toLowerCase()).filter((x) => RISK_LEVELS.includes(x)))] : []);
      out.invitationPolicy = {
        ...(ip.autoAccept !== undefined ? { autoAccept: ip.autoAccept === true } : {}),
        ...(ip.autoAcceptRiskLevels !== undefined ? { autoAcceptRiskLevels: pick(ip.autoAcceptRiskLevels) } : {}),
        ...(ip.forbiddenRiskLevels !== undefined ? { forbiddenRiskLevels: pick(ip.forbiddenRiskLevels) } : {}),
      };
    }
    const p = body.policy && typeof body.policy === 'object' ? body.policy : null;
    if (p) {
      const clampInt = (v, min, max) => Math.max(min, Math.min(max, Math.floor(Number(v) || min)));
      out.policy = {};
      if (p.maxCollaboratorsPerRequest !== undefined) out.policy.maxCollaboratorsPerRequest = clampInt(p.maxCollaboratorsPerRequest, 1, 5);
      if (p.maxCollaboratorsPerParent !== undefined) out.policy.maxCollaboratorsPerParent = clampInt(p.maxCollaboratorsPerParent, 1, 10);
      if (p.maxRecruitmentsPerParent !== undefined) out.policy.maxRecruitmentsPerParent = clampInt(p.maxRecruitmentsPerParent, 1, 10);
      if (p.maxDepth !== undefined) out.policy.maxDepth = clampInt(p.maxDepth, 1, 3);
      if (p.maxBudgetUnits !== undefined) out.policy.maxBudgetUnits = clampInt(p.maxBudgetUnits, 1, 100);
      if (p.defaultTtlMs !== undefined) out.policy.defaultTtlMs = clampInt(p.defaultTtlMs, 1000, 24 * 3600 * 1000);
    }
    if (body.invitationTtlMs !== undefined) out.invitationTtlMs = Math.max(1000, Math.min(3600000, Math.floor(Number(body.invitationTtlMs) || 1000)));
    if (body.subtaskTimeoutMs !== undefined) out.subtaskTimeoutMs = Math.max(1000, Math.min(3600000, Math.floor(Number(body.subtaskTimeoutMs) || 1000)));
    if (body.maxAutoRequestsPerTask !== undefined) out.maxAutoRequestsPerTask = Math.max(1, Math.min(10, Math.floor(Number(body.maxAutoRequestsPerTask) || 1)));
    return out;
  }

  async function handleApi(req, res, url) {
    const { pathname } = url;
    const q = url.searchParams;

    // ---- Muse 桥接：只允许本机回环地址 + 桥接令牌（令牌只在请求头里，绝不回显）
    if (pathname.startsWith('/api/bridge/')) {
      if (!isLoopbackAddress(req.socket.remoteAddress)) {
        return sendJson(res, 403, { ok: false, error: '桥接接口只允许 127.0.0.1 访问', code: 'bridge-loopback-only' });
      }
      if (!verifyBridgeToken(req, bridgeToken)) {
        return sendJson(res, 401, { ok: false, error: '桥接令牌无效', code: 'bridge-unauthorized' });
      }
    }
    if (req.method === 'POST' && pathname === '/api/bridge/heartbeat') {
      try {
        const body = await readBody(req);
        assertAllowedFields(body, ['seatId', 'status', 'currentTaskId', 'note', 'probeNonce', 'requestProbe'], '心跳');
        const hb = scheduler.heartbeat(body);
        log({ at: new Date().toISOString(), action: 'bridge-heartbeat', seatId: hb.seat.seatId, status: hb.seat.status });
        return sendJson(res, 200, { ok: true, ...hb });
      } catch (error) { return sendBridgeError(res, error); }
    }
    if (req.method === 'GET' && pathname === '/api/bridge/tasks') {
      try {
        scheduler.tick();
        return sendJson(res, 200, { ok: true, ...scheduler.listTasksForSeat(q.get('seatId'), q.get('limit')) });
      } catch (error) { return sendBridgeError(res, error); }
    }
    if (req.method === 'POST' && pathname === '/api/bridge/claim') {
      try {
        const body = await readBody(req);
        assertAllowedFields(body, ['taskId', 'seatId'], '领取');
        const claimed = scheduler.claim(body.taskId, body.seatId);
        log({ at: new Date().toISOString(), action: 'bridge-claim', taskId: claimed.task.id, seatId: claimed.task.seatId });
        return sendJson(res, 200, { ok: true, ...claimed });
      } catch (error) { return sendBridgeError(res, error); }
    }
    if (req.method === 'POST' && pathname === '/api/bridge/report') {
      try {
        const body = await readBody(req);
        assertAllowedFields(body, ['taskId', 'seatId', 'status', 'conclusion', 'note', 'progress', 'cost'], '任务状态');
        const reported = scheduler.report(body);
        log({ at: new Date().toISOString(), action: 'bridge-report', taskId: reported.task.id, seatId: reported.task.seatId, status: reported.task.status, queuePosition: reported.queue?.position ?? null });
        return sendJson(res, 200, { ok: true, ...reported });
      } catch (error) { return sendBridgeError(res, error); }
    }
    // ---- Muse 助理调度台（灵感引擎页用，同源只读/三动作）
    if (req.method === 'GET' && pathname === '/api/muse-console') {
      try {
        scheduler.tick();
        return sendJson(res, 200, { ok: true, actions: ['dispatch', 'meeting', 'experience'], ...scheduler.consoleView() });
      } catch (error) { return sendBridgeError(res, error); }
    }
    if (req.method === 'POST' && pathname === '/api/muse-console/action') {
      try {
        const body = await readBody(req);
        const action = String(body?.action ?? '').trim();
        if (!['dispatch', 'meeting', 'experience'].includes(action)) {
          throw new BridgeError('调度台只支持三个动作：dispatch（派单）/ meeting（开会议）/ experience（看经验）', {
            status: 400, code: 'unknown-console-action', field: 'action',
          });
        }
        if (action === 'dispatch') {
          assertAllowedFields(body, ['action', 'title', 'brief', 'etaMinutes', 'files', 'seatId', 'decisionId', 'label', 'isOverflow', 'priority', 'tags'], '派单');
          let title = body.title;
          let brief = body.brief;
          let decision = null;
          if (body.decisionId) {
            decision = scheduler.getDecision(body.decisionId);
            if (!decision) throw new SchedulerError(`判断卡片不存在：${body.decisionId}`, 'decisionId', 404, 'decision-not-found');
            if (!title) title = decision.kind === 'split' ? '拆分待办清单并分批派发' : `处理判断卡片：${decision.title}`;
            if (!brief) brief = `${decision.title}\n${decision.detail || ''}`;
          }
          const dispatched = scheduler.dispatch({
            title,
            brief,
            etaMinutes: body.etaMinutes,
            files: body.files,
            seatId: body.seatId,
            label: body.label,
            isOverflow: body.isOverflow,
            priority: body.priority,
            tags: body.tags,
            source: 'console',
          });
          let resolvedDecision = null;
          if (decision) resolvedDecision = scheduler.resolveDecision(decision.id, `已派单 ${dispatched.task.id}（${dispatched.queue.text}）`);
          log({ at: new Date().toISOString(), action: 'muse-console-dispatch', taskId: dispatched.task.id, suggestedSeat: dispatched.suggestedSeat, queuePosition: dispatched.queue.position, queueAhead: dispatched.queue.ahead });
          return sendJson(res, 200, { ok: true, action, ...dispatched, decision: resolvedDecision });
        }
        if (action === 'meeting') {
          assertAllowedFields(body, ['action', 'topic', 'decisionId', 'taskId', 'members', 'format', 'rounds', 'passes'], '会议');
          let decision = null;
          if (body.decisionId) {
            decision = scheduler.getDecision(body.decisionId);
            if (!decision) throw new SchedulerError(`判断卡片不存在：${body.decisionId}`, 'decisionId', 404, 'decision-not-found');
          }
          let topic = String(body.topic ?? '').trim();
          if (!topic && decision) topic = `[调度裁决] ${decision.title}`;
          if (!topic) topic = '[调度裁决] 动态调度冲突与卡住处理';
          let members = Array.isArray(body.members) && body.members.length ? body.members : null;
          if (!members) {
            const candidates = (controller.drivers ?? [])
              .filter((d) => d && d.kind !== 'mock' && !/^(mock|fake)/.test(String(d.id)))
              .slice(0, 2);
            if (candidates.length < 2) {
              throw new SchedulerError('当前可用驱动不足 2 个，无法开会议；可显式传 members', 'members', 400, 'meeting-members-unavailable');
            }
            members = candidates.map((d) => ({ name: driverLabel(d.id), driverId: d.id }));
          }
          const room = await startRoomFromPanel({
            format: body.format || 'groupchat',
            topic,
            members,
            ...(body.rounds !== undefined ? { rounds: body.rounds } : { rounds: 3 }),
          }, req);
          const resolution = `已开会议 ${room.roomId}`;
          const recorded = scheduler.recordMeeting({ topic, roomId: room.roomId, decisionId: decision?.id ?? null, resolution, now: schedulerNow() });
          log({ at: new Date().toISOString(), action: 'muse-console-meeting', roomId: room.roomId, decisionId: decision?.id ?? null });
          return sendJson(res, 200, { ok: true, action, room, decision: recorded.decision, experience: recorded.experience });
        }
        // experience：看经验
        assertAllowedFields(body, ['action', 'limit'], '看经验');
        return sendJson(res, 200, { ok: true, action, experiences: scheduler.listExperiences(body.limit) });
      } catch (error) { return sendBridgeError(res, error); }
    }
    if (req.method === 'POST' && pathname === '/api/muse-console/import') {
      try {
        const body = await readBody(req);
        assertAllowedFields(body, ['source'], '导入');
        const source = String(body.source ?? 'task-share').trim() || 'task-share';
        if (source === 'live-error') {
          // 实况 error 溢出先接：真实探活失败的驱动 + 任务共享超时/失败条目（不用 probe=0 的 null health 误判）
          let drivers = [];
          let driverProbeError = null;
          try {
            const probes = typeof controller.probeDrivers === 'function' ? await controller.probeDrivers({ force: false }) : [];
            drivers = Array.isArray(probes) ? probes : [];
          } catch (e) { driverProbeError = e?.message || String(e); }
          const liveShare = taskShare.list({ limit: 50 });
          const shareTasks = Array.isArray(liveShare.tasks) ? liveShare.tasks : [];
          const items = buildLiveErrorItems(drivers, shareTasks);
          const imported = scheduler.importItems(items);
          const tickRes = scheduler.tick();
          log({ at: new Date().toISOString(), action: 'muse-console-import-live-error', created: imported.created.length, overflowAssigned: tickRes.overflowAssigned.length });
          return sendJson(res, 200, {
            ok: true,
            source,
            driverCount: drivers.length,
            driverProbeError,
            shareCount: shareTasks.length,
            scanned: items.length,
            excluded: [],
            ...imported,
            overflowAssigned: tickRes.overflowAssigned,
            overflow: overflowSummary(scheduler.state),
          });
        }
        if (source !== 'task-share') {
          throw new BridgeError('导入来源只支持 source=task-share 或 source=live-error', {
            status: 400, code: 'import-unsupported-source', field: 'source',
          });
        }
        const live = taskShare.list({ limit: 50 });
        const liveTasks = Array.isArray(live.tasks) ? live.tasks : [];
        const items = [];
        const excluded = [];
        for (const t of liveTasks) {
          const ref = `task-share:${t.id}`;
          if (t.state === 'done') { excluded.push({ ref, title: t.title, state: t.state, reason: '已完成（终态）' }); continue; }
          if (t.state === 'failed') { excluded.push({ ref, title: t.title, state: t.state, reason: '已失败（终态）', finishNote: t.finishNote || '' }); continue; }
          const overdueMin = Math.round((Number(t.overdueByMs) || 0) / 60000);
          const note = String(t.note || '').trim();
          const wanted = note.includes('[待做]');
          const status = t.overdue ? 'stuck' : (wanted ? 'todo' : 'doing');
          const briefParts = [`来源：任务共享（${t.agentId}，${t.state === 'overdue' ? '超时异常' : '进行中'}）`];
          if (note) briefParts.push(note);
          briefParts.push(`原开始 ${t.startedAt}`);
          briefParts.push(`预计 ${t.etaMinutes} 分钟`);
          if (overdueMin > 0) briefParts.push(`已超时 ${overdueMin} 分钟`);
          items.push({
            externalRef: ref,
            title: t.title,
            brief: briefParts.join('；'),
            etaMinutes: t.etaMinutes,
            status,
            seatId: t.agentId || null,
            source: 'task-share',
            startedAt: t.startedAt,
            conclusion: status === 'stuck'
              ? `任务共享标记超时：已跑 ${Math.round((Number(t.elapsedMs) || 0) / 60000)} 分钟 / 预计 ${t.etaMinutes} 分钟`
              : '',
            note: note || '',
          });
        }
        const imported = scheduler.importItems(items);
        log({ at: new Date().toISOString(), action: 'muse-console-import', source, scanned: liveTasks.length, created: imported.created.length, existing: imported.existing.length, excluded: excluded.length });
        return sendJson(res, 200, { ok: true, source, scanned: liveTasks.length, excluded, ...imported });
      } catch (error) { return sendBridgeError(res, error); }
    }
    if (req.method === 'POST' && pathname === '/api/muse-console/size-plan') {
      try {
        const body = await readBody(req);
        assertAllowedFields(body || {}, ['items', 'seatIds', 'limit'], '大小评估预览');
        if (body && body.items !== undefined && !Array.isArray(body.items)) {
          throw new SchedulerError('items 必须是数组', 'items', 400, 'size-plan-bad-items');
        }
        return sendJson(res, 200, scheduler.planSizeAllocation(body || {}));
      } catch (error) { return sendBridgeError(res, error); }
    }
    if (req.method === 'POST' && pathname === '/api/muse-console/rescue') {
      try {
        const body = await readBody(req);
        assertAllowedFields(body, ['taskId', 'seatId', 'readOnlyFallback'], '卡住互助');
        if (!String(body.taskId || '').trim()) return sendJson(res, 400, { ok: false, error: '缺少 taskId', field: 'taskId' });
        const out = scheduler.rescueTaskNow(body.taskId, {
          seatId: body.seatId ? String(body.seatId).trim() : undefined,
          readOnlyFallback: body.readOnlyFallback === undefined ? true : body.readOnlyFallback !== false,
        }, schedulerNow());
        return sendJson(res, 200, out);
      } catch (error) { return sendBridgeError(res, error); }
    }
    if (req.method === 'GET' && pathname === '/api/muse-console/rescues') {
      const status = q.get('status') ? String(q.get('status')).trim() : null;
      if (status && !['pending', 'assigned', 'resolved', 'closed'].includes(status)) {
        return sendJson(res, 400, { ok: false, error: 'status 只支持 pending/assigned/resolved/closed' });
      }
      const limitRaw = q.get('limit') == null ? 50 : Number(q.get('limit'));
      if (!Number.isInteger(limitRaw) || limitRaw < 1 || limitRaw > 200) return sendJson(res, 400, { ok: false, error: 'limit 须为 1~200 的整数' });
      return sendJson(res, 200, { ok: true, ...scheduler.listRescues({ status, limit: limitRaw }, schedulerNow()) });
    }
    if (req.method === 'POST' && pathname === '/api/muse-console/seat-probe') {
      try {
        const body = await readBody(req);
        assertAllowedFields(body, ['seatId', 'seatIds', 'includeDrivers'], '席位真探活');
        if (body.seatIds !== undefined && (!Array.isArray(body.seatIds) || body.seatIds.some((s) => typeof s !== 'string' || !s.trim()))) {
          return sendJson(res, 400, { ok: false, error: 'seatIds 须为非空字符串数组', field: 'seatIds' });
        }
        if (body.includeDrivers !== undefined && typeof body.includeDrivers !== 'boolean') {
          return sendJson(res, 400, { ok: false, error: 'includeDrivers 须为布尔值', field: 'includeDrivers' });
        }
        let driverProbes;
        if (body.includeDrivers !== false && typeof controller.probeDrivers === 'function') {
          driverProbes = await controller.probeDrivers({ force: false });
        }
        return sendJson(res, 200, scheduler.probeSeatsNow({
          seatId: body.seatId ? String(body.seatId).trim() : undefined,
          seatIds: body.seatIds,
          includeDrivers: body.includeDrivers !== false,
          driverProbes,
        }, schedulerNow()));
      } catch (error) { return sendBridgeError(res, error); }
    }
    if (req.method === 'GET' && pathname === '/api/muse-console/seat-probes') {
      return sendJson(res, 200, { ok: true, ...scheduler.seatProbeView(schedulerNow()) });
    }
    if (req.method === 'GET' && pathname === '/api/muse-console/dispatch-log') {
      try {
        const logView = scheduler.readDispatchLog(q.get('date') || undefined, {
          mode: q.get('mode') || null,
          limit: q.get('limit') || undefined,
        });
        return sendJson(res, 200, { ok: true, ...logView });
      } catch (error) { return sendBridgeError(res, error); }
    }
    if (req.method === 'GET' && pathname === '/api/muse-console/issues') {
      try {
        const issues = scheduler.readIssues(q.get('date') || undefined, {
          category: q.get('category') || null,
          limit: q.get('limit') || undefined,
        });
        return sendJson(res, 200, { ok: true, ...issues });
      } catch (error) { return sendBridgeError(res, error); }
    }
    if (req.method === 'POST' && pathname === '/api/muse-console/think') {
      try {
        const body = await readBody(req);
        assertAllowedFields(body, ['taskId', 'force', 'openMeeting', 'limit', 'members', 'format', 'passes'], '慢任务思考');
        const force = body.force === true;
        const limit = Math.max(1, Math.min(50, Number(body.limit) || 10));
        let thoughts = [];
        if (body.taskId !== undefined && body.taskId !== null && String(body.taskId).trim() !== '') {
          const res = scheduler.thinkTaskNow(String(body.taskId).trim(), { force, now: schedulerNow() });
          if (res.thought) thoughts = [res.thought];
        } else {
          const beforeIds = new Set(scheduler.listThoughts({ limit: 200 }).map((t) => t.id));
          scheduler.tick(schedulerNow());
          thoughts = scheduler.listThoughts({ limit: 200 }).filter((t) => !beforeIds.has(t.id)).slice(0, limit);
        }
        const openedMeetings = [];
        const meetingErrors = [];
        if (body.openMeeting === true) {
          const pending = scheduler.pendingThoughtMeetings().slice(0, Math.max(1, Math.min(10, Number(body.limit) || 3)));
          for (const pm of pending) {
            try {
              let members = Array.isArray(body.members) && body.members.length ? body.members : null;
              if (!members) {
                const candidates = (controller.drivers ?? [])
                  .filter((d) => d && d.kind !== 'mock' && !/^(mock|fake)/.test(String(d.id)))
                  .slice(0, 2);
                if (candidates.length >= 2) members = candidates.map((d) => ({ name: driverLabel(d.id), driverId: d.id }));
              }
              if (!members || members.length < 2) {
                meetingErrors.push({ requestId: pm.id, code: 'meeting-members-unavailable', message: '可用会议成员不足 2 个，会议求助请求保留待开（可传 members 重试）' });
                continue;
              }
              const room = await startRoomFromPanel({
                format: body.format || 'groupchat',
                topic: pm.topic,
                members,
                ...(body.passes !== undefined ? { passes: body.passes } : {}),
                ...(body.format === 'direct' && body.passes === undefined ? { passes: 1 } : (body.format === 'direct' ? {} : { rounds: 2 })),
              }, req);
              const roomId = room?.roomId || room?.id || null;
              const marked = scheduler.markThoughtMeetingOpened(pm.id, roomId, schedulerNow());
              openedMeetings.push({ requestId: pm.id, roomId, taskId: pm.taskId, request: marked.request });
            } catch (e) {
              meetingErrors.push({ requestId: pm.id, code: e?.code || 'meeting-open-failed', message: e?.message || String(e) });
              log({ at: new Date().toISOString(), action: 'think-meeting-open-failed', requestId: pm.id, error: e?.message || String(e) });
            }
          }
        }
        return sendJson(res, 200, {
          ok: true,
          thoughtCount: thoughts.length,
          thoughts,
          openedMeetings,
          meetingErrors,
          pendingThoughtMeetings: scheduler.pendingThoughtMeetings(),
          decisions: thoughts.map((t) => scheduler.getDecision(t.decisionId)).filter(Boolean),
        });
      } catch (error) { return sendBridgeError(res, error); }
    }
    if (req.method === 'GET' && pathname === '/api/muse-console/thoughts') {
      try {
        const limit = q.get('limit') ? Number(q.get('limit')) : 50;
        if (!Number.isFinite(limit) || limit < 1 || limit > 200) {
          throw new SchedulerError('limit 必须是 1~200 的数字', 'limit', 400, 'bad-thought-limit');
        }
        return sendJson(res, 200, {
          ok: true,
          thoughts: scheduler.listThoughts({ taskId: q.get('taskId') || undefined, limit }),
          pendingThoughtMeetings: scheduler.pendingThoughtMeetings(),
          rules: {
            slowThinkRatio: scheduler.slowThinkRatio,
            noReplyThinkMs: scheduler.noReplyThinkMs,
            stuckFactor: 1.5,
          },
        });
      } catch (error) { return sendBridgeError(res, error); }
    }
    if (req.method === 'POST' && pathname === '/api/muse-console/rollback') {
      try {
        const body = await readBody(req);
        assertAllowedFields(body, ['optimizationId', 'by'], '回滚优化');
        const result = scheduler.rollbackOptimization(body.optimizationId, { by: body.by || 'console' });
        log({ at: new Date().toISOString(), action: 'muse-console-rollback', optimizationId: result.optimization.id, optId: result.optimization.optId, by: result.optimization.rolledBackBy });
        return sendJson(res, 200, result);
      } catch (error) { return sendBridgeError(res, error); }
    }
    if (req.method === 'GET' && pathname === '/api/muse-console/overflow-config') {
      try {
        return sendJson(res, 200, { ok: true, ...scheduler.overflowConfigView(), overflow: overflowSummary(scheduler.state) });
      } catch (error) { return sendBridgeError(res, error); }
    }
    if (req.method === 'POST' && pathname === '/api/muse-console/overflow-config') {
      try {
        const body = await readBody(req);
        assertAllowedFields(body, ['gear', 'autoClaimAllIdle', 'executorSlots'], '溢出档位配置');
        // 注意：只改档位/拉满配置与容量上限，不调用 scheduler.tick() —— 切到 S 档不立即分配任务、不真开六路
        const result = scheduler.setOverflowConfig(body);
        log({ at: new Date().toISOString(), action: 'muse-console-overflow-config', gear: result.gear, autoClaimAllIdle: result.autoClaimAllIdle, executorSlots: result.executorSlots });
        return sendJson(res, 200, result);
      } catch (error) { return sendBridgeError(res, error); }
    }
    if (req.method === 'GET' && pathname === '/api/muse-console/shared-experiences') {
      try {
        return sendJson(res, 200, { ok: true, ...scheduler.experienceShareView(), experiences: scheduler.readSharedExperiences(q.get('limit')) });
      } catch (error) { return sendBridgeError(res, error); }
    }
    if (req.method === 'GET' && pathname === '/api/experience-library') {
      try {
        const includeRetired = q.get('includeRetired') === '1' || q.get('includeRetired') === 'true';
        const items = globalExperience.list({
          domain: q.get('domain') || undefined,
          tier: q.get('tier') || undefined,
          tag: q.get('tag') || undefined,
          includeRetired,
          limit: q.get('limit') || undefined,
        });
        return sendJson(res, 200, { ok: true, summary: globalExperience.summary(), count: items.length, items });
      } catch (error) { return sendBridgeError(res, error); }
    }
    if (req.method === 'POST' && pathname === '/api/experience-library') {
      try {
        const body = await readBody(req);
        assertAllowedFields(body, ['domain', 'tags', 'tier', 'tip', 'detail', 'evidence', 'source'], '新增全局经验');
        const item = globalExperience.add(body);
        log({ at: new Date().toISOString(), action: 'global-experience-add', id: item.id, domain: item.domain, tier: item.tier });
        let sync = null;
        try {
          sync = sharedSync.onIngest(item, schedulerNow());
        } catch (syncError) {
          log({ at: new Date().toISOString(), action: 'shared-sync-ingest-failed', id: item.id, error: syncError?.message ?? String(syncError) });
          sync = { ok: false, trigger: 'ingest', error: syncError?.message ?? String(syncError) };
        }
        const fresh = globalExperience.state.items.find((x) => x.id === item.id) || item;
        return sendJson(res, 200, { ok: true, item: JSON.parse(JSON.stringify(fresh)), summary: globalExperience.summary(), sync });
      } catch (error) { return sendBridgeError(res, error); }
    }
    if (req.method === 'POST' && pathname === '/api/experience-library/prune') {
      try {
        const body = await readBody(req);
        assertAllowedFields(body, [], '经验淘汰');
        const retired = globalExperience.pruneExpired();
        return sendJson(res, 200, { ok: true, retiredCount: retired.length, retired, summary: globalExperience.summary() });
      } catch (error) { return sendBridgeError(res, error); }
    }
    if (req.method === 'GET' && pathname === '/api/experience-library/match') {
      try {
        let taskLike = { title: q.get('title') || '', brief: q.get('brief') || '', label: q.get('label') || '' };
        const taskId = q.get('taskId');
        if (taskId) {
          const found = scheduler.state.tasks.find((t) => t.id === taskId);
          if (!found) throw new SchedulerError(`任务不存在：${taskId}`, 'taskId', 404, 'task-not-found');
          taskLike = found;
        }
        const picked = globalExperience.previewForTask(taskLike);
        return sendJson(res, 200, { ok: true, taskId: taskId || null, ...picked });
      } catch (error) { return sendBridgeError(res, error); }
    }
    if (req.method === 'GET' && pathname === '/api/experience/stats') {
      return sendJson(res, 200, { ok: true, ...globalExperience.stats() });
    }
    if (req.method === 'GET' && pathname === '/api/shared-sync') {
      try {
        return sendJson(res, 200, { ok: true, ...sharedSync.view(q.get('limit')) });
      } catch (error) { return sendBridgeError(res, error); }
    }
    if (req.method === 'POST' && pathname === '/api/shared-sync/run') {
      try {
        const body = await readBody(req);
        assertAllowedFields(body, ['trigger', 'force'], '共享同步触发');
        if (body.trigger !== undefined && body.trigger !== 'nightly') {
          throw new BridgeError('共享同步手动触发 trigger 只支持 nightly（夜里汇总）', { status: 400, code: 'bad-sync-trigger', field: 'trigger' });
        }
        if (body.force !== undefined && typeof body.force !== 'boolean') {
          throw new BridgeError('force 必须是布尔值', { status: 400, code: 'bad-sync-force', field: 'force' });
        }
        const result = sharedSync.runNightly(schedulerNow(), { force: body.force === true });
        log({ at: new Date().toISOString(), action: 'shared-sync-manual-run', ran: result.ran === true, nightKey: result.nightKey || null });
        return sendJson(res, 200, { ...result, view: sharedSync.view(20) });
      } catch (error) { return sendBridgeError(res, error); }
    }

    // ---- 会议厅：建房写接口 + 只读公开面（不带 internal / private / driverId）
    if (req.method === 'POST' && pathname === '/api/rooms') {
      const body = await readBody(req);
      return sendJson(res, 200, await startRoomFromPanel(body, req));
    }
    if (req.method === 'GET' && pathname === '/api/health-snapshot') {
      try {
        const snapshot = await getHealthSnapshot();
        return sendJson(res, 200, snapshot);
      } catch {
        return sendJson(res, 503, { error: 'snapshot_unavailable' });
      }
    }
    if (req.method === 'GET' && pathname === '/api/perf') {
      const snap = perfMetrics.snapshot();
      if (q.get('format') === 'md') {
        const topN = Math.max(0, Math.min(64, Math.floor(Number(q.get('topN')) || 10)));
        const md = formatMetricsMarkdown(snap, { topN });
        res.writeHead(200, { 'content-type': 'text/markdown; charset=utf-8', 'cache-control': 'no-store' });
        res.end(md);
        return;
      }
      return sendJson(res, 200, { ok: true, ...snap });
    }
    if (req.method === 'GET' && pathname === '/api/rooms') {
      return sendJsonOptimized(req, res, 200, { rooms: listRooms(sessionsRoot) }, {
        cacheControl: 'no-cache',
        etag: true,
        gzipMinBytes: 1024,
      });
    }
    if (req.method === 'GET' && pathname === '/api/room-formats') {
      // 形式清单优先读 Core PluginRegistry，页面不写死规则集
      const fromReg = controller.registry?.listRoomFormats?.();
      return sendJson(res, 200, { formats: fromReg?.length ? fromReg : ROOM_FORMATS });
    }
    if (req.method === 'GET' && pathname === '/api/room') {
      const roomId = String(q.get('id') ?? '');
      const waitMs = Math.max(0, Math.min(Number(q.get('waitMs')) || 0, 120000));
      const waitTurn = q.get('waitTurn') === '1' || q.get('waitTurn') === 'true';
      const afterSeq = Number(q.get('afterSeq') ?? 0) || 0;
      let detail = readRoom(sessionsRoot, roomId);
      let manualInfo = readManualPending(sessionsRoot, roomId);
      if (waitMs > 0) {
        const deadline = Date.now() + waitMs;
        while (Date.now() < deadline) {
          const alreadyEnded = detail.events.some((e) => e.type === 'game.ended');
          const latestSeq = detail.events.length ? (detail.events[detail.events.length - 1]?.seq ?? 0) : 0;
          const turnReady = waitTurn && Boolean(manualInfo?.pending) && latestSeq > afterSeq;
          if (alreadyEnded || !roomRuns.has(roomId) || turnReady) break;
          await new Promise((r) => setTimeout(r, Math.min(80, Math.max(15, deadline - Date.now()))));
          detail = readRoom(sessionsRoot, roomId);
          if (waitTurn) manualInfo = readManualPending(sessionsRoot, roomId);
        }
      }
      detail.manualPending = manualInfo?.pending ?? null;
      // 进程内运行态：页面靠它区分「真在生成」和「早就挂了只是文件还停在 running」
      const live = roomRuns.get(roomId);
      const roomDriverIds = [
        ...(controller.drivers ?? []).map((d) => d.id),
        ...(driverSpecs ?? []).map((s) => s.id),
      ].filter(Boolean);
      const timeouts = live
        ? (Array.isArray(live.timeouts) ? live.timeouts.slice() : [])
        : (Array.isArray(detail.timeouts) ? detail.timeouts : []);
      const rawFailures = live
        ? (Array.isArray(live.failures) ? live.failures.slice() : [])
        : (Array.isArray(detail.failures) ? detail.failures : []);
      const failures = rawFailures.map((f) => ({
        actorId: f?.actorId ?? null,
        at: f?.at ?? null,
        round: f?.round ?? null,
        phase: f?.phase ?? null,
        code: f?.code ? String(f.code).slice(0, 80) : null,
        message: f?.message ? sanitizePublicRoomMessage(f.message, { driverIds: roomDriverIds }) : null,
      }));
      detail.turns = (Array.isArray(detail.turns) ? detail.turns : []).map((t) => ({
        ...t,
        driverId: null,
        error: t?.error ? sanitizePublicRoomMessage(t.error, { driverIds: roomDriverIds }) : null,
      }));
      detail.timeouts = timeouts;
      detail.failures = failures;
      detail.conclusion = buildRoomConclusion(detail, { timeouts, failures, driverIds: roomDriverIds });
      detail.run = live
        ? {
          live: true,
          startedAt: live.startedAt,
          ms: Date.now() - live.startedAt,
          lastBeatAt: live.lastBeatAt ?? null,
          idleMs: live.lastBeatAt ? Date.now() - live.lastBeatAt : null,
          actorId: live.actorId ?? null,
          beatKind: live.beatKind ?? null,
          timeouts: timeouts.slice(),
          failures: failures.slice(),
        }
        : { live: false };
      const clientSig = String(q.get('clientSig') ?? '').trim();
      const wantDelta = q.get('delta') === '1' || q.get('delta') === 'true' || Boolean(clientSig);
      if (wantDelta) {
        const delta = buildRoomDeltaResponse(detail.events, {
          roomId,
          afterSeq,
          maxItems: Math.max(1, Math.min(500, Number(q.get('maxItems')) || 200)),
          clientSig,
        });
        if (delta.mode === 'noop') {
          return sendJsonOptimized(req, res, 200, {
            ok: true,
            roomId,
            mode: 'noop',
            sig: delta.sig,
            total: delta.total,
            run: detail.run,
            manualPending: detail.manualPending,
          }, { cacheControl: 'no-store' });
        }
        return sendJsonOptimized(req, res, 200, {
          ...detail,
          mode: delta.mode,
          sig: delta.sig,
          total: delta.total,
          nextAfterSeq: delta.nextAfterSeq,
          truncated: delta.truncated,
          events: delta.items,
        }, { cacheControl: 'no-cache', etag: true, gzipMinBytes: 1024 });
      }
      return sendJsonOptimized(req, res, 200, detail, {
        cacheControl: 'no-cache',
        etag: true,
        gzipMinBytes: 1024,
      });
    }
    if (req.method === 'GET' && pathname === '/api/room/manual') {
      return sendJson(res, 200, readManualPending(sessionsRoot, q.get('id')));
    }
    if (req.method === 'POST' && pathname === '/api/room/chair') {
      // 主席插话：不排队、不占轮次，随时能说一句。只认 p0，别人走这个口一律拒。
      const body = await readBody(req);
      const roomId = String(body?.roomId ?? '').trim();
      const content = String(body?.content ?? '').trim();
      if (!roomId) return sendJson(res, 400, { error: 'roomId 必填', code: 'bad-room', field: 'roomId' });
      if (!content) return sendJson(res, 400, { error: '插话内容不能为空', code: 'empty-content', field: 'content' });
      if (content.length > 4000) return sendJson(res, 400, { error: '插话超过 4000 字', code: 'content-too-long', field: 'content' });
      const rec = roomRuns.get(roomId);
      if (!rec) return sendJson(res, 409, { error: '这个房间没在跑（可能已经结束）', code: 'room-not-running' });
      const chair = rec.runner.state?.internal?.chair ?? null;
      if (!chair) return sendJson(res, 409, { error: '这个房间没有主席位', code: 'no-chair' });
      // 用房间自己的规则集提交：圆桌认「主席插话」，直聊没有主席（这里本来也进不来）
      const ruleset = rec.runner?.ruleset ?? roundtable;
      const result = submitAction(rec.runner.state, ruleset, chair, { action: 'speak', content }, { now: Date.now(), seq: rec.runner.seq });
      if (!result.ok) return sendJson(res, 400, { error: result.error ?? '插话被拒', code: result.code ?? 'chair-speak-rejected' });
      rec.runner.state = result.state;
      rec.runner.seq = result.nextSeq;
      if (rec.runner.store) rec.runner.store.append(roomId, result.events);
      for (const e of result.events) {
        try { rec.runner.onEvent(e); } catch { /* 隔离回调异常 */ }
        try {
          controller.events?.emit?.({
            type: `room.${e.type}`,
            roomId,
            round: e.round ?? 0,
            seq: e.seq,
            phase: e.phase ?? null,
            actorId: e.actorId ?? null,
            at: e.at,
            payload: e.payload,
          });
        } catch { /* 隔离 EventBus 异常 */ }
      }
      return sendJson(res, 200, { ok: true, roomId, chair, seq: rec.runner.seq });
    }
    if (req.method === 'POST' && pathname === '/api/room/speak') {
      const body = await readBody(req);
      return sendJson(res, 200, submitManualSpeak(sessionsRoot, body));
    }
    if (req.method === 'POST' && pathname === '/api/room/invite') {
      const body = await readBody(req);
      return sendJson(res, 200, await inviteRoomMembers(body));
    }
    if (req.method === 'POST' && pathname === '/api/room/end') {
      const body = await readBody(req);
      const roomId = String(body?.roomId ?? '').trim();
      const reason = String(body?.reason ?? 'groupchatEnded').trim().slice(0, 80) || 'groupchatEnded';
      if (!roomId) return sendJson(res, 400, { error: 'roomId 必填', code: 'bad-room', field: 'roomId' });
      const rec = roomRuns.get(roomId);
      if (!rec) {
        const detail = readRoom(sessionsRoot, roomId);
        const alreadyEnded = (detail.events ?? []).some((e) => e.type === 'game.ended');
        if (alreadyEnded) return sendJson(res, 200, { ok: true, roomId, status: 'ended', alreadyEnded: true });
        return sendJson(res, 409, { error: '这个房间没在跑', code: 'room-not-running' });
      }
      // 若当前正停在 manual/caller pending，优先通过 action.json 正常收尾
      const pendingInfo = readManualPending(sessionsRoot, roomId);
      if (pendingInfo?.pending) {
        try {
          submitManualSpeak(sessionsRoot, {
            roomId,
            actorId: pendingInfo.pending.actorId,
            actionId: pendingInfo.pending.actionId,
            action: 'end',
            reason,
          });
          return sendJson(res, 200, { ok: true, roomId, status: 'ending', via: 'manual-action' });
        } catch { /* 退回直接结束状态机 */ }
      }
      // 全 AI 运行中：直接向房间状态机提交终局事件，阻止进入下一轮
      const endedEvt = {
        seq: rec.runner.seq,
        at: Date.now(),
        type: 'game.ended',
        actorId: null,
        audience: 'all',
        round: rec.runner.state?.round ?? 0,
        phase: rec.runner.state?.phase ?? null,
        payload: { winner: null, reason },
      };
      rec.runner.state = {
        ...rec.runner.state,
        status: 'ended',
        endedReason: reason,
        pending: null,
      };
      rec.runner.seq += 1;
      if (rec.runner.store) rec.runner.store.append(roomId, [endedEvt]);
      try {
        controller.events?.emit?.({
          type: 'room.game.ended',
          roomId,
          round: endedEvt.round,
          seq: endedEvt.seq,
          phase: endedEvt.phase,
          actorId: null,
          at: endedEvt.at,
          payload: endedEvt.payload,
        });
      } catch { /* ignore */ }
      roomRuns.delete(roomId);
      return sendJson(res, 200, { ok: true, roomId, status: 'ended', via: 'host-end' });
    }

    if (req.method === 'GET' && pathname === '/api/workbench-conversations') {
      const limit = Number(q.get('limit') ?? 300);
      const labelOf = (id) => controller.agentDirectory?.get(id)?.name ?? null;
      return sendJson(res, 200, readConversationUsage(sessionsRoot, { limit, labelOf }));
    }
    if (req.method === 'GET' && pathname === '/api/fleet') {
      const limit = Number(q.get('limit') ?? 80);
      const labelOf = (id) => controller.agentDirectory?.get(id)?.name ?? null;
      return sendJsonOptimized(req, res, 200, readFleet(sessionsRoot, { limit, labelOf }), {
        cacheControl: 'no-cache',
        etag: true,
        gzipMinBytes: 1024,
      });
    }
    if (req.method === 'GET' && pathname === '/api/health') {      // pid 供启动器做存活校验：只认端口指纹会在进程将死时误判（复审 Q6）。
      return sendJson(res, 200, { ok: true, pid: process.pid, sessionsRoot, at: new Date().toISOString(), lock: lock.snapshot() });
    }

    if (req.method === 'GET' && pathname === '/api/lock') {
      return sendJson(res, 200, lock.snapshot());
    }

    if (req.method === 'GET' && pathname === '/api/job') {
      return sendJson(res, 200, describeJob(sessionsRoot, jobs, lock, q.get('id')));
    }

    if (req.method === 'GET' && pathname === '/api/stream') {
      hub.add(req, res);
      return;
    }

    // ---- 本次会话的全部产物（v10：不用再去 sessions 目录里翻） ----------------
    if (req.method === 'GET' && pathname === '/api/artifacts') {
      const dir = resolveSessionDir(sessionsRoot, q.get('id'));
      const r = listArtifacts(dir);
      return sendJson(res, r.status, r.payload);
    }

    if (req.method === 'GET' && pathname === '/api/artifact') {
      const dir = resolveSessionDir(sessionsRoot, q.get('id'));
      // raw/download 走字节流：图片/PDF 内联，其余附件。文本预览仍走 readArtifactFile。
      if (q.get('raw') === '1' || q.get('download') === '1') {
        const rr = readArtifactRaw(dir, q.get('taskId'), { download: q.get('download') === '1', name: q.get('name') });
        if (rr.headers) {
          res.writeHead(rr.status, rr.headers);
          return res.end(rr.body);
        }
        return sendJson(res, rr.status, rr.payload);
      }
      if (q.get('mode') === 'diff') {
        const r = await readTaskDiff(dir, q.get('taskId'));
        return sendJson(res, r.status, r.payload);
      }
      const r = readArtifactFile(dir, q.get('taskId'));
      if (r.headers) {
        res.writeHead(r.status, r.headers);
        return res.end(r.body);
      }
      return sendJson(res, r.status, r.payload);
    }

    // ---- 任务执行进度（豆包自己的拆解与完成状态） -------------------------
    if (req.method === 'GET' && pathname === '/api/agent-tasks') {
      const id = q.get('id');
      if (id) {
        const run = agentTasks.getRun(id);
        if (!run) return sendJson(res, 404, { error: `批次不存在：${id}` });
        return sendJson(res, 200, { run });
      }
      return sendJson(res, 200, { runs: agentTasks.listRuns(), current: agentTasks.currentRun() });
    }
    if (req.method === 'POST' && pathname === '/api/agent-tasks') {
      const body = await readBody(req);
      const run = agentTasks.push(body);
      log({ at: new Date().toISOString(), action: 'agent-tasks-push', runId: run.id, percent: run.progress.percent });
      return sendJson(res, 200, { ok: true, run });
    }
    if (req.method === 'POST' && pathname === '/api/agent-tasks/status') {
      const body = await readBody(req);
      const run = agentTasks.setStatus(String(body.runId ?? ''), String(body.taskId ?? ''), body.status, body.detail);
      return sendJson(res, 200, { ok: true, run });
    }

    // ---- 任务共享（开始/预计时长/完成上报 + 超时标异常） -------------------
    if (req.method === 'GET' && pathname === '/api/seat-sessions') {
      return sendJson(res, 200, { ok: true, seats: seatSessions.list(), archive: seatSessions.data.archive });
    }
    if (req.method === 'POST' && pathname === '/api/seat-sessions/update') {
      const body = await readBody(req);
      try { return sendJson(res, 200, { ok: true, seat: seatSessions.update(body.seatId, body) }); }
      catch (e) { return sendJson(res, 400, { error: String(e?.message || e) }); }
    }
    if (req.method === 'POST' && pathname === '/api/seat-sessions/rotate') {
      const body = await readBody(req);
      try { return sendJson(res, 200, { ok: true, seat: seatSessions.rotate(body.seatId, body.newSessionId, body.handoffCard) }); }
      catch (e) { return sendJson(res, 400, { error: String(e?.message || e) }); }
    }
    if (req.method === 'POST' && pathname === '/api/idle-social/check') {
      const body = await readBody(req).catch(() => ({}));
      const verdict = canStartIdleSocial({ seats: Array.isArray(body.seats) ? body.seats : [], todayCount: Number(body.todayCount) || 0, lastStartedAt: body.lastStartedAt || null });
      return sendJson(res, 200, { ok: true, verdict, topic: verdict.ok ? buildIdleTopic(body.idea || {}) : null });
    }
    // ---- 插件清单（启用/停用/卸载归档/恢复） -------------------------------
    if (req.method === 'GET' && pathname === '/api/plugin-catalog') {
      return sendJson(res, 200, { ok: true, ...pluginCatalog.list() });
    }
    if (req.method === 'POST' && pathname === '/api/plugin-catalog/toggle') {
      const body = await readBody(req);
      const plugin = pluginCatalog.toggle(body.id, body.enabled);
      log({ at: new Date().toISOString(), action: 'plugin-toggle', id: plugin.id, enabled: plugin.enabled });
      return sendJson(res, 200, { ok: true, plugin });
    }
    if (req.method === 'POST' && pathname === '/api/plugin-catalog/uninstall') {
      const body = await readBody(req);
      const plugin = pluginCatalog.uninstall(body.id);
      log({ at: new Date().toISOString(), action: 'plugin-uninstall', id: plugin.id });
      return sendJson(res, 200, { ok: true, plugin });
    }
    if (req.method === 'POST' && pathname === '/api/plugin-catalog/restore') {
      const body = await readBody(req);
      const plugin = pluginCatalog.restore(body.id);
      log({ at: new Date().toISOString(), action: 'plugin-restore', id: plugin.id });
      return sendJson(res, 200, { ok: true, plugin });
    }

    // ---- 会议厅结论库（只读汇总，结论现算不落盘，防两份真相） ----------------
    if (req.method === 'GET' && pathname === '/api/room-conclusions') {
      const limit = Math.max(1, Math.min(200, Number(q.get('limit')) || 50));
      const needle = String(q.get('q') ?? '').trim().toLowerCase();
      const conclusions = [];
      for (const room of listRooms(sessionsRoot)) {
        if (conclusions.length >= limit) break;
        if (room.rulesetId === 'werewolf') continue;
        let detail;
        try { detail = readRoom(sessionsRoot, room.id); } catch { continue; }
        const c = detail.conclusion ?? {};
        const row = {
          roomId: room.id,
          topic: room.topic ?? detail.room?.topic ?? null,
          formatId: room.rulesetId ?? null,
          formatName: room.format?.name ?? null,
          createdAt: room.createdAt ?? null,
          participants: room.participantNames ?? [],
          ended: (detail.events ?? []).some((e) => e.type === 'game.ended'),
          source: c.source ?? 'empty',
          text: c.text ?? '',
          validSpeechCount: c.validSpeechCount ?? 0,
        };
        if (needle && ![row.topic, row.text, row.participants.join(' ')].join(' ').toLowerCase().includes(needle)) continue;
        conclusions.push(row);
      }
      return sendJson(res, 200, { ok: true, conclusions });
    }

    if (req.method === 'POST' && pathname === '/api/room-conclusions/to-tasks') {
      try {
        const body = await readBody(req);
        assertAllowedFields(body, ['roomId', 'text', 'topic'], '结论转任务');
        let roomId = String(body.roomId ?? '').trim() || null;
        let text = String(body.text ?? '').trim();
        let topic = String(body.topic ?? '').trim();
        if (roomId) {
          let detail;
          try { detail = readRoom(sessionsRoot, roomId); } catch (e) {
            return sendJson(res, e.status || 404, { ok: false, error: e.message, code: e.code || 'room-not-found' });
          }
          const c = detail.conclusion ?? {};
          topic = topic || detail.room?.topic || '';
          text = (c.source && c.source !== 'empty' && c.validSpeechCount > 0) ? String(c.text ?? '').trim() : '';
        }
        if (!roomId && !text) throw new SchedulerError('缺少 roomId 或结论 text', 'roomId', 400, 'conclusion-required');
        const lines = text.split(/\r?\n/).map((l) => l.replace(/^\s*(?:[-*•]|\d+[.、)])\s*/, '').trim()).filter(Boolean);
        if (!lines.length) return sendJson(res, 200, { ok: true, roomId, created: [], existing: [], skipped: [{ reason: 'empty-conclusion' }], message: '空结论，不入队' });
        const { tasks: converted } = convertConclusion({
          id: roomId || 'conclusion-text',
          topicId: topic || roomId || 'conclusion',
          summary: text,
          actionItems: lines.map((title) => ({ title: title.slice(0, 120), ownerId: 'scheduler' })),
        });
        let hash = 0;
        for (const ch of text) hash = ((hash * 31) + ch.codePointAt(0)) >>> 0;
        const refBase = roomId ? `room-conclusion:${roomId}` : `room-conclusion:text:${hash.toString(16)}`;
        const items = converted.map((t, i) => ({
          externalRef: `${refBase}:${i}`,
          sourceRoomId: roomId,
          title: t.title,
          brief: `会议结论转任务${topic ? `（${topic}）` : ''}：\n${text}`,
          status: 'todo',
          source: 'room-conclusion',
          tags: ['meeting-conclusion'],
        }));
        const imported = scheduler.importItems(items);
        log({ at: new Date().toISOString(), action: 'room-conclusion-to-tasks', roomId, created: imported.created.length, existing: imported.existing.length });
        return sendJson(res, 200, { ok: true, roomId, topic: topic || null, ...imported, duplicate: imported.created.length === 0 && imported.existing.length > 0 });
      } catch (error) { return sendBridgeError(res, error); }
    }

    if (req.method === 'GET' && pathname === '/api/task-share') {
      return sendJson(res, 200, { ok: true, ...taskShare.list({ limit: q.get('limit') }) });
    }
    if (req.method === 'GET' && pathname === '/api/ledger/timestamps') {
      const source = String(q.get('source') || 'scheduler').trim();
      if (!['scheduler', 'task-share'].includes(source)) return sendJson(res, 400, { ok: false, error: 'source 只支持 scheduler 或 task-share' });
      const limitRaw = q.get('limit') == null ? 100 : Number(q.get('limit'));
      if (!Number.isInteger(limitRaw) || limitRaw < 1 || limitRaw > 500) return sendJson(res, 400, { ok: false, error: 'limit 须为 1~500 的整数' });
      const now = Date.now();
      const items = source === 'task-share'
        ? taskShare.list({ limit: limitRaw }).tasks.map((t) => {
            const led = taskShareToLedger(t, now);
            return { id: led.id, title: led.title, owner: led.owner, status: led.status, source, ...ledgerTimestamps(led, now) };
          })
        : (scheduler.state.tasks || []).slice(0, limitRaw).map((t) => {
            const view = taskView(t, now);
            return { id: view.id, title: view.title, owner: view.seatId || null, status: view.status, source, ...ledgerTimestamps(view, now) };
          });
      return sendJson(res, 200, { ok: true, at: new Date(now).toISOString(), source, count: items.length, items });
    }
    if (req.method === 'POST' && pathname === '/api/task-share/start') {
      const body = await readBody(req);
      const task = taskShare.start(body);
      log({ at: new Date().toISOString(), action: 'task-share-start', id: task.id, agentId: task.agentId, etaMinutes: task.etaMinutes });
      return sendJson(res, 200, { ok: true, task });
    }
    if (req.method === 'POST' && pathname === '/api/task-share/finish') {
      const body = await readBody(req);
      const task = taskShare.finish(body);
      log({ at: new Date().toISOString(), action: 'task-share-finish', id: task.id, agentId: task.agentId, state: task.state });
      // agent 互助触发器：共享任务失败自动开会议厅话题找人帮忙。
      // 防环：互助话题本身产生的任务带 [互助] 标记，失败不再二次触发。
      let helpRoom = null;
      if (task.state === 'failed' && !String(task.note || '').includes('[互助]')) {
        try {
          helpRoom = await startRoomFromPanel({
            format: 'groupchat',
            topic: `[互助] ${task.agentId} 的任务失败了：${task.title}`,
            members: [
              { name: 'Gemini', driverId: 'gemini-chat' },
              { name: '豆包', driverId: 'doubao' },
            ],
            rounds: 3,
            openingMessage: `求助：${task.agentId} 的任务「${task.title}」失败了${task.note ? `（备注：${task.note}）` : ''}。请两位一起想办法：根因可能是什么、怎么绕开或修复、下一步谁来做。结论请给可执行步骤。`,
          }, req);
          log({ at: new Date().toISOString(), action: 'help-room-opened', taskId: task.id, room: helpRoom?.id || helpRoom?.roomId || null });
        } catch (e) {
          log({ at: new Date().toISOString(), action: 'help-room-failed', taskId: task.id, error: String(e?.message || e) });
        }
      }
      return sendJson(res, 200, { ok: true, task, helpRoom });
    }

    if (req.method === 'GET' && pathname === '/api/dispatch-round') {
      const { tasks } = taskShare.list({ limit: 100 });
      const now = Date.now();
      const round = balancedRound({ now, locks: {}, seats: [], tasks: tasks.map(t => ({
        id: t.id, title: t.title, status: t.state === 'overdue' ? 'blocked' : t.state,
        etaMinutes: t.etaMinutes, enqueuedAt: now - (t.elapsedMs || 0), tags: t.tags || [] })) });
      return sendJson(res, 200, { ok: true, suggestions: round.suggestions,
        deferred: round.deferred.map(d => ({ id: d.task.id, reason: d.reason })),
        columns: groupByColumn(tasks.map(t => ({ id: t.id, status: t.state, overdue: t.overdue }))).counts });
    }

    if (req.method === 'GET' && pathname === '/api/seats/health-forecast') {
      return sendJson(res, 200, { ok: true, ...scheduler.healthForecast() });
    }
    if (req.method === 'GET' && pathname === '/api/dispatch/cost-route') {
      try {
        const taskId = String(q.get('taskId') || '').trim();
        if (!taskId) return sendJson(res, 400, { ok: false, error: '缺少 taskId' });
        return sendJson(res, 200, { ok: true, ...scheduler.costRoute(taskId) });
      } catch (error) { return sendBridgeError(res, error); }
    }
    if (req.method === 'GET' && pathname === '/api/mobile/notifications') {
      try { return sendJson(res, 200, { ok: true, ...scheduler.mobileNotifications(q.get('since')) }); }
      catch (error) { return sendBridgeError(res, error); }
    }

    if (req.method === 'GET' && pathname === '/api/member-bindings') {
      return sendJson(res, 200, { bindings: memberBindings.list(), path: memberBindings.path });
    }
    if (req.method === 'POST' && pathname === '/api/member-bindings') {
      const body = await readBody(req);
      const row = memberBindings.set(body);
      log({ at: new Date().toISOString(), action: 'member-binding-saved', driverId: row.driverId, conversationId: row.conversationId });
      try { hub.broadcast('memberBindings.changed', { driverId: row.driverId }); } catch { /* 通知失败不影响结果 */ }
      return sendJson(res, 200, { ok: true, binding: row });
    }
    if (req.method === 'DELETE' && pathname === '/api/member-bindings') {
      const driverId = q.get('driver') ?? '';
      const gone = memberBindings.clear(driverId);
      log({ at: new Date().toISOString(), action: 'member-binding-cleared', driverId, existed: gone });
      try { hub.broadcast('memberBindings.changed', { driverId }); } catch { /* 同上 */ }
      return sendJson(res, 200, { ok: true, existed: gone });
    }

    // ---- V2 阶段 1：成员仓库 / 职位系统 ---------------------------------------
    if (req.method === 'GET' && pathname === '/api/formation/agents') {
      const view = await formationAgentList();
      return sendJson(res, 200, { ok: true, ...view });
    }
    if (req.method === 'POST' && pathname === '/api/formation/agents/test') {
      const body = await readBody(req);
      const id = String(body.id ?? '').trim();
      if (!id) return sendJson(res, 400, { error: '成员 id 必填', field: 'id' });
      if (!driverSpecs.some((d) => d.id === id)) return sendJson(res, 404, { error: `没有这个成员：${id}`, field: 'id' });
      const view = await formationAgentList();
      const agent = view.agents.find((a) => a.id === id);
      const reachable = Boolean(agent && (agent.status === 'connected' || agent.status === 'busy'));
      log({ at: new Date().toISOString(), action: 'formation-agent-test', driverId: id, reachable, status: agent?.status ?? null });
      return sendJson(res, 200, {
        ok: reachable, id, status: agent?.status ?? 'unknown', detail: agent?.healthDetail ?? null, probedAt: view.probedAt,
        note: '探活=真实调用成员驱动的 health() 检查连通性，不等于发送测试消息；不修改成员配置',
      });
    }
    if (req.method === 'POST' && pathname === '/api/formation/agents/profile') {
      const body = await readBody(req);
      const id = String(body.id ?? '').trim();
      if (!id) return sendJson(res, 400, { error: '成员 id 必填', field: 'id' });
      if (!driverSpecs.some((d) => d.id === id)) return sendJson(res, 404, { error: `没有这个成员：${id}`, field: 'id' });
      const profile = profileStore.set(id, body);
      log({ at: new Date().toISOString(), action: 'formation-agent-profile-saved', driverId: id });
      try { hub.broadcast('formation.changed', { kind: 'agent', id }); } catch { /* 通知失败不影响保存 */ }
      return sendJson(res, 200, { ok: true, id, profile });
    }
    if (req.method === 'GET' && pathname === '/api/formation/roles') {
      return sendJson(res, 200, {
        ok: true, roles: roleManager.list(), rolesPath: roleManager.path,
        meta: {
          capabilities: [...CANONICAL_CAPABILITIES],
          permissionKeys: [...PERMISSION_KEYS],
          permissionLabels: { ...PERMISSION_LABELS },
          permissionDescriptions: { ...PERMISSION_DESCRIPTIONS },
        },
      });
    }
    if (req.method === 'POST' && pathname === '/api/formation/roles') {
      const body = await readBody(req);
      const role = roleManager.upsert(body);
      log({ at: new Date().toISOString(), action: 'formation-role-saved', roleId: role.id });
      try { hub.broadcast('formation.changed', { kind: 'role', id: role.id }); } catch { /* 同上 */ }
      return sendJson(res, 200, { ok: true, role });
    }
    if (req.method === 'DELETE' && pathname === '/api/formation/roles') {
      const id = String(q.get('id') ?? '').trim();
      if (!id) return sendJson(res, 400, { error: '职位 id 必填', field: 'id' });
      const gone = roleManager.remove(id);
      if (!gone) return sendJson(res, 404, { error: `职位不存在：${id}`, field: 'id' });
      log({ at: new Date().toISOString(), action: 'formation-role-deleted', roleId: id });
      try { hub.broadcast('formation.changed', { kind: 'role', id }); } catch { /* 同上 */ }
      return sendJson(res, 200, { ok: true, id });
    }

    // ---- V2 阶段 2：编队模板/草稿、合法性校验、单次任务快照 -----------------------
    if (req.method === 'GET' && pathname === '/api/formation/teams') {
      return sendJson(res, 200, { ok: true, teams: teamManager.list(), teamsPath: teamManager.path });
    }
    if (req.method === 'POST' && pathname === '/api/formation/teams') {
      const body = await readBody(req);
      const prev = body.id ? teamManager.get(String(body.id).toLowerCase()) : null;
      const candidate = normalizeTeam(body, prev);
      const strict = body.status === 'template' || body.strict === true;
      const ctx = await formationContext();
      const validation = validateTeam(candidate, { ...ctx, mode: strict ? 'template' : 'draft' });
      if (!validation.ok) {
        return sendJson(res, 422, { ok: false, error: `编队校验未通过：${validation.errors.map((e) => e.message).join('；')}`, code: 'formation-invalid', validation });
      }
      const team = teamManager.upsert(body);
      log({ at: new Date().toISOString(), action: 'formation-team-saved', teamId: team.id, version: team.version, status: team.status });
      try { hub.broadcast('formation.changed', { kind: 'team', id: team.id }); } catch { /* 同上 */ }
      return sendJson(res, 200, { ok: true, team, validation });
    }
    if (req.method === 'DELETE' && pathname === '/api/formation/teams') {
      const id = String(q.get('id') ?? '').trim();
      if (!id) return sendJson(res, 400, { error: '编队 id 必填', field: 'id' });
      const gone = teamManager.remove(id);
      if (!gone) return sendJson(res, 404, { error: `编队不存在：${id}`, field: 'id' });
      log({ at: new Date().toISOString(), action: 'formation-team-deleted', teamId: id });
      try { hub.broadcast('formation.changed', { kind: 'team', id }); } catch { /* 同上 */ }
      return sendJson(res, 200, { ok: true, id });
    }
    if (req.method === 'POST' && pathname === '/api/formation/teams/clone') {
      const body = await readBody(req);
      const copy = teamManager.cloneTeam(String(body.srcId ?? '').trim(), { name: body.name });
      log({ at: new Date().toISOString(), action: 'formation-team-cloned', srcId: String(body.srcId ?? ''), teamId: copy.id });
      try { hub.broadcast('formation.changed', { kind: 'team', id: copy.id }); } catch { /* 同上 */ }
      return sendJson(res, 200, { ok: true, team: copy });
    }
    if (req.method === 'POST' && pathname === '/api/formation/teams/captain') {
      const body = await readBody(req);
      const team = teamManager.setCaptain(String(body.teamId ?? body.id ?? '').trim(), String(body.slotId ?? '').trim());
      log({ at: new Date().toISOString(), action: 'formation-team-captain', teamId: team.id, slotId: String(body.slotId ?? '') });
      try { hub.broadcast('formation.changed', { kind: 'team', id: team.id }); } catch { /* 同上 */ }
      return sendJson(res, 200, { ok: true, team });
    }
    if (req.method === 'POST' && pathname === '/api/formation/teams/validate') {
      const body = await readBody(req);
      const prev = body.team?.id || body.teamId ? teamManager.get(String(body.team?.id ?? body.teamId).toLowerCase()) : null;
      const target = body.team ? normalizeTeam(body.team, prev) : prev ?? teamManager.get(String(body.teamId ?? '').toLowerCase());
      if (!target) return sendJson(res, 404, { error: `编队不存在：${body.teamId ?? body.team?.id ?? '(空)'}`, field: 'teamId' });
      const ctx = await formationContext();
      const mode = body.mode === 'snapshot' || body.mode === 'template' ? 'snapshot' : target.status === 'template' ? 'template' : 'draft';
      const validation = validateTeam(target, { ...ctx, mode });
      return sendJson(res, 200, { ok: validation.ok, validation, mode });
    }
    if (req.method === 'POST' && pathname === '/api/formation/teams/recommend') {
      const body = await readBody(req);
      const baseTeam = body.team && typeof body.team === 'object' ? body.team : (body.teamId ? teamManager.get(String(body.teamId).trim()) : null);
      if (!baseTeam) return sendJson(res, 400, { error: 'team 或 teamId 必填', field: 'team' });
      const ctx = await formationContext();
      const recommendation = recommendTeamMembers({
        team: baseTeam, roles: ctx.roles, agents: ctx.agents,
        maxPerSlot: Number(body.limit) || 3,
      });
      return sendJson(res, 200, { ok: true, recommendation });
    }
    if (req.method === 'GET' && pathname === '/api/formation/snapshots') {
      const sessionId = String(q.get('sessionId') ?? '').trim();
      if (sessionId) {
        const snapshot = readFormationSnapshot(sessionsRoot, sessionId);
        if (!snapshot) return sendJson(res, 404, { error: `该会话没有编队快照：${sessionId}`, field: 'sessionId' });
        return sendJson(res, 200, { ok: true, snapshot, history: readFormationHistory(sessionsRoot, sessionId) });
      }
      return sendJson(res, 200, { ok: true, snapshots: listFormationSnapshots(sessionsRoot, Number(q.get('limit') ?? 60)) });
    }
    if (req.method === 'POST' && pathname === '/api/formation/snapshots') {
      const body = await readBody(req);
      const sessionId = String(body.sessionId ?? '').trim();
      if (!sessionId) return sendJson(res, 400, { error: 'sessionId 必填', field: 'sessionId' });
      let team = null;
      if (body.team && typeof body.team === 'object') {
        team = normalizeTeam(body.team, body.team.id ? teamManager.get(String(body.team.id).toLowerCase()) : null);
      } else if (body.teamId) {
        team = teamManager.get(String(body.teamId).trim());
        if (!team) return sendJson(res, 404, { error: `编队不存在：${body.teamId}`, field: 'teamId' });
      } else {
        return sendJson(res, 400, { error: 'teamId 或 team 必填', field: 'teamId' });
      }
      const ctx = await formationContext();
      const validation = validateTeam(team, { ...ctx, mode: 'snapshot' });
      if (!validation.ok) {
        return sendJson(res, 422, { ok: false, error: `任务编队校验未通过：${validation.errors.map((e) => e.message).join('；')}`, code: 'formation-invalid', validation });
      }
      const created = createFormationSnapshot({
        sessionsRoot, sessionId, team, roles: ctx.roles, agents: ctx.agents, label: body.label, reason: body.reason ?? 'panel',
        metadata: { source: body.team ? 'inline-team' : 'team-id', teamStatus: team.status ?? null, teamOrigin: team.origin ?? 'manual', createdBy: String(body.createdBy ?? 'panel').slice(0, 80) },
      });
      log({ at: new Date().toISOString(), action: 'formation-snapshot-created', sessionId, teamId: team.id, revision: created.revision, schemaVersion: created.snapshot?.schemaVersion ?? null });
      return sendJson(res, 200, { ok: true, ...created, validation });
    }

    // ---- V2 阶段 3a：任务引擎（MCP 求助闭环后端）---------------------------------
    if (req.method === 'GET' && pathname === '/api/formation/engine/roster') {
      const sessionId = String(q.get('sessionId') ?? '').trim();
      const compact = q.get('compact') === '1' || q.get('compact') === 'true';
      const view = await formationAgentList();
      let snapshot = null;
      if (sessionId) { try { snapshot = readFormationSnapshot(sessionsRoot, sessionId); } catch { snapshot = null; } }
      const guiSnap = lock?.snapshot?.() ?? { busy: false };
      const mappedAgents = view.agents.map((a) => {
        const driver = (controller.drivers ?? []).find((d) => d.id === a.id) ?? null;
        const spec = (driverSpecs ?? []).find((d) => d.id === a.id) ?? null;
        const card = controller.agentDirectory?.get?.(a.id) ?? null;
        const resourceKey = (driver || spec || card) ? resolveResourceKey(driver, { spec, card }) : null;
        const rawLockState = resourceKey ? batchResourceLocks.get(resourceKey).state : 'idle';
        const isGui = GUI_KINDS.has(a.kind) || (resourceKey && /^(?:window|desktop):/i.test(resourceKey));
        const lockState = rawLockState === 'idle' && guiSnap.busy && isGui ? 'locked' : rawLockState;
        const rawCost = a.cost ?? driver?.cost ?? spec?.cost;
        const cost = rawCost !== null && rawCost !== undefined && rawCost !== '' && Number.isFinite(Number(rawCost)) && Number(rawCost) >= 0
          ? Number(rawCost)
          : 1;
        const pool = a.pool ?? spec?.pool ?? driver?.pool ?? (card?.execution?.pool ?? (resourceKey ? 'gui' : 'cli'));
        const isMock = Boolean(a.isMock || a.kind === 'mock');
        const safeHealth = a.healthDetail
          ? sanitizePublicRoomMessage(a.healthDetail, { driverIds: [], maxLen: 160 })
          : null;
        if (compact) {
          return {
            id: a.id,
            kind: a.kind,
            status: a.status,
            cost,
            pool,
            resourceKey,
            lockState,
            isMock,
            ...(isMock ? { testingOnly: true, note: '仅测试用模拟成员' } : {}),
            ...(safeHealth && a.status !== 'connected' ? { detail: safeHealth } : {}),
          };
        }
        return {
          id: a.id,
          name: a.name,
          kind: a.kind,
          type: a.type ?? null,
          status: a.status,
          statusLabel: a.statusLabel,
          cost,
          pool,
          resourceKey,
          lockState,
          isMock,
          testingOnly: isMock,
          ...(isMock ? { note: '仅测试用模拟成员，请勿用于真实任务' } : {}),
          capabilities: a.capabilities,
          allowedRoles: a.allowedRoles,
          healthDetail: safeHealth,
        };
      });
      // 真实成员排在 mock 成员之前，避免自主选人时优先选中 mock
      mappedAgents.sort((a, b) => Number(Boolean(a.isMock)) - Number(Boolean(b.isMock)));
      const snapOut = snapshot
        ? { revision: snapshot.revision, captainSlotId: snapshot.captainSlotId, formationName: snapshot.formationName, slots: snapshot.slots.map((s) => ({ slotId: s.slotId, roleId: s.roleId, roleName: s.roleName, memberId: s.memberId, memberName: s.member?.name ?? null, isCaptain: Boolean(s.isCaptain) })) }
        : null;
      if (compact) {
        return sendJson(res, 200, {
          ok: true,
          ...(snapOut ? { snapshot: snapOut } : {}),
          agents: mappedAgents,
        });
      }
      return sendJson(res, 200, {
        ok: true,
        snapshot: snapOut,
        agents: mappedAgents,
        roles: roleManager.list().map((r) => ({ id: r.id, name: r.name, preset: Boolean(r.preset), requiredCapabilities: r.requiredCapabilities })),
        modes: listCollabModes(),
        stats: taskEngine.stats(),
      });
    }
    if (req.method === 'GET' && pathname === '/api/formation/engine/stats') {
      return sendJson(res, 200, { ok: true, ...taskEngine.stats() });
    }
    if (req.method === 'POST' && pathname === '/api/formation/engine/approve') {
      const body = await readBody(req);
      const id = String(body.id ?? body.taskId ?? '').trim();
      if (!id) return sendJson(res, 400, { error: '任务 id 必填', field: 'id' });
      const actor = 'local-operator';
      const r = taskEngine.approve(id, { decision: body.decision, by: actor, note: body.note ?? null, expectedVersion: body.expectedVersion });
      log({ at: new Date().toISOString(), action: 'engine-approve', taskId: id, approved: r.approved, by: actor, ...(body.by !== undefined ? { claimedBy: String(body.by).slice(0, 120) } : {}) });
      return sendJson(res, 200, { ok: true, ...r });
    }
    if (req.method === 'POST' && pathname === '/api/formation/engine/ask') {
      const body = await readBody(req);
      const targetMemberId = String(body.targetMemberId ?? '').trim();
      const permissionSnapshot = targetMemberId
        ? await buildTaskPermissionSnapshot(targetMemberId, { targetRoleId: body.targetRoleId, sessionId: body.sessionId })
        : null;
      const r = taskEngine.ask({
        idempotencyKey: body.idempotencyKey, requesterId: body.requesterId, sessionId: body.sessionId,
        targetMemberId: body.targetMemberId, targetRoleId: body.targetRoleId,
        title: body.title, prompt: body.prompt, context: body.context,
        timeoutMs: body.timeoutMs, maxAttempts: body.maxAttempts,
        parentTaskId: body.parentTaskId, requiresApproval: body.requiresApproval, approvalTimeoutMs: body.approvalTimeoutMs,
        permissionSnapshot,
      });
      log({ at: new Date().toISOString(), action: 'engine-ask', taskId: r.task.taskId, deduplicated: r.deduplicated, target: r.task.targetMemberId });
      if (body.waitMs !== undefined) {
        const waitMs = Math.max(0, Math.min(Number(body.waitMs) || 0, 600000));
        await taskEngine.waitFor(r.task.taskId, { timeoutMs: waitMs });
        return sendJson(res, 200, { ok: true, deduplicated: r.deduplicated, task: taskEngine.get(r.task.taskId), result: { ok: true, ...taskEngine.getResult(r.task.taskId, { limit: body.limit ?? 4000 }) } });
      }
      return sendJson(res, 200, { ok: true, deduplicated: r.deduplicated, task: r.task });
    }
    if (req.method === 'POST' && pathname === '/api/formation/engine/ask-batch') {
      const body = await readBody(req);
      const rawDepth = body.depth === undefined || body.depth === null ? 0 : Number(body.depth);
      if (!Number.isFinite(rawDepth) || rawDepth < 0) {
        return sendJson(res, 400, { ok: false, code: 'BAD_DEPTH', error: 'depth 必须是非负整数', field: 'depth' });
      }
      let derivedParentDepth = 0;
      const parentTaskId = body.parentTaskId ? String(body.parentTaskId).trim() : null;
      if (parentTaskId) {
        const subRef = batchSubtaskIndex.get(parentTaskId);
        if (subRef) derivedParentDepth = Math.max(derivedParentDepth, Number(subRef.depth) || 1);
        else if (askBatches.has(parentTaskId)) derivedParentDepth = Math.max(derivedParentDepth, 1);
        else {
          const prevTask = batchTaskEngine.get(parentTaskId) ?? taskEngine.get(parentTaskId);
          if (prevTask) derivedParentDepth = Math.max(derivedParentDepth, (Number(prevTask.helpDepth) || 0) + 1);
        }
      }
      const effectiveDepth = Math.max(Math.floor(rawDepth), derivedParentDepth);
      if (effectiveDepth >= 1) {
        return sendJson(res, 409, {
          ok: false,
          code: 'HELP_DEPTH_EXCEEDED',
          depth: effectiveDepth,
          error: `求助深度超限（depth=${effectiveDepth}）：仅允许 depth=0 发起并发求助（子任务携带 depth=1），禁止在 depth>=1 时再次调用 ask_agents`,
        });
      }
      const idemKey = body.idempotencyKey ? String(body.idempotencyKey).trim() : null;
      if (idemKey && batchIdemIndex.has(idemKey)) {
        const existingBatch = askBatches.get(batchIdemIndex.get(idemKey));
        if (existingBatch) {
          return sendJson(res, 200, { ...buildBatchStatusPayload(existingBatch), deduplicated: true });
        }
      }
      if (!Array.isArray(body.tasks) || body.tasks.length === 0) {
        return sendJson(res, 400, { ok: false, code: 'MISSING_TASKS', error: 'tasks 必须是非空数组', field: 'tasks' });
      }
      const sessionId = body.sessionId ? String(body.sessionId).trim().slice(0, 80) : null;
      const requesterId = body.requesterId ? String(body.requesterId).trim().slice(0, 120) : 'caller';
      const normalized = [];
      for (let i = 0; i < body.tasks.length; i += 1) {
        const item = body.tasks[i];
        if (!item || typeof item !== 'object' || Array.isArray(item)) {
          return sendJson(res, 400, { ok: false, code: 'BAD_TASK_ITEM', error: `tasks[${i}] 必须是对象`, field: 'tasks' });
        }
        const agentId = String(item.agentId ?? item.targetMemberId ?? '').trim();
        const prompt = String(item.prompt ?? item.brief ?? '').trim();
        if (!agentId) return sendJson(res, 400, { ok: false, code: 'MISSING_AGENT_ID', error: `tasks[${i}] 缺少 agentId`, field: 'tasks' });
        if (!prompt) return sendJson(res, 400, { ok: false, code: 'MISSING_PROMPT', error: `tasks[${i}] 缺少 prompt`, field: 'tasks' });
        const driver = (controller.drivers ?? []).find((d) => d.id === agentId);
        const spec = (driverSpecs ?? []).find((d) => d.id === agentId);
        const card = controller.agentDirectory?.get?.(agentId) ?? null;
        const resourceKey = (driver || spec || card) ? resolveResourceKey(driver, { spec, card }) : null;
        const driverTimeoutMs = Number(driver?.timeoutMs ?? spec?.timeoutMs);
        const itemTimeoutNum = Number(item.timeoutMs);
        const resolvedTimeoutMs = Number.isFinite(itemTimeoutNum) && itemTimeoutNum > 0
          ? Math.min(Math.max(100, Math.floor(itemTimeoutNum)), 600_000)
          : (Number.isFinite(driverTimeoutMs) && driverTimeoutMs > 0
            ? Math.min(Math.max(100, Math.floor(driverTimeoutMs)), 600_000)
            : undefined);
        normalized.push({
          agentId,
          prompt,
          resourceKey,
          title: item.title ? String(item.title).trim().slice(0, 200) : prompt.slice(0, 60),
          context: item.context != null ? String(item.context) : undefined,
          timeoutMs: resolvedTimeoutMs,
          rawOutputPath: item.outputPath != null ? String(item.outputPath).trim() : null,
        });
      }

      const batchId = `batch-${Date.now().toString(36)}-${randomUUID().slice(0, 6)}`;
      const createdAt = new Date().toISOString();
      const planned = [];
      for (let i = 0; i < normalized.length; i += 1) {
        const item = normalized[i];
        let outputPath;
        try {
          outputPath = resolveAutoOutputPath({
            sessionsRoot,
            sessionId: sessionId || batchId,
            taskId: `${batchId}-s${i + 1}-${item.agentId}`,
            outputPath: item.rawOutputPath,
          });
        } catch (err) {
          return sendJson(res, 400, { ok: false, code: 'BAD_OUTPUT_PATH', error: err.message, field: 'outputPath' });
        }
        planned.push({ ...item, outputPath });
      }

      const subtasks = [];
      for (let i = 0; i < planned.length; i += 1) {
        const item = planned[i];
        const effectiveRequestedMs = item.timeoutMs ?? (opts.engineTimeoutMs ?? 300000);
        const lockWaitBudget = item.resourceKey ? Math.min(effectiveRequestedMs, 120000) : 0;
        const r = batchTaskEngine.ask({
          idempotencyKey: `${batchId}:${i}:${item.agentId}`,
          requesterId,
          sessionId: sessionId || batchId,
          targetMemberId: item.agentId,
          title: item.title,
          prompt: item.prompt,
          context: item.context,
          // 外层引擎超时预留锁等待 + 10s 余量，彻底消除与 invokeAgent 超时/abort 3s 保护的竞态
          timeoutMs: effectiveRequestedMs + lockWaitBudget + 10000,
          maxAttempts: 1,
        });
        batchSubtaskMeta.set(r.task.taskId, {
          outputPath: item.outputPath,
          requestedTimeoutMs: effectiveRequestedMs,
          lockWaitMs: lockWaitBudget || Math.min(effectiveRequestedMs, 60000),
        });
        batchSubtaskIndex.set(r.task.taskId, { batchId, depth: 1, agentId: item.agentId });
        subtasks.push({
          subtaskId: r.task.taskId,
          agentId: item.agentId,
          depth: 1,
          resourceKey: item.resourceKey ?? null,
          outputPath: toSafePublicPath(item.outputPath, sessionsRoot),
          status: mapBatchSubtaskStatus(r.task.status),
        });
      }

      const batch = {
        taskId: batchId,
        idempotencyKey: idemKey ?? null,
        depth: 0,
        childDepth: 1,
        requesterId,
        sessionId: sessionId || batchId,
        createdAt,
        subtasks,
      };
      askBatches.set(batchId, batch);
      if (idemKey) batchIdemIndex.set(idemKey, batchId);
      persistBatches();
      log({ at: createdAt, action: 'engine-ask-batch', taskId: batchId, count: subtasks.length, requesterId });
      if (Number(body.waitMs) > 0) {
        await waitForBatchDone(batch, body.waitMs);
        return sendJson(res, 200, { ...buildBatchStatusPayload(batch, { limit: body.limit ?? 4000 }), deduplicated: false });
      }
      return sendJson(res, 200, {
        ok: true,
        deduplicated: false,
        taskId: batchId,
        status: subtasks.some((s) => s.status === 'running') ? 'running' : 'pending',
        done: false,
        depth: 0,
        childDepth: 1,
        requesterId,
        sessionId: batch.sessionId,
        createdAt,
        subtasks,
      });
    }
    if (req.method === 'GET' && pathname === '/api/formation/engine/batch-status') {
      const id = String(q.get('id') ?? q.get('taskId') ?? '').trim();
      if (!id) return sendJson(res, 400, { ok: false, code: 'MISSING_TASK_ID', error: 'taskId 必填', field: 'id' });
      const batch = askBatches.get(id);
      if (!batch) return sendJson(res, 404, { ok: false, code: 'BATCH_NOT_FOUND', error: `并发批次不存在：${id}`, field: 'id' });
      const waitMs = Number(q.get('waitMs')) || 0;
      if (waitMs > 0) await waitForBatchDone(batch, waitMs);
      return sendJson(res, 200, buildBatchStatusPayload(batch, {
        offset: q.get('offset') ?? 0,
        limit: q.get('limit') ?? 4000,
        localPath: q.get('localPath') === '1',
      }));
    }
    if (req.method === 'GET' && pathname === '/api/formation/engine/batches') {
      const limit = Math.max(1, Math.min(100, Number(q.get('limit')) || 30));
      const items = [...askBatches.values()]
        .sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')))
        .slice(0, limit)
        .map((b) => buildBatchStatusPayload(b, { limit: 600, publicView: true }));
      return sendJson(res, 200, {
        ok: true,
        batches: items,
        locks: sanitizeLockSnapshotPublic(batchResourceLocks.snapshot()),
      });
    }
    if (req.method === 'GET' && pathname === '/api/formation/engine/locks') {
      const safeAudit = batchResourceLocks.audit.slice(-50).map((entry) => ({
        ...entry,
        ...(entry?.reason ? { reason: sanitizePublicRoomMessage(entry.reason, { driverIds: [], maxLen: 200 }) } : {}),
        ...(entry?.detail ? { detail: sanitizePublicRoomMessage(entry.detail, { driverIds: [], maxLen: 200 }) } : {}),
      }));
      const mergedLocks = sanitizeLockSnapshotPublic(batchResourceLocks.snapshot());
      const guiSnap = lock?.snapshot?.() ?? { busy: false };
      if (guiSnap.busy) {
        const alreadyLocked = Object.values(mergedLocks).some((v) => v?.state === 'locked' && v?.driverId === guiSnap.driverId);
        if (!alreadyLocked) {
          const gKey = guiSnap.driverId ? `window:${guiSnap.driverId}` : 'desktop:gui';
          mergedLocks[gKey] = {
            resourceKey: gKey,
            state: 'locked',
            ownerId: guiSnap.sessionId ?? 'gui-lock',
            driverId: guiSnap.driverId ?? null,
            since: guiSnap.busySince ?? null,
            reason: 'gui-lock',
            pid: guiSnap.pid ?? null,
          };
        }
      }
      return sendJson(res, 200, {
        ok: true,
        locks: mergedLocks,
        audit: safeAudit,
      });
    }
    if (req.method === 'POST' && pathname === '/api/formation/engine/locks/reset') {
      const body = await readBody(req);
      const resourceKey = String(body.resourceKey ?? '').trim();
      if (!resourceKey) return sendJson(res, 400, { ok: false, code: 'MISSING_RESOURCE_KEY', error: 'resourceKey 必填', field: 'resourceKey' });
      const mode = String(body.mode ?? 'manual').trim().toLowerCase();
      if (mode === 'manual') {
        const reason = body.reason ? String(body.reason).trim().slice(0, 200) : 'manual-reset';
        const r = batchResourceLocks.forceReset(resourceKey, { by: 'local-operator', reason });
        log({ at: new Date().toISOString(), action: 'engine-lock-reset', resourceKey, mode: 'manual', reason });
        return sendJson(res, 200, { ok: true, mode: 'manual', ...r });
      }
      if (mode === 'probe') {
        const cur = batchResourceLocks.get(resourceKey);
        const targetId = String(body.agentId ?? cur.driverId ?? '').trim();
        const driver = targetId ? (controller.drivers ?? []).find((d) => d.id === targetId) : null;
        if (!driver) {
          return sendJson(res, 404, { ok: false, code: 'DRIVER_NOT_FOUND', error: `找不到用于探活恢复的成员：${targetId || '(未指定)'}`, field: 'agentId' });
        }
        const r = await batchResourceLocks.recoverByHealthProbe(
          resourceKey,
          async () => {
            const h = await driver.health();
            const idle = h?.ok === true && h?.meta?.working !== true;
            return { idle, detail: h?.detail ?? (idle ? 'health ok' : 'not idle') };
          },
          { by: `health-probe:${driver.id}` },
        );
        log({ at: new Date().toISOString(), action: 'engine-lock-reset', resourceKey, mode: 'probe', agentId: driver.id, recovered: r.recovered });
        return sendJson(res, r.ok ? 200 : 409, { ok: r.ok, mode: 'probe', ...r });
      }
      return sendJson(res, 400, { ok: false, code: 'BAD_RESET_MODE', error: 'mode 只能是 manual 或 probe', field: 'mode' });
    }
    if (req.method === 'GET' && pathname === '/api/formation/engine/tasks') {
      return sendJson(res, 200, { ok: true, tasks: taskEngine.list({ status: q.get('status') || undefined, sessionId: q.get('sessionId') || undefined, memberId: q.get('memberId') || undefined, limit: q.get('limit') || undefined }) });
    }
    if (req.method === 'GET' && pathname === '/api/formation/engine/task') {
      const id = String(q.get('id') ?? '').trim();
      if (!id) return sendJson(res, 400, { error: '任务 id 必填', field: 'id' });
      const task = taskEngine.get(id);
      if (!task) return sendJson(res, 404, { error: `任务不存在：${id}`, field: 'id' });
      return sendJson(res, 200, { ok: true, task });
    }
    if (req.method === 'GET' && pathname === '/api/formation/engine/result') {
      const id = String(q.get('id') ?? '').trim();
      if (!id) return sendJson(res, 400, { error: '任务 id 必填', field: 'id' });
      return sendJson(res, 200, { ok: true, ...taskEngine.getResult(id, { offset: q.get('offset') ?? 0, limit: q.get('limit') ?? 4000 }) });
    }
    if (req.method === 'POST' && pathname === '/api/formation/engine/quality-evidence') {
      const body = await readBody(req);
      const id = String(body.taskId ?? body.id ?? '').trim();
      if (!id) return sendJson(res, 400, { error: '任务 id 必填', field: 'taskId' });
      const patch = {};
      for (const k of ['formatValid', 'contentMatchesGoal', 'reviewTrusted']) if (typeof body[k] === 'boolean') patch[k] = body[k];
      if (!Object.keys(patch).length) return sendJson(res, 400, { error: '至少提供一个布尔证据项（formatValid/contentMatchesGoal/reviewTrusted）', code: 'NO_QUALITY_EVIDENCE', field: 'patch' });
      const r = taskEngine.recordQualityEvidence(id, patch, { by: 'local-operator', source: 'panel:manual' });
      log({ at: new Date().toISOString(), action: 'engine-quality-evidence', taskId: id, updated: r.updated });
      return sendJson(res, 200, { ok: true, updated: r.updated, quality: taskEngine.getResult(id, { limit: 200 }).quality });
    }
    if (req.method === 'POST' && pathname === '/api/formation/engine/cancel') {
      const body = await readBody(req);
      const id = String(body.id ?? body.taskId ?? '').trim();
      if (!id) return sendJson(res, 400, { error: '任务 id 必填', field: 'id' });
      const actor = 'local-operator';
      const r = taskEngine.cancel(id, { by: actor, expectedVersion: body.expectedVersion });
      return sendJson(res, 200, { ok: true, ...r });
    }
    if (req.method === 'POST' && pathname === '/api/formation/engine/retry') {
      const body = await readBody(req);
      const id = String(body.id ?? body.taskId ?? '').trim();
      if (!id) return sendJson(res, 400, { error: '任务 id 必填', field: 'id' });
      const r = taskEngine.retry(id, { by: 'local-operator', expectedVersion: body.expectedVersion, allowSideEffects: body.allowSideEffects === true });
      return sendJson(res, 200, { ok: true, ...r });
    }

    // ---- V2 阶段 4b/5：协作工作流（模式 A–D）+ 独立审查/返工 + 机器验收 ---------------
    if (req.method === 'GET' && pathname === '/api/formation/workflows') {
      await workflowManager.tick().catch(() => {});
      return sendJson(res, 200, { ok: true, workflows: workflowManager.list({ sessionId: q.get('sessionId') || undefined, status: q.get('status') || undefined, mode: q.get('mode') || undefined, limit: q.get('limit') || undefined }) });
    }
    if (req.method === 'POST' && pathname === '/api/formation/workflows') {
      const body = await readBody(req);
      await formationAgentList().catch(() => {}); // 刷新名册缓存，供节点固化权限快照
      const wf = workflowManager.create({ mode: body.mode, sessionId: body.sessionId, objective: body.objective, config: body.config, requesterId: body.requesterId });
      log({ at: new Date().toISOString(), action: 'workflow-created', workflowId: wf.workflowId, mode: wf.mode });
      return sendJson(res, 200, { ok: true, workflow: wf });
    }
    if (req.method === 'GET' && pathname === '/api/formation/workflows/get') {
      const id = String(q.get('id') ?? '').trim();
      if (!id) return sendJson(res, 400, { error: '工作流 id 必填', field: 'id' });
      await workflowManager.tick(id).catch(() => {});
      const wf = workflowManager.get(id);
      if (!wf) return sendJson(res, 404, { error: `工作流不存在：${id}`, field: 'id' });
      return sendJson(res, 200, { ok: true, workflow: wf });
    }
    if (req.method === 'POST' && pathname === '/api/formation/workflows/confirm') {
      const body = await readBody(req);
      await formationAgentList().catch(() => {}); // 刷新名册缓存，供执行节点固化权限快照
      const wf = workflowManager.confirm(String(body.id ?? body.workflowId ?? '').trim(), { approved: typeof body.approved === 'boolean' ? body.approved : undefined, by: 'local-operator', note: body.note ?? null, executionSteps: body.executionSteps, expectedVersion: body.expectedVersion });
      log({ at: new Date().toISOString(), action: 'workflow-confirmed', workflowId: wf.workflowId, approved: Boolean(body.approved) });
      return sendJson(res, 200, { ok: true, workflow: wf });
    }
    if (req.method === 'POST' && pathname === '/api/formation/workflows/decide') {
      const body = await readBody(req);
      const r = workflowManager.decide(String(body.id ?? body.workflowId ?? '').trim(), { action: body.action, by: 'local-operator', expectedVersion: body.expectedVersion });
      log({ at: new Date().toISOString(), action: 'workflow-decided', workflowId: r.workflow.workflowId, decision: body.action });
      return sendJson(res, 200, { ok: true, ...r });
    }
    if (req.method === 'POST' && pathname === '/api/formation/machine-check') {
      const body = await readBody(req);
      let checkWorkspace = workspaceRoot;
      let checkCwd = body.cwd || workspaceRoot;
      let acceptance = null;
      if (body.isolate === true) {
        const sourceRoot = String(body.sourceRoot || workspaceRoot);
        const snap = createAcceptanceSnapshot({ sourceRoot, acceptanceRoot: join(sessionsRoot, '.formation', 'acceptance'), runId: body.runId });
        checkWorkspace = snap.workspaceRoot;
        checkCwd = body.cwd ? resolve(snap.workspaceRoot, String(body.cwd)) : snap.workspaceRoot;
        acceptance = { runId: snap.runId, snapshotRoot: snap.snapshotRoot, workspaceRoot: snap.workspaceRoot, manifestPath: snap.manifestPath, sourceRoot: snap.manifest.sourceRoot, fileCount: snap.manifest.fileCount, totalBytes: snap.manifest.totalBytes, note: snap.manifest.note };
        log({ at: new Date().toISOString(), action: 'machine-check-isolated', runId: snap.runId, sourceRoot: snap.manifest.sourceRoot, fileCount: snap.manifest.fileCount, totalBytes: snap.manifest.totalBytes });
      }
      const checkRes = await runMachineChecks(body.checks ?? [], { cwd: checkCwd, workspaceRoot: checkWorkspace, timeoutMs: body.timeoutMs, lockedFiles: body.lockedFiles });
      log({ at: new Date().toISOString(), action: 'machine-check', count: Array.isArray(body.checks) ? body.checks.length : 0, ok: checkRes.ok, commands: (body.checks ?? []).map((c) => (typeof c === 'string' ? c : c?.command)).slice(0, 10), ...(acceptance ? { isolatedRunId: acceptance.runId } : {}) });
      return sendJson(res, 200, { ok: true, check: checkRes, ...(acceptance ? { acceptance } : {}) });
    }
    // ---- V2 阶段 6：表现统计 / 智能选成员 / 编队对比 / 整体验收报告 --------------
    if (req.method === 'GET' && pathname === '/api/formation/performance') {
      const perf = computePerformance(taskEngine.list({ limit: 200 }));
      return sendJson(res, 200, { ok: true, performance: perf });
    }
    if (req.method === 'POST' && pathname === '/api/formation/select-members') {
      const body = await readBody(req);
      const allowed = Array.isArray(body.candidates) ? body.candidates.map(String) : null;
      const { agents: allAgents } = await formationAgentList();
      const candidates = (allAgents ?? []).filter((a) => (allowed ? allowed.includes(a.memberId ?? a.id) : true));
      const pickRes = suggestMembers({ capabilities: body.capabilities, keywords: body.keywords, roleId: body.roleId, limit: body.limit }, candidates, computePerformance(taskEngine.list({ limit: 200 })));
      return sendJson(res, 200, { ok: true, ...pickRes });
    }
    if (req.method === 'POST' && pathname === '/api/formation/teams/compare') {
      const body = await readBody(req);
      const a = body.teamA ?? (body.teamAId ? teamManager.get(String(body.teamAId).toLowerCase()) : null);
      const b = body.teamB ?? (body.teamBId ? teamManager.get(String(body.teamBId).toLowerCase()) : null);
      if (!a || !b) return sendJson(res, 400, { ok: false, error: '需要 teamA/teamB 或 teamAId/teamBId', code: 'BAD_COMPARE_INPUT' });
      const result = compareTeams(a, b, computePerformance(taskEngine.list({ limit: 200 })));
      return sendJson(res, 200, { ok: true, ...result });
    }
    if (req.method === 'GET' && pathname === '/api/formation/acceptance-report') {
      await workflowManager.tick().catch(() => {});
      const report = buildAcceptanceReport({ workflows: workflowManager.list({ limit: 200 }), tasks: taskEngine.list({ limit: 200 }), teams: teamManager.list() });
      const reportPath = join(sessionsRoot, '.formation', 'acceptance-report.md');
      let reportSaved = false; let saveError = null;
      try { const { mkdirSync: _mk, writeFileSync: _wf } = await import('node:fs'); _mk(join(sessionsRoot, '.formation'), { recursive: true }); _wf(reportPath, report, 'utf8'); reportSaved = true; } catch (e) {
        saveError = e?.message ?? String(e);
        log({ at: new Date().toISOString(), action: 'acceptance-report-save-failed', error: saveError });
      }
      return sendJson(res, 200, { ok: true, report, reportPath: reportSaved ? reportPath : null, reportSaved, ...(saveError ? { saveError } : {}) });
    }

    // ---- V2.3 动态协作（Agent 自主求助与动态编队）功能开关默认关闭，关闭时只返回真实关闭状态、不写任何动态数据 ----
    if (req.method === 'GET' && pathname === '/api/formation/dynamic/overview') {
      const cfg = readV23Config();
      if (!cfg.enabled) {
        return sendJson(res, 200, { ok: true, enabled: false, configPath: v23ConfigPath, reason: 'V2.3 动态协作功能开关未开启（config/v23.json enabled=false）', snapshot: null });
      }
      const col = getDynamicCollab();
      await col.tick().catch(() => {});
      return sendStableJson(req, res, {
        ok: true, enabled: true, configPath: v23ConfigPath,
        ...col.snapshot({
          limit: Math.max(1, Math.min(200, Number(q.get('limit')) || 50)),
          parentTaskId: q.get('parentTaskId') || null,
          requestId: q.get('requestId') || null,
          subtaskId: q.get('subtaskId') || null,
        }),
      }, {
        responder: dynamicOverviewResponder,
        cacheKey: `v23-overview:${q.get('limit') || 50}:${q.get('parentTaskId') || ''}:${q.get('requestId') || ''}:${q.get('subtaskId') || ''}`,
        cacheControl: 'no-cache',
      });
    }
    if (req.method === 'GET' && pathname === '/api/formation/dynamic/settings') {
      const cfg = readV23Config();
      return sendJson(res, 200, { ok: true, enabled: cfg.enabled, configPath: cfg.configPath, invitationPolicy: cfg.invitationPolicy, policy: cfg.policy, invitationTtlMs: cfg.invitationTtlMs, subtaskTimeoutMs: cfg.subtaskTimeoutMs, maxAutoRequestsPerTask: cfg.maxAutoRequestsPerTask });
    }
    if (req.method === 'POST' && pathname === '/api/formation/dynamic/settings') {
      const body = await readBody(req);
      const raw = readV23Raw();
      const patch = sanitizeV23Settings(body);
      const next = {
        ...raw,
        enabled: raw.enabled === true, // 开关只由配置文件控制，不在设置接口里被顺手打开
        invitationPolicy: { ...(raw.invitationPolicy ?? {}), ...(patch.invitationPolicy ?? {}) },
        policy: { ...(raw.policy ?? {}), ...(patch.policy ?? {}) },
        ...(patch.invitationTtlMs !== undefined ? { invitationTtlMs: patch.invitationTtlMs } : {}),
        ...(patch.subtaskTimeoutMs !== undefined ? { subtaskTimeoutMs: patch.subtaskTimeoutMs } : {}),
        ...(patch.maxAutoRequestsPerTask !== undefined ? { maxAutoRequestsPerTask: patch.maxAutoRequestsPerTask } : {}),
      };
      try {
        mkdirSync(dirname(v23ConfigPath), { recursive: true });
        writeFileSync(v23ConfigPath, JSON.stringify(next, null, 2), 'utf8');
      } catch (e) {
        const err = new Error(`保存 V2.3 设置失败：${e?.message ?? e}`);
        err.status = 500; err.code = 'SETTINGS_WRITE_FAILED';
        throw err;
      }
      log({ at: new Date().toISOString(), action: 'v23-settings-saved', configPath: v23ConfigPath });
      const cfg = readV23Config();
      return sendJson(res, 200, { ok: true, enabled: cfg.enabled, configPath: cfg.configPath, invitationPolicy: cfg.invitationPolicy, policy: cfg.policy, invitationTtlMs: cfg.invitationTtlMs, subtaskTimeoutMs: cfg.subtaskTimeoutMs, maxAutoRequestsPerTask: cfg.maxAutoRequestsPerTask });
    }
    if (req.method === 'POST' && pathname === '/api/formation/dynamic/request-help') {
      const body = await readBody(req);
      const col = getDynamicCollab();
      const result = await col.requestHelp(body, { by: body.by ?? body.requesterId });
      try { hub.broadcast('formation.dynamic', { type: 'request', requestId: result?.request?.requestId ?? null }); } catch { /* ignore */ }
      return sendJson(res, 200, result);
    }
    if (req.method === 'POST' && pathname === '/api/formation/dynamic/respond-invitation') {
      const body = await readBody(req);
      const col = getDynamicCollab();
      const invitationId = String(body.invitationId ?? '').trim();
      if (!invitationId) return sendJson(res, 400, { ok: false, error: 'invitationId 必填', code: 'MISSING_INVITATION_ID' });
      const result = await col.respondInvitation(invitationId, body.response, { by: body.by, reason: body.reason, now: body.now });
      try { hub.broadcast('formation.dynamic', { type: 'invitation-responded', invitationId }); } catch { /* ignore */ }
      return sendJson(res, 200, result);
    }
    if (req.method === 'POST' && pathname === '/api/formation/dynamic/dispatch-subtask') {
      const body = await readBody(req);
      const col = getDynamicCollab();
      const result = col.dispatchSubtask(body);
      try { hub.broadcast('formation.dynamic', { type: 'subtask', subtaskId: result?.subtask?.subtaskId ?? null }); } catch { /* ignore */ }
      return sendJson(res, 200, { ok: true, ...result });
    }
    if (req.method === 'POST' && pathname === '/api/formation/dynamic/sync-subtask') {
      const body = await readBody(req);
      const col = getDynamicCollab();
      if (!body.subtaskId) return sendJson(res, 400, { ok: false, error: 'subtaskId 必填', code: 'MISSING_SUBTASK_ID' });
      const subtask = col.syncSubtask(String(body.subtaskId));
      try { hub.broadcast('formation.dynamic', { type: 'subtask-synced', subtaskId: subtask.subtaskId, parentTaskId: subtask.parentTaskId, status: subtask.status, attemptId: subtask.engineAttemptId ?? null }); } catch { /* ignore */ }
      return sendJson(res, 200, { ok: true, subtask });
    }
    if (req.method === 'POST' && pathname === '/api/formation/dynamic/verify-subtask') {
      const body = await readBody(req);
      const col = getDynamicCollab();
      if (!body.subtaskId) return sendJson(res, 400, { ok: false, error: 'subtaskId 必填', code: 'MISSING_SUBTASK_ID' });
      const result = col.verifySubtask(String(body.subtaskId), { accepted: body.accepted === true, by: body.by ? String(body.by) : 'local-operator', reason: body.reason ?? null, evidence: body.evidence ?? null });
      try { hub.broadcast('formation.dynamic', { type: 'subtask-verified', subtaskId: result.subtaskId, parentTaskId: result.parentTaskId, status: result.status, accepted: result.verification?.accepted === true }); } catch { /* ignore */ }
      return sendJson(res, 200, { ok: true, subtask: result });
    }
    if (req.method === 'POST' && pathname === '/api/formation/dynamic/rework-subtask') {
      const body = await readBody(req);
      const col = getDynamicCollab();
      if (!body.subtaskId) return sendJson(res, 400, { ok: false, error: 'subtaskId 必填', code: 'MISSING_SUBTASK_ID' });
      const result = col.reworkSubtask(String(body.subtaskId), { by: body.by ? String(body.by) : 'local-operator', reason: body.reason ?? null, objective: body.objective ?? null, expectedOutput: body.expectedOutput ?? null, idempotencyKey: body.idempotencyKey ?? null });
      return sendJson(res, 200, { ok: true, ...result });
    }
    if (req.method === 'POST' && pathname === '/api/formation/dynamic/pause') {
      const body = await readBody(req);
      const col = getDynamicCollab();
      if (!body.requestId) return sendJson(res, 400, { ok: false, error: 'requestId 必填', code: 'MISSING_REQUEST_ID' });
      return sendJson(res, 200, { ok: true, ...col.pause(String(body.requestId), { by: body.by ? String(body.by) : 'local-operator', note: body.note ?? null }) });
    }
    if (req.method === 'POST' && pathname === '/api/formation/dynamic/resume') {
      const body = await readBody(req);
      const col = getDynamicCollab();
      if (!body.requestId) return sendJson(res, 400, { ok: false, error: 'requestId 必填', code: 'MISSING_REQUEST_ID' });
      return sendJson(res, 200, { ok: true, ...(await col.resume(String(body.requestId), { by: body.by ? String(body.by) : 'local-operator' })) });
    }
    if (req.method === 'POST' && pathname === '/api/formation/dynamic/complete') {
      const body = await readBody(req);
      const col = getDynamicCollab();
      if (!body.requestId) return sendJson(res, 400, { ok: false, error: 'requestId 必填', code: 'MISSING_REQUEST_ID' });
      return sendJson(res, 200, { ok: true, ...(await col.complete(String(body.requestId), { by: body.by ? String(body.by) : 'local-operator', reason: body.reason ?? null })) });
    }
    if (req.method === 'POST' && pathname === '/api/formation/dynamic/cancel') {
      const body = await readBody(req);
      const col = getDynamicCollab();
      if (!body.requestId) return sendJson(res, 400, { ok: false, error: 'requestId 必填', code: 'MISSING_REQUEST_ID' });
      return sendJson(res, 200, { ok: true, ...(await col.cancel(String(body.requestId), { by: body.by ? String(body.by) : 'local-operator', reason: body.reason ?? null, inFlight: body.inFlight === 'wait' ? 'wait' : 'cancel' })) });
    }
    if (req.method === 'POST' && pathname === '/api/formation/dynamic/fail') {
      const body = await readBody(req);
      const col = getDynamicCollab();
      if (!body.requestId) return sendJson(res, 400, { ok: false, error: 'requestId 必填', code: 'MISSING_REQUEST_ID' });
      return sendJson(res, 200, { ok: true, ...(await col.fail(String(body.requestId), { by: body.by ? String(body.by) : 'local-operator', reason: body.reason ?? null })) });
    }
    if (req.method === 'GET' && pathname === '/api/formation/dynamic/audit') {
      getDynamicCollab(); // 关闭时返回 403 FEATURE_DISABLED
      const auditFile = join(dynamicDir, 'audit.jsonl');
      const limit = Math.max(1, Math.min(300, Number(q.get('limit')) || 100));
      const lines = readFileTailLines(auditFile, limit);
      const events = [];
      for (const line of lines) { try { events.push(JSON.parse(line)); } catch { /* 跳过损坏行 */ } }
      return sendJson(res, 200, { ok: true, auditPath: auditFile, events });
    }

    // ---- 方案 / 团队预设 -------------------------------------------------
    if (req.method === 'GET' && pathname === '/api/presets') {
      return sendJson(res, 200, {
        teams: presets.listTeams(),
        plans: presets.listPlans(),
        roles: ROLES,
        // 前端「选产品」下拉的可选项：只列真实注册进来的成员，并附带只读工牌 name/card
        products: controller.drivers.map((d) => {
          const card = controller.agentDirectory?.get(d.id) ?? null;
          return { id: d.id, kind: d.kind, name: card?.name ?? driverLabel(d.id, d), card };
        }),
        presetsPath: presets.path,
        // 就绪门槛的人工确认记录：{ 方案 id: { 门槛 id: { by, at } } }
        gateConfirms: presets.gateConfirms(),
      });
    }

    // ---- 就绪门槛的人工确认 -----------------------------------------------
    if (req.method === 'POST' && pathname === '/api/gates/confirm') {
      const body = await readBody(req);
      const confirm = presets.confirmGate(String(body.planId ?? ''), String(body.gateId ?? ''), body.by);
      log({ at: new Date().toISOString(), action: 'gate-confirmed', planId: String(body.planId), gateId: String(body.gateId), by: confirm.by });
      try { hub.broadcast('presets.changed', { reason: 'gate-confirmed' }); } catch { /* 通知失败不影响结果 */ }
      return sendJson(res, 200, { ok: true, confirm });
    }
    if (req.method === 'DELETE' && pathname === '/api/gates/confirm') {
      presets.unconfirmGate(String(q.get('planId') ?? ''), String(q.get('gateId') ?? ''));
      try { hub.broadcast('presets.changed', { reason: 'gate-unconfirmed' }); } catch { /* 同上 */ }
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === 'GET' && pathname === '/api/teams') {
      return sendJson(res, 200, { teams: presets.listTeams() });
    }
    if (req.method === 'POST' && pathname === '/api/teams') {
      const body = await readBody(req);
      const team = presets.upsertTeam(body);
      log({ at: new Date().toISOString(), action: 'team-saved', teamId: team.id });
      return sendJson(res, 200, { ok: true, team });
    }
    if (req.method === 'DELETE' && pathname === '/api/teams') {
      const gone = presets.deleteTeam(q.get('id'));
      if (!gone) return sendJson(res, 404, { error: `团队不存在：${q.get('id')}` });
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === 'GET' && pathname === '/api/plans') {
      return sendJson(res, 200, { plans: presets.listPlans() });
    }
    if (req.method === 'POST' && pathname === '/api/plans') {
      const body = await readBody(req);
      const plan = presets.upsertPlan(body);
      log({ at: new Date().toISOString(), action: 'plan-saved', planId: plan.id });
      return sendJson(res, 200, { ok: true, plan });
    }
    if (req.method === 'DELETE' && pathname === '/api/plans') {
      const gone = presets.deletePlan(q.get('id'));
      if (!gone) return sendJson(res, 404, { error: `方案不存在：${q.get('id')}` });
      return sendJson(res, 200, { ok: true });
    }
    if (req.method === 'POST' && pathname === '/api/plans/clone') {
      const body = await readBody(req);
      const plan = presets.clonePlan(String(body.srcId ?? ''), String(body.id ?? ''), body.name);
      return sendJson(res, 200, { ok: true, plan });
    }

    /** 展开预览：让人在派单前看清「这份方案会下发成什么」，不建会话、不派单。 */
    if (req.method === 'GET' && pathname === '/api/plan-preview') {
      const plan = presets.getPlan(q.get('id'));
      if (!plan) return sendJson(res, 404, { error: `方案不存在：${q.get('id')}` });
      const team = plan.teamId ? presets.getTeam(plan.teamId) : null;
      // 没有模板任务时也要能预览：用户点预览就是想看「会注入什么」，
      // 这时候报错等于把唯一想看的东西藏起来。用一条示例任务兜底并显式标注。
      const sample = !plan.tasks?.length;
      const seed = sample
        ? { tasks: [{ title: '（示例任务）', brief: '（这里换成你派单时填的指令）' }] }
        : {};
      const out = expandPlan(plan, team, seed, { driverKindOf });
      // 就绪门槛：探活类看成员当前能不能连上，人工确认类看有没有人确认过
      const probes = Object.fromEntries((await controller.probeDrivers()).map((p) => [p.id, p]));
      const gates = evaluateGates(plan, { health: probes, confirms: presets.gateConfirms() });
      return sendJson(res, 200, { planId: plan.id, teamId: team?.id ?? null, sample, gates, ...out });
    }

    if (req.method === 'GET' && pathname === '/api/conversations') {
      const driverId = String(q.get('driver') ?? '').trim();
      if (!driverId) return sendJson(res, 400, { error: 'driver 必填（例如 workbuddy-ui）', field: 'driver' });
      const driver = controller.drivers.find((d) => d.id === driverId);
      if (!driver) return sendJson(res, 404, { error: `没有这个成员：${driverId}`, field: 'driver' });
      if (typeof driver.listConversations !== 'function') {
        return sendJson(res, 400, { error: `${driverId} 不支持读取会话列表`, field: 'driver' });
      }
      try {
        const live = await driver.listConversations();
        if (!live?.ok) return sendJson(res, 200, { ok: false, error: live?.error ?? '读取会话列表失败' });
        const snapshot = controller.listConversations(live.accountKey);
        const registered = new Map(snapshot.conversations.map((c) => [c.conversationId, c]));
        const conversations = (live.conversations ?? []).map((c) => {
          const row = registered.get(c.conversationId);
          return {
            ...c,
            accountKey: live.accountKey,
            accountEpoch: snapshot.epoch,
            status: row?.status ?? 'active',
            registered: Boolean(row),
          };
        });
        return sendJson(res, 200, {
          ok: true,
          driverId,
          accountKey: live.accountKey,
          accountName: live.accountName ?? null,
          epoch: snapshot.epoch,
          // 驱动可以说明「为什么只列出这几条」（例如千问只能读当前对话）
          ...(live.note ? { note: live.note } : {}),
          conversations,
        });
      } catch (error) {
        return sendJson(res, 502, { ok: false, error: error?.message ?? String(error) });
      }
    }

    if (req.method === 'POST' && pathname === '/api/conversations/switch') {
      const body = await readBody(req);
      const accountKey = String(body.accountKey ?? '').trim();
      if (!accountKey) return sendJson(res, 400, { error: 'accountKey 必填', field: 'accountKey' });
      try {
        const result = controller.switchAccount(accountKey, body.reason);
        try { hub.broadcast('conversations.changed', { accountKey: result.accountKey, epoch: result.epoch }); } catch { /* 通知失败不影响切号 */ }
        return sendJson(res, 200, { ok: true, ...result });
      } catch (error) {
        return sendJson(res, 400, { error: error?.message ?? String(error), field: error?.field ?? 'accountKey' });
      }
    }

    if (req.method === 'POST' && pathname === '/api/dispatch') {
      let body = await readBody(req);
      // 选了方案就先展开成任务契约，再走原有派单链路。
      // 展开在这里做而不是塞进 workbench.dispatch：派单核心一行不改，减少与待合并修复的冲突面。
      if (body && typeof body === 'object' && body.planId) {
        const plan = presets.getPlan(String(body.planId));
        if (!plan) return sendJson(res, 404, { error: `方案不存在：${body.planId}`, field: 'planId' });
        const teamId = body.teamId ?? plan.teamId;
        const team = teamId ? presets.getTeam(String(teamId)) : null;
        if (teamId && !team) return sendJson(res, 404, { error: `团队不存在：${teamId}`, field: 'teamId' });
        try {
          body = { ...expandPlan(plan, team, body, { driverKindOf }), sessionLabel: body.sessionLabel };
        } catch (error) {
          if (error instanceof PresetError) return sendJson(res, 400, { error: error.message, field: error.field });
          throw error;
        }
        log({ at: new Date().toISOString(), action: 'dispatch-plan', planId: plan.id, teamId: team?.id ?? null });
      }
      // 派单前强制探活一轮：health 缓存为空时路由按「未探活可用」只降权 0.75，
      // cost 最低的未校准成员仍会胜出（2026-12-06 实测 dsh 跑一半报选择器未校准）。
      // 这里先探活，让不合格成员落到「探活失败」硬约束上被真淘汰。
      await controller.probeDrivers();
      const hooks = activityHooks();
      // 派单自动上报：派单即在任务共享里 start，收尾自动 finish，防断链闭环。
      let shareTask = null;
      const r = dispatch({ controller, sessionsRoot, lock, jobs, hub, log, agentTasks }, body, {
        ...hooks,
        onSettled: (sessionId, opts) => {
          if (shareTask) {
            try { taskShare.finish({ id: shareTask.id, status: opts?.ok ? 'done' : 'failed', note: opts?.ok ? '派单自动上报：完成' : `派单自动上报：失败 ${opts?.error || ''}`.trim() }); } catch {}
          }
          autoReview.onSettled(sessionId, opts, { tracker: hooks.tracker });
        },
      });
      if (r.status === 200 && r.payload?.sessionId) {
        try {
          shareTask = taskShare.start({
            agentId: body.driverId || 'dispatch',
            title: String(body.objective || body.sessionLabel || '派单任务').slice(0, 120),
            etaMinutes: Number(body.etaMinutes) || 30,
            note: `[派单] session=${r.payload.sessionId}`,
          });
        } catch {}
      }
      return sendJson(res, r.status, r.payload);
    }

    if (req.method === 'GET' && pathname === '/api/sessions') {
      const all = listSessions(sessionsRoot).map((s) => ({
        ...s,
        // 文件推不出的「现在是否在跑」由执行登记补上；登记只在本次面板进程内有效
        job: jobs.get(s.id) ? { phase: jobs.get(s.id).phase, pendingApprovals: jobs.get(s.id).pendingApprovals } : null,
      }));
      const page = parsePagination(url);
      if (page.paginated) {
        const sliced = applyPagination(all, page);
        return sendJsonOptimized(req, res, 200, {
          sessions: sliced.items,
          total: sliced.total,
          offset: sliced.offset,
          limit: sliced.limit,
          hasMore: sliced.hasMore,
        }, { cacheControl: 'no-cache', etag: true, gzipMinBytes: 1024 });
      }
      return sendJsonOptimized(req, res, 200, { sessions: all }, {
        cacheControl: 'no-cache',
        etag: true,
        gzipMinBytes: 1024,
      });
    }

    if (req.method === 'GET' && pathname === '/api/approvals') {
      return sendJsonOptimized(req, res, 200, { pending: listPendingApprovals(sessionsRoot) }, {
        cacheControl: 'no-cache',
        etag: true,
        gzipMinBytes: 1024,
      });
    }

    if (req.method === 'GET' && pathname === '/api/drivers') {
      const noProbe = q.get('probe') === '0' || q.get('probe') === 'false';
      const forceRefresh = q.get('refresh') === '1' || q.get('force') === '1';
      let probes;
      if (noProbe && typeof controller.describeAgents === 'function') {
        probes = controller.describeAgents().map((card) => ({
          id: card.id,
          kind: card.kind,
          cost: card.cost,
          creditProbe: card.creditProbe ?? 'none',
          card,
          ok: null,
          detail: '跳过探活（probe=0）',
          circuit: controller.circuit?.describe?.(card.id) ?? null,
        }));
      } else {
        probes = await controller.probeDrivers({ force: forceRefresh });
      }
      const safeProbes = Array.isArray(probes)
        ? probes.map((p) => (p && typeof p === 'object' && p.meta ? { ...p, meta: redactSensitiveMeta(p.meta) } : p))
        : probes;
      return sendJson(res, 200, { drivers: safeProbes });
    }
    if (req.method === 'GET' && pathname === '/api/agent-cards') {
      return sendJson(res, 200, {
        cards: typeof controller.describeAgents === 'function' ? controller.describeAgents() : [],
        lock: lock.snapshot(),
        diagnostics: controller.agentDirectory?.diagnostics?.() ?? null,
      });
    }
    if (req.method === 'GET' && pathname === '/api/plugins') {
      const registry = controller.registry?.describe?.() ?? null;
      return sendJson(res, 200, {
        slots: registry?.slots ?? [],
        registry,
        cards: controller.agentDirectory?.diagnostics?.() ?? null,
      });
    }

    // ---- 手动熔断 / 解除 ---------------------------------------------------
    if (req.method === 'POST' && pathname === '/api/drivers/circuit') {
      const body = await readBody(req);
      const driverId = String(body.driverId ?? '');
      if (!controller.drivers.some((d) => d.id === driverId)) {
        return sendJson(res, 400, { error: `没有这个成员：${driverId || '(空)'}`, field: 'driverId' });
      }
      const action = body.action === 'trip' || body.action === 'reset' ? body.action : null;
      // 动作写错时不能默认成熔断：一个拼写错误不该把成员挡掉
      if (!action) return sendJson(res, 400, { error: 'action 只能是 trip（熔断）或 reset（解除）', field: 'action' });
      let circuit;
      if (action === 'reset') {
        controller.circuit.reset(driverId);
        circuit = controller.circuit.describe(driverId);
      } else {
        circuit = controller.circuit.trip(driverId, body.reason, body.cooldownMs);
      }
      log({
        at: new Date().toISOString(), action: action === 'reset' ? 'circuit-reset' : 'circuit-trip',
        driverId, by: String(body.by ?? '').slice(0, 80) || null, reason: body.reason ?? null,
      });
      try { hub.broadcast('drivers.changed', { driverId, action, circuit }); } catch { /* 通知失败不影响操作结果 */ }
      return sendJson(res, 200, { ok: true, action, driverId, circuit });
    }

    if (req.method === 'GET' && pathname === '/api/session') {
      const dir = resolveSessionDir(sessionsRoot, q.get('id'));
      const meta = readJsonSafe(join(dir, 'meta.json')) ?? {};
      const store = new ApprovalStore(dir);
      const approvals = store.list();
      const tasks = readJsonSafe(join(dir, 'tasks.json')) ?? [];
      return sendJson(res, 200, {
        ...summarizeSession(dir),
        meta,
        tasks,
        // 依赖边由 tasks.json 现算，不另存文件：老会话没有 dependsOn 就是空数组
        dependencies: tasks.flatMap((t) => (Array.isArray(t.dependsOn) ? t.dependsOn : [])
          .map((from) => ({ from, to: t.taskId }))),
        results: readJsonSafe(join(dir, 'results.json')) ?? [],
        approvals,
        pending: approvals.filter((a) => a.status === APPROVAL_STATUS.PENDING),
        ledger: readLedgerTail(dir, Number(q.get('tail') ?? 80)),
        summary: readTextSafe(join(dir, 'summary.md')),
        plan: readTextSafe(join(dir, 'plan.md')),
        activity: readActivity(dir),
        autoReview: readJsonSafe(join(dir, 'auto-review.json')),
      });
    }

    // ---- 任务动态：留言 ------------------------------------------------------
    if (req.method === 'POST' && pathname === '/api/session/notes') {
      const body = await readBody(req);
      const text = String(body.text ?? '').trim();
      if (!text) return sendJson(res, 400, { error: '留言内容不能为空', field: 'text' });
      if (text.length > 2000) return sendJson(res, 400, { error: '留言最多 2000 字', field: 'text' });
      const dir = resolveSessionDir(sessionsRoot, body.sessionId);
      const taskId = typeof body.taskId === 'string' ? body.taskId.slice(0, 80) : null;
      if (taskId) {
        const tasks = readJsonSafe(join(dir, 'tasks.json')) ?? [];
        if (!tasks.some((t) => t.taskId === taskId)) return sendJson(res, 404, { error: `会话里没有任务 ${taskId}`, field: 'taskId' });
      }
      const note = appendActivity(dir, {
        kind: 'note',
        taskId: taskId || null,
        // 署名只作提示：本机的调用方共用一个面板，面板分不出是谁写的
        actor: String(body.by ?? '').trim().slice(0, 40) || '未署名',
        summary: text,
      });
      log({ at: new Date().toISOString(), action: 'session-note', sessionId: body.sessionId, taskId: note.taskId, by: note.actor });
      try { hub.broadcast('session.updated', { sessionId: body.sessionId }); } catch { /* 通知失败不影响结果 */ }
      return sendJson(res, 200, { ok: true, note });
    }

    if (req.method === 'GET' && pathname === '/api/route') {
      const dir = resolveSessionDir(sessionsRoot, q.get('id'));
      const taskId = q.get('taskId');
      const tasks = readJsonSafe(join(dir, 'tasks.json')) ?? [];
      const raw = tasks.find((t) => t.taskId === taskId);
      if (!raw) return sendJson(res, 404, { error: `会话里没有任务 ${taskId}` });
      const task = normalizeTask(raw, { workspaceRoot: dir, strictAbsolute: true });
      const decision = controller.previewRoute(task);
      return sendJson(res, 200, {
        taskId,
        picked: decision.picked
          ? {
              driverId: decision.picked.driver.id,
              score: decision.picked.score,
              fit: decision.picked.fit,
              availability: decision.picked.availability,
              cost: decision.picked.cost,
              healthOk: decision.picked.health?.ok ?? null,
              healthDetail: decision.picked.health?.detail ?? null,
            }
          : null,
        ranked: decision.ranked,
        rejected: decision.rejected,
      });
    }

    if (req.method === 'POST' && pathname === '/api/decide') {
      const body = await readBody(req);
      const dir = resolveSessionDir(sessionsRoot, body.sessionId);
      const taskIds = Array.isArray(body.taskIds) ? body.taskIds.filter((t) => typeof t === 'string') : [];
      const decision = body.decision === 'reject' ? 'reject' : 'approve';
      if (!taskIds.length) return sendJson(res, 400, { error: '需要至少一个 taskId' });

      // 只批准、不续跑：给「我不想现在跑，先把决定记下来」留个出口
      if (body.resume === false) {
        const store = new ApprovalStore(dir);
        const tasks = readJsonSafe(join(dir, 'tasks.json')) ?? [];
        const applied = [];
        for (const taskId of taskIds) {
          const task = tasks.find((t) => t.taskId === taskId);
          applied.push(store.decide(taskId, {
            decision,
            note: body.note ?? null,
            decidedBy: body.decidedBy ?? 'panel',
            task,
          }));
        }
        log({ at: new Date().toISOString(), action: 'decide-only', dir, taskIds, decision });
        for (const taskId of taskIds) {
          appendActivity(dir, {
            kind: 'decision', taskId, decision,
            actor: String(body.decidedBy ?? 'panel').slice(0, 40),
            summary: typeof body.note === 'string' && body.note ? body.note.slice(0, 500) : '',
          });
        }
        return sendJson(res, 200, { ok: true, resumed: false, applied });
      }

      // 同一会话同一时刻只允许一次续跑。以前后来的请求会排队，调用方超时后重试，
      // 就会在第一轮结束后再跑一轮；现在直接 409，进度让调用方用 /api/job 查。
      // 检查与登记之间没有 await，两个同时到达的请求不会都通过。
      if (resuming.has(dir)) {
        return sendJson(res, 409, {
          error: '这个会话已有一次续跑在执行，等它结束再提交；进度用 GET /api/job 查询',
          code: 'resume-in-progress',
          sessionId: body.sessionId,
        });
      }
      resuming.add(dir);
      const resumeSessionId = dir.split(/[\\/]/).pop();
      try {
        // 续跑也登记为一次执行，/api/job 才看得到「批准之后又在跑」
        jobs.start({ sessionId: resumeSessionId, dir, taskCount: taskIds.length, taskIds, gui: null, driverId: null });
        // 任务写了「由哪个位置做」或显式指定成员时，续跑沿用派单时的对应关系，批准后重跑不换人
        const sessionTasks = readJsonSafe(join(dir, 'tasks.json')) ?? [];
        const hasPreference = sessionTasks.some((t) => t?.role || t?.preferredDriverId);
        const resumeHooks = activityHooks();
        const result = await withLock(dir, () => controller.resume({
          sessionDir: dir,
          decisions: taskIds.map((taskId) => ({
            taskId,
            decision,
            decidedBy: body.decidedBy ?? 'panel',
            note: body.note ?? null,
          })),
          hooks: resumeHooks,
          ...(hasPreference ? { driverId: rolePreferenceOfTask } : {}),
        }));
        // 决定落定之后再记：续跑抛错时有没有生效说不清，不能先记成「已批准」
        for (const taskId of taskIds) {
          appendActivity(dir, {
            kind: 'decision', taskId, decision,
            actor: String(body.decidedBy ?? 'panel').slice(0, 40),
            summary: typeof body.note === 'string' && body.note ? body.note.slice(0, 500) : '',
          });
        }
        log({ at: new Date().toISOString(), action: 'decide+resume', dir, taskIds, decision });

        const pendingApprovals = result.pendingApprovals?.length ?? 0;
        jobs.finish(resumeSessionId, { ok: result.ok, pendingApprovals });
        // 续跑后全部通过的，同样走「自动派审查单」。不等待：它的重试可能要一分钟
        autoReview.onSettled(resumeSessionId, { ok: result.ok, pendingApprovals }, { tracker: resumeHooks.tracker });
        return sendJson(res, 200, {
          ok: result.ok,
          resumed: true,
          session: { id: result.session.id, dir: result.session.dir },
          results: (result.results ?? []).map((r) => ({
            taskId: r.task.taskId,
            title: r.task.title,
            status: r.status,
            accepted: r.accepted,
            reason: r.reason,
            driverId: r.driverId ?? null,
            routing: r.routing ?? null,
          })),
          pendingApprovals,
          summaryPath: result.summaryPath,
        });
      } catch (error) {
        try { jobs.abort(resumeSessionId, { error: error?.message ?? String(error) }); }
        catch (e) { log({ at: new Date().toISOString(), action: 'resume-abort-failed', error: e?.message ?? String(e) }); }
        throw error;
      } finally {
        resuming.delete(dir);
      }
    }

    return sendJson(res, 404, { error: `未知接口 ${req.method} ${pathname}` });
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/') && url.pathname !== '/api/stream') {
      const perfT0 = performance.now();
      const routeKey = `${req.method} ${url.pathname}`;
      res.once('finish', () => {
        try {
          perfMetrics.record(routeKey, Math.max(0, performance.now() - perfT0), {
            status: res.statusCode,
            ok: res.statusCode < 400,
          });
        } catch {
          // 指标采集异常绝不影响主响应
        }
      });
    }
    try {
      if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
        const blocked = checkRequestSource(req);
        if (blocked) return sendJson(res, blocked.status, blocked.payload);
      }
      if (req.method === 'GET' && url.pathname === '/api') {
        return sendJson(res, 200, {
          ok: true,
          note: '写请求只接受 application/json；带 Origin 的请求，Origin 必须是本机面板地址',
          routes: API_ROUTES,
        });
      }
      if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
      return await serveStatic(req, res, url);
    } catch (error) {
      const status = error.status ?? 500;
      if (status >= 500) log({ at: new Date().toISOString(), error: error.message, path: url.pathname });
      return sendJson(res, status, { error: error.message, code: error.code ?? null, field: error.field ?? null });
    }
  });

  async function serveStatic(req, res, url) {
    const name = url.pathname === '/'
      ? 'index.html'
      : (url.pathname === '/favicon.ico' ? 'design-kit/assets/mark.svg' : url.pathname.replace(/^\/+/, ''));
    // 静态文件严格白名单：panel 顶层文件或 design-kit 下受控资源（拒绝任何 .. 穿越）
    const isTop = /^[\w.-]+$/.test(name);
    const isKit = /^design-kit\/(?:(?:assets|registry|src|plugins)\/)?[\w.-]+$/.test(name) && !name.includes('..');
    if (!isTop && !isKit) {
      return sendJson(res, 400, { error: '非法路径' });
    }
    const file = join(HERE, name);
    const type = {
      '.html': 'text/html; charset=utf-8',
      '.js': 'text/javascript; charset=utf-8',
      '.mjs': 'text/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.json': 'application/json; charset=utf-8',
      '.svg': 'image/svg+xml',
    }[extname(name)] ?? 'application/octet-stream';
    if (!isSubpathWithin(HERE, file) || !existsSync(file) || !statSync(file).isFile()) {
      // 单文件分发时磁盘上没有 panel 目录，回退内嵌页（白名单校验已在上面做过）
      const emb = embeddedAsset(`panel/${name}`);
      if (emb == null) return sendJson(res, 404, { error: `未找到 ${name}` });
      staticCache.sendBuffer(req, res, `embedded:${name}`, emb, { contentType: type });
      return;
    }
    try {
      await staticCache.sendFile(req, res, file, { contentType: type });
    } catch (err) {
      if (err?.code === 'ENOENT' || err?.code === 'EISDIR') {
        return sendJson(res, 404, { error: `未找到 ${name}` });
      }
      if (err?.code === 'ERR_INVALID_PATH') {
        return sendJson(res, 400, { error: '非法路径' });
      }
      throw err;
    }
  }

  // P1-2：动态协作周期推进（在途成员健康轮询/超时/过期）。仅在动态协作已初始化后运行；
  // unref 不阻塞进程退出，close() 时清理。
  const dynamicTickMs = Number.isFinite(Number(opts.dynamicTickIntervalMs)) ? Number(opts.dynamicTickIntervalMs) : 15000;
  let dynamicTickTimer = null;
  if (dynamicTickMs > 0) {
    dynamicTickTimer = setInterval(() => {
      if (!dynamicCollab) return;
      try { dynamicCollab.tick().catch(() => {}); } catch { /* ignore */ }
    }, Math.max(1000, dynamicTickMs));
    if (typeof dynamicTickTimer.unref === 'function') dynamicTickTimer.unref();
  }
  // 动态调度周期推进：150% 超时标卡住、空闲 5 分钟领待办、冲突队列出队、待办超 6 提示拆分。
  const schedulerTickMs = Number.isFinite(Number(opts.schedulerTickIntervalMs)) ? Number(opts.schedulerTickIntervalMs) : 30000;
  let schedulerTickTimer = null;
  if (schedulerTickMs > 0) {
    schedulerTickTimer = setInterval(() => {
      try { scheduler.tick(); } catch (error) { log({ at: new Date().toISOString(), action: 'scheduler-tick-failed', error: error?.message ?? String(error) }); }
    }, Math.max(1000, schedulerTickMs));
    if (typeof schedulerTickTimer.unref === 'function') schedulerTickTimer.unref();
  }

  return {
    server,
    sessionsRoot,
    /** S1 工作台组件暴露给测试/冒烟：锁快照、SSE 连接数、后台任务登记。 */
    workbench: { hub, lock, jobs, presets, agentTasks },
    /** Muse 调度器（只读引用，供运维/测试观察）。 */
    scheduler,
    /** @param {number} [port] 0 表示随机端口（测试用） */
    listen(port = 7788, host = '127.0.0.1') {
      return new Promise((ok, fail) => {
        server.once('error', fail);
        server.listen(port, host, () => {
          server.removeListener('error', fail);
          const { port: actual } = server.address();
          ok({ port: actual, url: `http://${host}:${actual}` });
        });
      });
    },
    close() {
      return new Promise((ok) => {
        try { if (dynamicTickTimer) clearInterval(dynamicTickTimer); } catch { /* ignore */ }
        try { if (schedulerTickTimer) clearInterval(schedulerTickTimer); } catch { /* ignore */ }
        try { feishuApprovals?.close(); } catch { /* ignore */ }
        try { taskEngine?.close(); } catch { /* ignore */ }
        try { batchTaskEngine?.close(); } catch { /* ignore */ }
        for (const d of (controller.drivers ?? [])) {
          try { d?.abortAll?.(); } catch { /* ignore */ }
        }
        hub.close();
        staticCache.clear();
        lock.releaseProcess();
        server.close(() => ok());
      });
    },
  };
}

function readTextSafe(path) {
  if (!existsSync(path)) return '';
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return '';
  }
}
