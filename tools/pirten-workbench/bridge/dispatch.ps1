param(
  [Parameter(Mandatory = $true)][string]$TaskDir,
  [Parameter(Mandatory = $true)][string]$Prompt,
  [string]$Model = "pirten/gpt-6.3-astra",
  [string]$Session = "",
  [switch]$Continue,
  [switch]$DryRun,
  [switch]$VerifyEnv
)

$ErrorActionPreference = "Stop"

function Format-NativeArg {
  param([AllowEmptyString()][string]$Value)

  if ($Value.IndexOf([char]0) -ge 0) { throw "Native arguments cannot contain NUL." }
  # Windows CRT: double backslashes before a quote (including the closing
  # quote), then escape each literal quote. Always quote even an empty arg.
  $escaped = $Value -replace '(\\+)(?="|\z)', '$1$1'
  return '"' + $escaped.Replace('"', '\"') + '"'
}

function Clear-SensitiveChildEnv {
  param([System.Diagnostics.ProcessStartInfo]$StartInfo)

  $keysToRemove = @()
  foreach ($key in $StartInfo.EnvironmentVariables.Keys) {
    $name = [string]$key
    if ($name -ieq "PIRTEN_API_KEY") { continue }
    if ($name -match '(?i)(KEY|TOKEN|SECRET|COOKIE|PASS|AUTH)') {
      $keysToRemove += $name
    }
  }
  foreach ($name in $keysToRemove) {
    $StartInfo.EnvironmentVariables.Remove($name)
  }
}

function Invoke-NativeProcess {
  param(
    [string]$FileName,
    [string[]]$ArgumentList,
    [string]$WorkingDirectory,
    [switch]$ScrubSensitiveEnv,
    [hashtable]$ExtraEnv = @{}
  )

  $info = [System.Diagnostics.ProcessStartInfo]::new()
  $info.FileName = $FileName
  $info.WorkingDirectory = $WorkingDirectory
  $info.UseShellExecute = $false
  $info.RedirectStandardInput = $true
  $info.Arguments = @(foreach ($arg in $ArgumentList) { Format-NativeArg -Value $arg }) -join ' '

  if ($ScrubSensitiveEnv) {
    Clear-SensitiveChildEnv -StartInfo $info
  }
  foreach ($entry in $ExtraEnv.GetEnumerator()) {
    $info.EnvironmentVariables[[string]$entry.Key] = [string]$entry.Value
  }

  # .NET Framework creates an auto-flushing writer using Console.InputEncoding.
  # Suppress its preamble during Start so that even the first read sees EOF.
  $utf8 = [System.Text.UTF8Encoding]::new($false)
  $savedEncoding = $null
  try {
    if ($info.PSObject.Properties['StandardInputEncoding']) {
      $info.StandardInputEncoding = $utf8
    } elseif ([Console]::InputEncoding.GetPreamble().Length) {
      $savedEncoding = [Console]::InputEncoding
      [Console]::InputEncoding = $utf8
    }
    $proc = [System.Diagnostics.Process]::Start($info)
  } finally {
    if ($savedEncoding) { [Console]::InputEncoding = $savedEncoding }
  }
  try {
    $proc.StandardInput.Close()
    $proc.WaitForExit()
    return $proc.ExitCode
  } finally {
    $proc.Dispose()
  }
}

