# V2.3 WP-00 基线调查与接口映射（2026-12-17）

## 1. V2.2 真实状态

- 分支/工作区：新建开发分支 `v2.3-dynamic`（基于 `v2-checkpoint` 的 `b214257`）；`b214257` 仍在历史中；切换前工作区干净。
- 固定编队：`config/teams.json` 存在 `basic-default`（template v1，3 槽：队长 qwenwork-ui / 主执行者 doubao / 需求审查员 workbuddy-ui）。生产面板 PID 25868，`GET /api/formation/teams` 返回 1 个编队。
- 基线回归：`npm test` exit 0；`formation-teams` 52 项、`formation-registry` 49 项、`v22-next` 39 项全部通过；单文件构建冒烟 22/22。
- 已知缺口（不阻塞 V2.3 独立模块开发，但 WP-08 必须如实记录）：V2.2 默认编队已通过校验并保存，但尚未用默认编队向真实桌面成员派发完整任务；V2.2 固定编队真实端到端闭环只有接口级/临时端口证据，WP-08 真实动态协作验收需单独记录。
- 备份：`backups/V2.3/baseline-20261217-2145/`（collab.json / teams.json / roles.json / package.json / agent-collab.single.mjs）；SHA256 清单 `docs/V2.3/baseline-sha256.txt`（17 项）。

## 2. 现有接口映射表

| 现有能力 | 模块/文件 | 对外接口 | 数据结构/持久化 | V2.3 复用方式 |
| --- | --- | --- | --- | --- |
| 成员注册表 | `src/formation/agent-registry.mjs` | `GET /api/formation/agents`、`GET /api/formation/engine/roster`、MCP `list_agents` | 内存视图；`config/collab.json` 驱动规格 + `config/agents.json` 资料 | 直接复用，作为候选成员唯一来源；不改原始能力声明 |
| 职位/能力校验 | `role-manager.mjs`、`formation-validator.mjs` | `GET /api/formation/roles`、`POST /api/formation/teams/validate` | `config/roles.json` + 11 个预设职位 | 复用 `agentCapabilityLevel` 同义口径；动态临时角色不写入 RoleRegistry |
| 固定编队 | `team-manager.mjs` | `GET/POST/DELETE /api/formation/teams` | `config/teams.json` | 严格只读隔离；V2.3 只读写自己的存储 |
| 编队快照 | `formation-snapshot.mjs` | `GET/POST /api/formation/snapshots`、roster `?sessionId=` | `sessions/<id>/formation.json` + `.formation/snapshots.json` | 不修改；动态编队独立 `dynamic-formations.json` |
| 任务引擎 | `task-engine.mjs` | `POST /api/formation/engine/ask`、`GET /task|/result`、`POST /cancel|/retry|/approve`；MCP `ask_agent/get_result/cancel_task` | `sessions/.formation/tasks.json` + `results/` + `formation-tasks.jsonl` | 复用派发/幂等/审批/结果/取消；动态子任务不改引擎语义，通过独立 `dynamic-subtasks.json` 关联父任务 |
| 权限快照/求助门禁 | `task-engine.mjs` | task.permissionSnapshot；父任务 `canCallAgents=false` 时 409 `HELP_PERMISSION_DENIED` | 任务字段 | 动态求助入口先校验父任务权限快照；临时权限只在动态编队快照内生效 |
| 工作流 | `workflow-manager.mjs` | `/api/formation/workflows*` | `workflows.json` | 不复用流程编排；避免改动 V2.2 行为 |
| 通知通道 | `src/notify/Notifier.mjs`（server 注入） | `onEvent`/通知渠道 | outbox/jsonl | 动态邀请/审批事件可接入；核心测试用可注入 transport |
| 审计日志 | `formation-tasks.jsonl`、`workflows.json`、`sessions/panel.log` | 文件 | JSON Lines / JSON | 新增 `sessions/.formation/dynamic-collab/audit.jsonl`，不改旧审计格式 |

## 3. V2.3 依赖关系图（文本）

```
Panel API / MCP
   │
   ▼
DynamicCollaboration（编排、状态机、恢复、审计）
   ├── HelpRequestManager      → requests.json         （WP-01）
   ├── findCandidates()        ← Agent Registry       （WP-02）
   ├── InvitationManager       → invitations.json     （WP-03）
   ├── DynamicFormationManager → dynamic-formations.json（WP-04，隔离 config/teams.json）
   ├── SubtaskManager          → dynamic-subtasks.json（WP-05，调用 TaskEngine.ask）
   └── Lifecycle/Recovery      → 状态机、tick、重启恢复（WP-06）
```

## 4. 风险清单

1. 真实桌面 Agent 响应不可控：邀请/子任务的真实往返可能需要人工审批或 GUI 自动化耗时，自动化验收以隔离临时端口 + 可注入 transport 为主，真实成员证据单独标注。
2. 任务引擎限制：`engine.ask` 的 `parentTaskId` 要求父任务已终态，动态子任务不能直接挂 engine 父子链；由 V2.3 独立维护 `parentTaskId/formationId` 关系并在服务端做权限/循环/预算校验，不改坏 V2 语义。
3. 能力同义口径：沿用 V2.2 的 `CAPABILITY_SYNONYMS`，匹配理由要写明 explicit/equivalent，不能伪装精确能力。
4. 固定编队隔离：动态编队禁止写 `config/teams.json` 与 `config/roles.json`，回归测试用哈希校验。
5. 生命周期恢复：服务重启后引擎把 running 标 failed；动态子任务需同步为 NEEDS_ATTENTION，不假装成功。
6. 功能开关：V2.3 入口受 `config/v23.json` 开关控制，关闭时旧 V2.2 路由完全不受影响。

## 5. 开发分支与回滚基线

- 开发分支：`v2.3-dynamic`（从 `b214257` 切出）。
- 回滚：`git checkout v2-checkpoint`（V2.3 改动在独立分支，配置 `config/teams.json` 只读隔离）。
- 备份目录与 SHA256 清单见上；已存在备份不覆盖。