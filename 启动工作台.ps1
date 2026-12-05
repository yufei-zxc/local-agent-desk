# agent-collab 工作台启动器
# 双击后：面板没跑就起来，已经在跑就不动它，然后打开浏览器。
# 原则：绝不杀掉已在跑的面板（可能正在派单）。

$ErrorActionPreference = 'Continue'
$root = 'C:\Users\Lenovo\.dsh\agent-collab'
$port = 7788
$url  = "http://127.0.0.1:$port"
$log  = Join-Path $root 'workbench-launch.log'

function Write-Log($msg) {
  $line = "[{0}] {1}" -f (Get-Date -Format 'MM-dd HH:mm:ss'), $msg
  Add-Content -LiteralPath $log -Value $line -Encoding UTF8
}

function Test-Panel {
  try {
    $r = Invoke-WebRequest -UseBasicParsing -Uri "$url/api/health" -TimeoutSec 3
    return ($r.StatusCode -eq 200)
  } catch { return $false }
}

function Resolve-Node {
  $stable = 'C:\Program Files\nodejs\node.exe'
  if (Test-Path -LiteralPath $stable) { return $stable }
  $cmd = Get-Command node -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  return $null
}

Write-Host ''
Write-Host '  ==========================================' -ForegroundColor DarkGray
Write-Host '   agent-collab 工作台' -ForegroundColor Cyan
Write-Host '  ==========================================' -ForegroundColor DarkGray
Write-Host ''

if (-not (Test-Path -LiteralPath $root)) {
  Write-Host "  [错误] 找不到项目目录：$root" -ForegroundColor Red
  Write-Log 'project root missing'
  Start-Sleep -Seconds 20
  exit 1
}

$wasRunning = Test-Panel

if ($wasRunning) {
  Write-Host '  [就绪] 面板已在运行，不动它。' -ForegroundColor Green
  Write-Log 'already live'
} else {
  $node = Resolve-Node
  if (-not $node) {
    Write-Host '  [错误] 找不到 node.exe（需要 v22 以上）' -ForegroundColor Red
    Write-Log 'node not found'
    Start-Sleep -Seconds 20
    exit 1
  }
  Write-Host "  正在启动面板（端口 $port）..." -ForegroundColor Gray
  Write-Host "  node: $node" -ForegroundColor DarkGray
  Start-Process -FilePath $node -ArgumentList 'src/cli.mjs', 'panel', '--port', "$port" `
    -WorkingDirectory $root -WindowStyle Hidden
  Write-Log "launch port=$port node=$node"

  $ok = $false
  for ($i = 1; $i -le 15; $i++) {
    Start-Sleep -Seconds 2
    if (Test-Panel) { $ok = $true; break }
  }
  if (-not $ok) {
    Write-Host ''
    Write-Host '  [失败] 等了 30 秒面板没起来。' -ForegroundColor Red
    Write-Host "         日志：$log" -ForegroundColor DarkGray
    Write-Host "         手动排查：在 $root 里跑 node src/cli.mjs panel --port $port" -ForegroundColor DarkGray
    Write-Log 'panel never came up'
    Start-Sleep -Seconds 25
    exit 1
  }
  Write-Host "  [成功] 面板已就绪（~$($i * 2) 秒）" -ForegroundColor Green
  Write-Log "panel live after ~$($i * 2)s"
}

# GUI 成员状态：只读探活，不改任何东西
Write-Host ''
Write-Host '  桌面成员状态：' -ForegroundColor Gray
try {
  $drivers = (Invoke-WebRequest -UseBasicParsing -Uri "$url/api/drivers" -TimeoutSec 25).Content | ConvertFrom-Json
  foreach ($d in $drivers.drivers) {
    if ($d.kind -eq 'mock') { continue }
    if ($d.ok) {
      Write-Host ("    {0,-14} 可用" -f $d.id) -ForegroundColor Green
    } else {
      Write-Host ("    {0,-14} 不可用" -f $d.id) -ForegroundColor Yellow
    }
  }
  $wb = $drivers.drivers | Where-Object { $_.id -eq 'workbuddy-ui' }
  if ($wb -and -not $wb.ok) {
    Write-Host ''
    Write-Host '  提示：WorkBuddy 没开调试端口。要派活给它，' -ForegroundColor Yellow
    Write-Host '        先双击桌面的「启动 WorkBuddy」。' -ForegroundColor Yellow
  }
} catch {
  Write-Host '    （探活超时，不影响打开页面）' -ForegroundColor DarkGray
}

Write-Host ''
Write-Host "  正在打开 $url" -ForegroundColor Cyan
Start-Process $url
Write-Log 'browser opened'
Start-Sleep -Seconds 6
exit 0