# 1. Enforce strict sandbox directory boundary
$SandboxRoot = [System.IO.Path]::GetFullPath((Join-Path $HOME "opencode-pirten-sandbox")).TrimEnd('\', '/')
$ResolvedTask = [System.IO.Path]::GetFullPath($TaskDir).TrimEnd('\', '/')

if (-not (Test-Path -LiteralPath $ResolvedTask -PathType Container)) {
  Write-Error "BLOCKED: TaskDir does not exist."
  exit 1
}

$IsRoot = $ResolvedTask.Equals($SandboxRoot, [System.StringComparison]::OrdinalIgnoreCase)
$IsInside = $ResolvedTask.StartsWith("$SandboxRoot\", [System.StringComparison]::OrdinalIgnoreCase)
if (-not ($IsRoot -or $IsInside)) {
  Write-Error "BLOCKED: TaskDir must be inside the sandbox."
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
$savedOutputEncoding = $OutputEncoding
try {
  $OutputEncoding = [System.Text.UTF8Encoding]::new($false)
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
} finally {
  $OutputEncoding = $savedOutputEncoding
}

# 5. Dry-run stops strictly before any API call or OpenCode launch
if ($DryRun) {
  Write-Output "DRY_RUN_OK: fail-closed preflight + local audit passed (no network request sent)"
  exit 0
}

# 5b. Offline env-scrubbing verification (prints variable names only, zero network calls)
if ($VerifyEnv) {
  $nodeExe = (Get-Command node -CommandType Application | Select-Object -First 1).Path
  $checkCode = 'const names=Object.keys(process.env).filter(k=>/(KEY|TOKEN|SECRET|COOKIE|PASS|AUTH)/i.test(k)).sort();console.log("CHILD_SENSITIVE_ENV_NAMES="+names.join(","));'
  $verifyExit = Invoke-NativeProcess -FileName $nodeExe -ArgumentList @("-e", $checkCode) -WorkingDirectory $ResolvedTask -ScrubSensitiveEnv
  exit $verifyExit
}

# 6. Resolve only a native executable before loading the key.
$executable = Get-Command opencode -CommandType Application -ErrorAction Ignore |
  Where-Object { $_.Path -and [System.IO.Path]::GetExtension($_.Path) -ieq ".exe" } |
  Select-Object -First 1
if (-not $executable) {
  [Console]::Error.WriteLine("MISSING_EXECUTABLE: Add the directory containing opencode.exe to PATH.")
  exit 1
}

# Load PIRTEN_API_KEY without printing or persisting it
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

# 7. Start ephemeral loopback redacting proxy (blocks secrets & anonymizes paths on EVERY request/tool output)
$ProxyScript = Join-Path $PSScriptRoot "redacting-proxy.mjs"
$nodeExe = (Get-Command node -CommandType Application | Select-Object -First 1).Path
$readyFile = Join-Path ([System.IO.Path]::GetTempPath()) ("pirten-proxy-" + [guid]::NewGuid().ToString("N") + ".url")
$proxyProc = $null
$exitCode = 1

try {
  $proxyInfo = [System.Diagnostics.ProcessStartInfo]::new()
  $proxyInfo.FileName = $nodeExe
  $proxyInfo.UseShellExecute = $false
  $proxyInfo.CreateNoWindow = $true
  $proxyArgs = @($ProxyScript, "--port", "0", "--upstream", "https://api.pirten.com", "--ready-file", $readyFile)
  if (Test-Path -LiteralPath $CustomWords) {
    $proxyArgs += @("--words", $CustomWords)
  }
  $proxyInfo.Arguments = @(foreach ($arg in $proxyArgs) { Format-NativeArg -Value $arg }) -join ' '
  $proxyProc = [System.Diagnostics.Process]::Start($proxyInfo)

  $proxyUrl = ""
  $deadline = (Get-Date).AddSeconds(5)
  while ((Get-Date) -lt $deadline) {
    if ($proxyProc.HasExited) { throw "Proxy exited prematurely." }
    if (Test-Path -LiteralPath $readyFile) {
      $candidate = (Get-Content -LiteralPath $readyFile -Raw -Encoding utf8).Trim()
      if ($candidate -match '^http://127\.0\.0\.1:\d+$') {
        $proxyUrl = $candidate
        break
      }
    }
    Start-Sleep -Milliseconds 50
  }
  if (-not $proxyUrl) { throw "Proxy did not become ready within 5s." }

  $configOverride = (@{
    providers = @{
      pirten = @{
        settings = @{
          baseURL = "$proxyUrl/v1"
        }
      }
    }
  } | ConvertTo-Json -Compress -Depth 5)

  # 8. Dispatch real coding task via isolated standalone OpenCode (scrubbed env + loopback proxy)
  $ocArgs = @("run", "--standalone", "--auto", "--model", $Model)
  if ($Session) {
    $ocArgs += @("-s", $Session)
  } elseif ($Continue) {
    $ocArgs += @("-c")
  }
  $ocArgs += @("--", $Prompt)

  $exitCode = Invoke-NativeProcess `
    -FileName $executable.Path `
    -ArgumentList $ocArgs `
    -WorkingDirectory $ResolvedTask `
    -ScrubSensitiveEnv `
    -ExtraEnv @{ OPENCODE_CONFIG_CONTENT = $configOverride }
} catch {
  [Console]::Error.WriteLine("DISPATCH_FAILED: Could not run redacting proxy or opencode.exe. Check the executable, task directory and arguments.")
  exit 1
} finally {
  if ($proxyProc -and -not $proxyProc.HasExited) {
    try { $proxyProc.Kill() } catch {}
    try { $proxyProc.WaitForExit(1000) | Out-Null } catch {}
  }
  if ($proxyProc) { $proxyProc.Dispose() }
  if (Test-Path -LiteralPath $readyFile) {
    Remove-Item -LiteralPath $readyFile -Force -ErrorAction SilentlyContinue
  }
}
Write-Output "[REMINDER] Please click Refresh in the Pirten dashboard to check status. Do NOT withdraw qualified/pending sessions unless a leak occurred."
Write-Output '[QUALITY]  Check turn metrics with: node "$HOME\.pirten-tools\quality-check.mjs" --user <n> --assistant <m> --tools <k> --task "<summary>" --record'
exit $exitCode
