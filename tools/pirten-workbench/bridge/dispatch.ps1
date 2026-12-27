param(
  [Parameter(Mandatory = $true)][string]$TaskDir,
  [Parameter(Mandatory = $true)][string]$Prompt,
  [string]$Model = "pirten/gpt-6.3-astra",
  [string]$Session = "",
  [switch]$Continue,
  [switch]$DryRun
)

$ErrorActionPreference = "Stop"
$OutputEncoding = [System.Text.Encoding]::UTF8

# 1. Enforce strict sandbox directory boundary
$SandboxRoot = [System.IO.Path]::GetFullPath((Join-Path $HOME "opencode-pirten-sandbox")).TrimEnd('\', '/')
$ResolvedTask = [System.IO.Path]::GetFullPath($TaskDir).TrimEnd('\', '/')

if (-not (Test-Path -LiteralPath $ResolvedTask -PathType Container)) {
  Write-Error "BLOCKED: TaskDir does not exist: $ResolvedTask"
  exit 1
}

$IsRoot = $ResolvedTask.Equals($SandboxRoot, [System.StringComparison]::OrdinalIgnoreCase)
$IsInside = $ResolvedTask.StartsWith("$SandboxRoot\", [System.StringComparison]::OrdinalIgnoreCase)
if (-not ($IsRoot -or $IsInside)) {
  Write-Error "BLOCKED: TaskDir must be inside sandbox ($SandboxRoot). Got: $ResolvedTask"
  exit 1
}

# 2. Block trivial single-turn probe prompts to protect Pirten pass-rate rules
$TrimmedPrompt = $Prompt.Trim()
if ($TrimmedPrompt.Length -lt 12 -or $TrimmedPrompt -match '^(ping|test|ok|say ok|hello|hi|你好|测试)$') {
  Write-Error "BLOCKED: Refusing trivial or single-turn probe prompt (provide a real coding task)."
  exit 1
}

# 3. Local hard-gate audit on task directory (fail-closed preflight + sanitize audit)
$Preflight = Join-Path $HOME ".pirten-tools\preflight.mjs"
$CustomWords = Join-Path $PSScriptRoot "custom-terms.json"
$PreflightArgs = @()
if (Test-Path -LiteralPath $CustomWords) {
  $PreflightArgs = @("--words", $CustomWords)
}
if (Test-Path -LiteralPath $Preflight) {
  & node $Preflight scan $ResolvedTask @PreflightArgs
  if ($LASTEXITCODE -ne 0) {
    Write-Error "BLOCKED: Fail-closed preflight directory scan failed. OpenCode was NOT invoked."
    exit 2
  }
}

$Sanitizer = Join-Path $PSScriptRoot "sanitize.mjs"
& node $Sanitizer audit $ResolvedTask
if ($LASTEXITCODE -ne 0) {
  Write-Error "BLOCKED: Local directory audit failed. OpenCode was NOT invoked."
  exit 2
}

# 4. Local hard-gate audit on prompt text (fail-closed preflight + sanitize audit)
if (Test-Path -LiteralPath $Preflight) {
  $Prompt | & node $Preflight text --stdin @PreflightArgs
  if ($LASTEXITCODE -ne 0) {
    Write-Error "BLOCKED: Fail-closed preflight prompt scan failed. OpenCode was NOT invoked."
    exit 2
  }
}

$Prompt | & node $Sanitizer audit-text --stdin
if ($LASTEXITCODE -ne 0) {
  Write-Error "BLOCKED: Local prompt audit failed. OpenCode was NOT invoked."
  exit 2
}

# 5. Dry-run stops strictly before any API call or OpenCode launch
if ($DryRun) {
  Write-Output "DRY_RUN_OK: fail-closed preflight + local audit passed (no network request sent)"
  exit 0
}

# 6. Load PIRTEN_API_KEY without printing or persisting it
if (-not $env:PIRTEN_API_KEY) {
  $UserKey = [Environment]::GetEnvironmentVariable("PIRTEN_API_KEY", "User")
  if ($UserKey) {
    [Environment]::SetEnvironmentVariable("PIRTEN_API_KEY", $UserKey, "Process")
  }
}
if (-not $env:PIRTEN_API_KEY) {
  Write-Error 'MISSING_KEY: Set PIRTEN_API_KEY first: [Environment]::SetEnvironmentVariable("PIRTEN_API_KEY", "<your-key>", "User")'
  exit 3
}

# 7. Dispatch real coding task via isolated standalone OpenCode
$ocArgs = @("run", "--standalone", "--auto", "--model", $Model)
if ($Session) {
  $ocArgs += @("-s", $Session)
} elseif ($Continue) {
  $ocArgs += @("-c")
}
$ocArgs += @($Prompt)

Push-Location $ResolvedTask
try {
  $null | & opencode @ocArgs
  $exitCode = $LASTEXITCODE
} finally {
  Pop-Location
}
Write-Output "[REMINDER] Please click Refresh in the Pirten dashboard to check status. Do NOT withdraw qualified/pending sessions unless a leak occurred."
Write-Output "[QUALITY]  Check turn metrics with: node `"$HOME\.pirten-tools\quality-check.mjs`" --user <n> --assistant <m> --tools <k> --task `"<summary>`" --record"
exit $exitCode
