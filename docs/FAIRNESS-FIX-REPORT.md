# 公平性罚分修正报告（2026-12-04）

修 S1-REPORT §3.5 / §5 挂着的「load 只增不减导致连派误路由」。格式沿用 P0B：设计 → 判定 → 如实记录发现 → 证据索引。

## 0. 结论先说

**根因不是「忘记减 load」，是罚分曲线太狠。** 原报告把它描述成泄漏，方向偏了。

`#load` 的注释本来就写「累计派单数，用于公平性」——只增是设计。真正的缺陷是：

| 量 | 值 | 算式 |
|---|---|---|
| 能力差带来的分差 | **0.0300** | `0.6 × (0.95 − 0.90)` |
| 做完一单的 avail 罚分 | **0.1250** | `0.25 × (1 − 1/(1+1))` |

罚分是能力差的 **4.2 倍**，于是「谁更能干」被「谁刚干过」压过去。

因此「完成即减」和「滑动窗口」两个候选**都不能修好这个症状**：
- 完成即减 → load 恒等于 inFlight，公平性退化成并发余量的重复项，串行场景下彻底失效；
- 滑动窗口 → 窗口内 load 仍是 1，罚分仍是 0.125，连派两单照样误路由。

## 1. 设计

只改 `src/controller/router.mjs` 一处曲线，**不动 CollabController、不动 load 的累计语义**。

```
旧: fairness = 1 / (1 + load)                      → load=1 时 0.5，无下界
新: fairness = 1 - MAX_PENALTY × load/(load+HALF)   → load=1 时 0.975，下界 0.90
    FAIRNESS_MAX_PENALTY = 0.1
    FAIRNESS_HALF_LOAD   = 3
```

关键不变式：**罚分上界 `0.25 × 0.1 = 0.025` < 能力差 `0.03`**。
公平性因此永远压不过能力，只在能力与成本同分时起摊派作用——这才是它该管的事。

附带好处：累计负载不再有害，它饱和于 0.90，不随进程运行时长无限衰减。所以不需要引入时间窗口，也不需要给 load 加递减。

顺手把 `loadOf` 的取值做了脏输入防护：`Math.max(0, Number(...) || 0)`，负数/NaN/null 一律视为 0。

## 2. 判定

隔离探针 `scripts/probe-load-fairness.mjs`（真实 config + 真实 router，无副作用）：

| 场景 | 改前 | 改后 |
|---|---|---|
| 第一单（load 全 0） | workbuddy-ui 0.97 | workbuddy-ui 0.97 |
| 第二单（wb load=1） | **doubao 0.94**（wb 掉到 0.845） | **workbuddy-ui 0.9638**（doubao 0.94） |
| 连派换人 | 是（复现 S1 §3.5） | **否** |

改前数字与 S1-REPORT §3.5 记的 0.97 / 0.94 / 0.845 完全一致，说明复现忠实。

新增回归 `tests/router-fairness.mjs` **13 项**，六组：

1. 形状：load=0 满分、任意负载不低于下界、单调不增、1e6 与 1e9 饱和同分、半衰点恰罚一半
2. 不变式：罚分上界 < 典型能力差（这条是防止后人又把上界调大）
3. 能力优先：第 2 / 第 10 / 第 1e6 单都仍归能力更强者
4. 公平性未削弱：能力成本全同时第二单仍让给另一成员
5. 脏输入：-5 / NaN / null / undefined / 'abc' 不崩且视为 0
6. **真实链路**：同一 controller 连派两单，`#load` 真累积后仍不误路由（非纯函数验证）

全量回归 **396 项全绿**（原 383 + 新增 13），退出码 0：
`21 + 29 + 54 + 43 + 87 + 60 + 12 + 14 + 17 + 46 + 13`

单文件重建并内容核验：

```
旧 sha 2306bda719ba2642  →  新 sha 11146d1553d9726e
体积 238.8 KB (244540 字节)
含 FAIRNESS_MAX_PENALTY : True
仍含旧式 1/(1+load)     : False
```

