# Pirten 轻量工具集

只需 Node.js 20 或更新版本，无需安装依赖。在工具目录中运行以下命令。

## 脱敏预检：`preflight.mjs`

```powershell
node preflight.mjs scan <dirOrFile> [--words <jsonPath>] [--review <jsonPath>]
Get-Content -Raw "draft.txt" | node preflight.mjs text --stdin
node preflight.mjs text [--stdin] [--words <jsonPath>]
node preflight.mjs anonymize <srcFile> <outFile> [--words <jsonPath>]
node preflight.mjs sanitize <srcDir> <outDir> [--words <jsonPath>]
```

- **`scan`**：只读检查单个文件或目录树。高危目录和文件（如 `.git`、`.ssh`、`.env`、密钥和数据库文件）、软链或 junction、大于 2 MiB 的文件、读取失败及无法作为 UTF-8 文本核查的二进制文件均会报告。
- **`text`**：扫文本；建议用 `--stdin`，避免敏感输入出现在命令历史。省略 `--stdin` 时可直接传文本参数。检测密钥、令牌、敏感赋值、URL 内嵌账密、邮箱、手机号、宿主机路径和用户名等。报告不回显命中原文。
- **`anonymize`**：只匿名化宿主机路径和用户名，拒绝原地覆写及同文件硬链接。脱敏副本通过检查后才原子写盘；发现残留时保留原输出。
- **`sanitize`**：复制到源目录之外、尚不存在的输出目录。跳过高危项、软链和二进制，用 `<REDACTED_KIND_NNN>` 替换文本命中项，对含敏感信息的名称改名。不会生成还原表。结束后自动复扫；若有残留、读取失败或未核查的大文件，返回 `2`，输出可能只包含已核查的部分。脱敏副本用于审阅，替换后不保证配置或代码仍可执行。
- **`--words <jsonPath>`**：四个子命令均支持。JSON 可使用非空字符串组成的数组，或 `{"words": ["内部短语"]}`。按字面匹配，忽略大小写。词表可能含敏感信息，建议放在待分享目录之外。

**退出码：** `0` = 通过；`2` = 有阻断项或未完成核查；`1` = 用法、配置或其他执行错误。`sanitize` 成功跳过高危项、软链和二进制时会报告跳过原因，这些跳过项本身不影响退出码。

### 仅对 `scan` 复核误报

`[candidate]` 表示可人工核查的歧义项，默认仍返回 `2`。仅在确认当前文件中该规则的所有命中均为误报后，将记录写入扫描树外的独立本地 JSON 文件。示例：

```json
[
  { "path": "src/credentials.mjs", "rule": "blocked-secret-file", "sha256": "<文件原始字节的 64 位小写十六进制摘要>" }
]
```

```powershell
node preflight.mjs scan ./snapshot --review ./review.json
```

- 路径相对扫描根目录，使用 `/` 分隔并精确区分大小写；扫描单个文件时填写文件名。禁止绝对路径、`..`、软链、junction 或硬链接复核文件。复核文件也可用 `{"reviews": [...]}` 包装记录。
- 路径、规则、SHA-256 必须同时匹配。改名、修改任意字节或换规则均需重新复核。仅 `long-base64-secret`、非明确认证字段的 `bearer-token` 和常见源码文件名中宽泛子串触发的 `blocked-secret-file` 可复核。
- 文件名复核仍需通过大小、编码、完整正文和自定义词表检查。精确敏感文件名、环境文件、高危后缀、明确密钥等硬阻断项不可复核；同一文件有硬阻断项时保留全部发现。复核只对本次 `scan` 生效。

## 质量检查：`quality-check.mjs`

```powershell
node quality-check.mjs --user 2 --assistant 18 --tools 6 --task "任务简介" --record
node quality-check.mjs --user 2 --assistant 18 --tools 6 --task "任务简介" --threshold 0.65 --json
node quality-check.mjs --list [--registry <jsonPath>] [--json]
```

1. **轮次水位**：`--user` 至少 2 轮，`--assistant` 为 15～78 轮（含边界）。74～77 轮预警；78 轮立即提示写入 `HANDOFF.md` 并开新会话；超过 78 轮判为未通过。
2. **工具调用**：`--tools` 至少 1 次。三个计数均须为非负安全整数；省略时按 `0` 处理。
3. **任务去重**：`--task` 提供任务简介。用 bigram Jaccard 相似度比较历史任务，达到 `--threshold` 即告警并判为未通过；默认 `0.55`，接受 `0`～`1` 的十进制数（含边界）。`--record` 登记去重通过的任务，使用同目录临时文件和原子重命名。`--registry` 可覆盖默认的 `tasks-registry.json`；任务简介会原样保存，请勿填写敏感信息。
4. **固定提醒**：检查结果会提醒刷新 Pirten 后台，严禁误点「撤回」。

`--list` 查看已登记任务；`--json` 让检查返回 `ok` 和 `checks`，让列表返回 `tasks`。用法或登记表错误在标准错误输出；指定 `--json` 时也使用 JSON。

并发登记会串行写入。如果进程被强制终止并留下 `.lock` 文件，确认没有登记进程在运行后再删除该锁。

**退出码：** `0` = 检查通过或成功列出；`2` = 检查未通过；`1` = 参数或登记表错误。

## 自检（PowerShell）

```powershell
Get-ChildItem -Recurse -File -Filter '*.mjs' | ForEach-Object {
  node --check $_.FullName
  if ($LASTEXITCODE -ne 0) { throw 'Node.js syntax check failed' }
}
npm test
node preflight.mjs scan .
```

工具目录自扫描应输出 `PREFLIGHT_OK: 0 findings`。
