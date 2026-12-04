# P0-B 验证报告：便宜成员干粗活、贵成员干细活

日期：2026-12-04｜执行：豆包｜会话：`sessions/20261204072103-p0b-routing`｜结论：**命题成立**

## 1. 验证设计

四类任务一次会话内串行派单（`skipDiscussion`），让 `routePolicy`（fit .6 / avail .25 / cost .15，maxConcurrent 1）在 4 个启用成员间自动分配：

| 任务 | 能力需求 | 预期 | 实际派单 | cost | 路由分 | 验收 |
|---|---|---|---|---|---|---|
| t1 纯文件写入（粗） | file-write | 便宜成员 | mock-writer | 1.2 | 0.945 | 通过 |
| t2 规划（粗） | planning×2 + file-write | 便宜成员 | mock-planner | 1 | 0.94 | 通过 |
| t3 写作（粗） | writing×2 + file-write | 便宜成员 | mock-writer | 1.2 | 0.845 | 通过 |
| t4 命令执行（细） | local-exec + file-write | 贵成员 | workbuddy-ui（真机） | 3 | 0.97 | 通过 |

t4 为真实 WorkBuddy 派单：执行 `node --version` 并把命令与输出写入产物（22s 完成）。

## 2. 命题判定（5/5 ✓）

- 三类粗活全部落 cost ≤ 1.2 成员；细活落 cost 3 成员。
- `ledger.jsonl` 每条 `task.assigned` 含全部候选的 fit/avail/cost 算式（`note` 字段）与淘汰原因，可逐条复盘。
- 淘汰机制实证：t2/t3/t4 中不具备所需能力的成员被硬约束淘汰（`缺能力：planning/writing/local-exec`），不是靠分数兜底。
- 成本因子实证：t1 四成员都合格，mock-writer 以 fit .95 + costScore .8333 胜出（0.945），贵成员 workbuddy-ui 0.87 / doubao 0.84 因 costScore .3333 落败。

## 3. 如实记录的发现（不改数据凑结论）

1. **公平性因子可压过成本因子**。availability 含 `1/(1+累计派单数)`：t3 时 mock-writer 已接 1 单，avail 降为 0.5（0.845 仍胜出只因 writing 独有能力）。推算：若再来一单纯 file-write（planner/writer 各载 1），得分变为 planner .755 / writer .82 / doubao .84 / **workbuddy-ui .87**——粗活会流向贵成员。这是负载均衡的设计意图与「便宜优先」之间的真实张力，是否调权重（如 cost .15→.25）留待 P1 讨论，本次不动。
2. **首跑 t4 验收失败是测试阈值错，不是执行错**。minBytes 设 30，而「命令+输出」字面内容仅 24 字节（`node --version\nv22.22.2\n`），两关键词均命中；WorkBuddy 在 done 标记后才追加 `exit=0` 行（验收时 24B、事后 31B）。阈值改 20 后重跑通过。首跑会话 `20261204071933-p0b-routing` 保留作证据。
3. **协议层权限最小化约束**：`normalizeTask(strictAbsolute)` 要求 outputPath 落在会话工作目录内，控制器路径不允许外部绝对路径（首跑曾因此抛 TaskProtocolError）。P0-A 验收脚本直调 driver 绕过了该约束——两条路径的边界不同，记录备查。
4. 一次失败运行留下空会话骨架 `20261204071905-p0b-routing`（协议抛错前已建目录），按禁区不删 sessions/，保留。

## 4. 证据索引

- 脚本：`scripts/_p0b-routing-test.mjs`（必须后台跑：t4 可能落 doubao 向当前豆包会话注入消息）
- 运行日志：`p0b-routing.log`（终跑）；首跑阈值失败证据见 `sessions/20261204071933-p0b-routing/ledger.jsonl` 的 `task.verified`
- 账本/总结/产物：`sessions/20261204072103-p0b-routing/{ledger.jsonl, summary.md, artifacts/}`
- 路由纯函数：`src/controller/router.mjs`；编排：`src/controller/CollabController.mjs`

## 5. 后续

P0 主线（P0-A 会话锁定、P0-B 跨成员择优）均已真机验证完毕。下一优先级 P1-A：3 处硬编码本机路径参数化（debateBridge.mjs / WorkBuddyCliDriver.mjs / diagnose-wb.mjs）。