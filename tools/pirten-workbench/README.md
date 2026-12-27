# 通用外部模型隔离接入套件（OpenCode v2 / Pirten 示例）

一套面向 Windows / OpenCode v2（`v2.5+`）的 **通用隔离接入、零泄露脱敏预检、自动门禁派单与会话合格率检查** 轻量工具包（零第三方依赖，仅需 Node.js 20+）。默认以 Pirten 开发者计划为开箱示例，你也可以把模板里的 `baseURL`、`env`、`models` 和 `package` 换成**任意外部 OpenAI 兼容或 Responses 协议端点**（Chat Completions 用 `@opencode/ai/providers/openai-compatible`，Responses `/v1/responses` 用 `@opencode/ai/providers/openai-compatible/responses`）。

> ⚠️ **重要安全声明**：Pirten 开发者计划属于“算力换脱敏编程数据”的合作模式。**绝对不要**将公司代码、闭源生产项目、密钥或个人隐私放进沙盒或发往接口；**也绝对不要**把未脱敏文件发给模型让它“自己脱敏”。本工具包的所有脱敏、扫雷与门禁均在**纯本地、零联网**前提下完成。

---

## 目录结构

```text
tools/pirten-workbench/
├── templates/
│   └── opencode.jsonc.example   # OpenCode v2 Responses 协议 + 权限隔离模板
├── pirten-tools/                # Fail-Closed 脱敏预检 & 4 指标合格率检查（29/29 测试）
│   ├── preflight.mjs            # scan / text / anonymize / sanitize
│   ├── quality-check.mjs        # 轮次水位 / 工具调用 / 去重检查 / 状态提醒
│   ├── package.json
│   ├── README.md
│   └── test/tools.test.mjs
└── bridge/                      # 本地可逆脱敏桥接 & 自动派单门禁（4/4 测试）
    ├── sanitize.mjs             # sanitize / audit / audit-text / restore
    ├── dispatch.ps1             # 4 重本地硬门禁 + 独立 standalone 派单脚本
    ├── custom-terms.example.json
    └── test/sanitize.test.mjs
```

---

## 快速开始（Windows PowerShell）

### 1. 安装 OpenCode（含国内无 VPN 建议）
- 若能直接访问 npm / GitHub：按 OpenCode 官方方式安装（建议 `v2.5+`）；
- **国内无 VPN 环境**：优先使用已验证可用的 `opencode.exe` 离线副本加入 `PATH`，或使用 npm 镜像安装（注意 `postinstall` 拉取平台二进制时偶发超时）：
  ```powershell
  npm install -g @opencode/cli --registry=https://registry.npmmirror.com
  ```

### 2. 创建独立沙盒并放入配置模板
```powershell
mkdir "$HOME\opencode-pirten-sandbox"
Copy-Item ".\templates\opencode.jsonc.example" "$HOME\opencode-pirten-sandbox\opencode.jsonc"
```

模板已避开 3 个最常见大坑：
- **必须走 Responses 协议**：Pirten 当前仅开放 `/v1/responses`，OpenCode v2 必须使用 `"package": "@opencode/ai/providers/openai-compatible/responses"`（默认 Chat Completions 会报错）。
- **显式关闭保活请求**：`"warming": false`，防止自动发出类似 `Reply with exactly: OK` 的保活请求。
- **硬隔离权限策略**：`policies` 仅放行 `pirten` Provider，并硬拒绝 `external_directory:*`、`.pirten-bridge`、`.ssh`、`.env*`。

### 3. 本地语法校验（不发任何网络请求）
```powershell
Set-Location "$HOME\opencode-pirten-sandbox"
opencode debug config --standalone
```

### 4. 配置环境变量（不写明文进任何配置文件）
```powershell
# 仅当前窗口生效
$env:PIRTEN_API_KEY = "<你的_PIRTEN_API_KEY>"

# 或写入 Windows 用户级环境变量（供 dispatch.ps1 自动读取）
[Environment]::SetEnvironmentVariable("PIRTEN_API_KEY", "<你的_PIRTEN_API_KEY>", "User")
```

### 5. 部署本地工具目录（可选，配合自动派单）
将 `pirten-tools/` 内容复制到 `$HOME\.pirten-tools\`，将 `bridge/` 内容复制到 `$HOME\.pirten-bridge\`。如需自定义敏感词（公司名、项目代号、内网域名），可将 `custom-terms.example.json` 复制为 `$HOME\.pirten-bridge\custom-terms.json`。

### 6. 启动使用或自动派单
- **交互模式**（在沙盒目录内直接开始正常编程任务，**不要**发 `ping` / `Say OK` 测活）：
  ```powershell
  Set-Location "$HOME\opencode-pirten-sandbox"
  opencode --standalone
  ```
  会话内用 `/models` 可在 `GPT-6.3 Astra` 和 `GPT-6.2 Sol` 间切换。
- **脚本自动派单**（自动过 `preflight.mjs` + `sanitize.mjs` 4 重硬门禁，任何一项不过直接阻断）：
  ```powershell
  & "$HOME\.pirten-bridge\dispatch.ps1" `
    -TaskDir "$HOME\opencode-pirten-sandbox\my-task" `
    -Session "<可选：续接原会话ID>" `
    -Prompt "<真实编程任务描述>"
  ```
  加 `-DryRun` 可仅做本地 4 重门禁测试，**不发送任何网络请求**。

---

## 运行自动化测试与自扫

```powershell
# pirten-tools（29 条红队与边界测试）
Push-Location .\pirten-tools; npm test; Pop-Location

# bridge（4 条脱敏与还原测试）
node --test .\bridge\test\sanitize.test.mjs

# 零泄露自扫（期望：PREFLIGHT_OK: 0 findings）
node .\pirten-tools\preflight.mjs scan .
```

---

## Pirten 合规与通过率守则

1. **严禁单轮测活**：新会话第一条消息直接开始真实编程任务，勿发 `ping` / `Say OK` / `你好`。
2. **保证轮次水位**：同一会话至少 **2 轮用户有效提问** + **15~78 轮助手/工具调用**；续接请传 `-Session <会话ID>` 留在原会话，别动不动开新会话。
3. **78~80 轮交接**：接近上限时先让模型收尾并写入项目根目录 `HANDOFF.md`，再开新会话续接。
4. **严禁误点「撤回」**：在 Pirten 后台，合格或待定会话一旦撤回会直接计入未通过并拉低通过率；仅在确认泄露敏感信息时使用。

## License

遵循仓库根目录 [LICENSE](../../LICENSE) 协议。