`npm run smoke:single` **18 项全绿**；`node agent-collab.single.mjs drivers` 独立跑通，四成员探活正常。

## 3. 如实记录发现

1. **第一次重建等于没改**。`npm run build:single` 报「缺 esbuild」直接退出，产物 sha 与大小都没变，内容里仍是旧公式。只看时间戳会漏掉——按内容比对才发现。
2. **esbuild 装在项目外**。本机原先没有 esbuild。装到 `C:\Users\Lenovo\.dsh\build-tools`，用 `ESBUILD_PACKAGE` 指过去，保持 agent-collab 零 `node_modules` 的形态不变。`corepack pnpm add -D esbuild --registry=https://registry.npmmirror.com` 报 `ERR_PNPM_IGNORED_BUILDS`（postinstall 被忽略），但平台包 `@esbuild+win32-x64@0.28.2` 已就位，实测可用，未执行 `approve-builds`。
3. **我自己写错一条断言**。真实链路那条最初断言 `availability > 0.9` 失败。查明是 `skipDiscussion` 路径不探活，`未探活` 会额外乘 `UNPROBED_FACTOR 0.75`，`0.75 × 0.975 = 0.7313` 是正确行为。改为先 `probeDrivers()`（与面板真实用法一致）后通过。**这是我的测试假设错，不是产品缺陷**。
4. **现有公平性测试未受影响**。`tests/p2-routing-approval.mjs` 第 4 组用的是同能力同成本成员，新曲线保留同分摊派，该条仍绿。
5. **重启了面板进程**。旧进程 PID 13940 加载的是改前代码，不重启则修复不生效。先确认 `lock.busy=false` 且命令行确为 `src/cli.mjs panel --port 7788`（agent-collab 自己的进程，非 DSH 宿主）才停。新 PID 34932，健康、会话可读。**未动 DSH 宿主**。

## 4. 证据索引

- 探针：`scripts/probe-load-fairness.mjs`（`npm run probe:fairness`），输出含 fit 差 / 罚分 / 上界三个数与两场景 picked
- 回归：`tests/router-fairness.mjs`（`npm run test:fairness`），尾行「全部通过：13 项」
- 全量：`npm test` 十一段计数，尾段「全部通过：13 项」
- 产物：`agent-collab.single.mjs` sha256 前 16 位 `11146d1553d9726e`
- 备份：`src/controller/router.mjs.bak-1204-2028`、`package.json.bak-1204-2031`

## 5. 风险与仍未决

- **上界是硬编码常量**，没做成 policy 可配。若将来把 `availability` 权重调高，`0.025 < 0.03` 这条不变式可能不再成立——回归第 2 组会立刻报红，不会静默失效。
- **未做真机 GUI 连派验证**。本轮验证是纯函数 + MockDriver 真实链路 + 单文件冒烟；**没有真的连派两单给 workbuddy-ui**。要彻底坐实，需在面板上连派两单真活观察接单者，那会消耗额度并占用桌面，未擅自做。
- 仍未决（沿用 S1）：稳态权重三选项、DSH 挂载三选项、SSE 同线程压测、面板无鉴权。
- `build-tools` 目录是新增的项目外构建依赖，删掉则 `build:single` 需重新提供 esbuild。

## 6. 回滚与生效边界

回滚代码：

```powershell
Copy-Item src\controller\router.mjs.bak-1204-2028 src\controller\router.mjs -Force
Copy-Item package.json.bak-1204-2031 package.json -Force
Remove-Item tests\router-fairness.mjs, scripts\probe-load-fairness.mjs
```

回滚后必须重建单文件（否则产物仍是新代码），并重启面板进程。

生效边界：
- 源码改动 → **面板进程需重启**（本轮已重启，PID 34932）
- **DSH 宿主无需重启**（agent-collab 尚未挂载为 DSH 插件）
- 单文件用户直接 `node agent-collab.single.mjs panel`，无安装步骤