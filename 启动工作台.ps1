# agent-collab 工作台启动器
# 双击后：面板没跑就起来，已经在跑就不动它，然后打开浏览器。
#
# 两条硬约束（都是实测踩出来的）：
# 1) 面板绑不上 7788 会自动顺延到 7789..7797（src/cli.mjs startPanel），
#    所以不能把 7788 写死 —— 必须扫端口找真实监听位置，否则会误报失败、
#    或者在已有面板跑在 7789 时再起一个重复面板。
# 2) 用 Start-Process 从「豆包内的 shell」起的 node，是豆包进程树的后代，
#    用户退出豆包时会被一起带走（实测：23:33:50 起的面板，在 23:43 退出豆包后
#    进程全无，WorkBuddy 同样被带走）。改用 WMI Win32_Process.Create，
#    父进程是 WmiPrvSE，脱离豆包生命周期，退出豆包也照常跑。
#
# 原则：绝不杀掉已在跑的面板（可能正在派单）。
#
# 3) 开页是有副作用的：原来结尾无条件 Start-Process $url，于是「面板早就在跑、
#    只是被再调用一次」也会多开一个网页。自动化里反复重启就会攒出一堆标签页。
#    现在加 -NoBrowser：脚本化调用一律带上，双击（不带参数）行为不变，照常开页。

param([switch]$NoBrowser)

$ErrorActionPreference = 'Continue'
$root     = 'C:\Users\Lenovo\.dsh\agent-collab'
$basePort = 7788
$log      = Join-Path $root 'workbench-launch.log'

function Write-Log($msg) {
  $line = "[{0}] {1}" -f (Get-Date -Format 'MM-dd HH:mm:ss'), $msg
  Add-Content -LiteralPath $log -Value $line -Encoding UTF8
}

# 扫 base..base+9，认「有 lock 字段」这个面板指纹，避免把别的服务当成面板。
# -Confirm：判定「已在跑」时用。taskkill 是异步的，进程正在终止时端口仍可能应答一次。
#   复审 Q6 实测：固定睡 1.5 秒既消不掉竞态，还会把「只是探测偶发超时的健康面板」
#   误判成死 → 返回 null → 起第二个面板，违背本脚本的硬约束。
#   改为「PID 存活校验 + 同端口重试」：
#     · PID 已消失 → 端口是将死进程占的，换下一个端口；
#     · PID 还在但探测失败 → 重试同一端口；只要进程活着就认它，绝不另起实例。
function Get-PanelHealth([int]$Port) {
  try {
    $r = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$Port/api/health" -TimeoutSec 2
    if ($r.StatusCode -ne 200) { return $null }
    $j = $r.Content | ConvertFrom-Json
    if ($null -eq $j.PSObject.Properties['lock']) { return $null }
    return $j
  } catch { return $null }
}

function Test-PanelAlive($Health) {
  if (-not $Health) { return $false }
  $pidProp = $Health.PSObject.Properties['pid']
  if ($null -eq $pidProp -or -not $pidProp.Value) { return $true }  # 老面板不报 pid，退回端口指纹
  return [bool](Get-Process -Id ([int]$pidProp.Value) -ErrorAction SilentlyContinue)
}

$script:PanelSuspect = $null

function Find-PanelPort {
  param([switch]$Confirm, [switch]$Alive, [int]$ExpectedPid = 0)
  for ($p = $basePort; $p -lt ($basePort + 10); $p++) {
    $h = Get-PanelHealth $p
    if (-not $h) { continue }
    # -Alive：启动轮询用。不加等待，但要求应答进程确实还活着，
    # 否则会咬住一个正在退出的旧进程、误报「起来了」（复审 Q6 窗口 C）。
    if ($Alive -and -not (Test-PanelAlive $h)) { continue }
    # 收敛复审 R5：轮询阶段核对「应答的 pid」与「本次 WMI 起的 pid」，
    # 不一致说明咬住了同端口上别的进程，至少留告警，不静默当成就绪。
    if ($ExpectedPid -and $h.pid -and ([int]$h.pid -ne $ExpectedPid)) {
      Write-Host "  [警告] 端口 $p 应答 pid=$($h.pid)，与本次启动 pid=$ExpectedPid 不一致" -ForegroundColor Yellow
      Write-Log "poll pid mismatch port=$p got=$($h.pid) want=$ExpectedPid"
    }
    if (-not $Confirm) { return $p }
    $alive = $false
    $healthy = $false
    foreach ($wait in @(1500, 1000, 2000)) {
      Start-Sleep -Milliseconds $wait
      if (-not (Test-PanelAlive $h)) { $alive = $false; break }
      $alive = $true
      if (Get-PanelHealth $p) { $healthy = $true; break }
    }
    if ($alive -and $healthy) { return $p }
    if ($alive) {
      # PID 还在但三次健康探测全失败：进程存活 ≠ 事件循环可用（收敛复审 R5 实测）。
      # 仍返回该端口以杜绝双实例，但必须明说它可能是卡死的，不能报「就绪」。
      $script:PanelSuspect = $p
      Write-Host "  [警告] 端口 $p 的进程还在，但健康探测连续失败，面板可能已卡死。" -ForegroundColor Yellow
      Write-Host "         为避免起第二个实例，这里不另启面板；请手动检查或结束该进程后重试。" -ForegroundColor Yellow
      Write-Log "panel suspect port=$p pid=$($h.pid) alive-but-unhealthy"
      return $p
    }
  }
  return $null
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

$port = Find-PanelPort -Confirm

if ($port) {
  Write-Host "  [就绪] 面板已在运行（端口 $port），不动它。" -ForegroundColor Green
  Write-Log "already live port=$port"
} else {
  $node = Resolve-Node
  if (-not $node) {
    Write-Host '  [错误] 找不到 node.exe（需要 v22 以上）' -ForegroundColor Red
    Write-Log 'node not found'
    Start-Sleep -Seconds 20
    exit 1
  }
  Write-Host "  正在启动面板（首选端口 $basePort）..." -ForegroundColor Gray
  Write-Host "  node: $node" -ForegroundColor DarkGray

  # 脱离本脚本进程树：父进程变成 WmiPrvSE，脚本退出后 node 继续跑
  $cmdline = '"{0}" "{1}\src\cli.mjs" panel --port {2}' -f $node, $root, $basePort
  try {
    $res = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{
      CommandLine      = $cmdline
      CurrentDirectory = $root
    }
    if ($res.ReturnValue -ne 0) {
      Write-Host "  [错误] 启动失败，WMI 返回码 $($res.ReturnValue)" -ForegroundColor Red
      Write-Log "wmi create failed rc=$($res.ReturnValue)"
      Start-Sleep -Seconds 25
      exit 1
    }
    $launchedPid = [int]$res.ProcessId
    Write-Log "launch (detached) pid=$($res.ProcessId) node=$node"
  } catch {
    Write-Host "  [错误] 无法启动：$($_.Exception.Message)" -ForegroundColor Red
    Write-Log "wmi create threw: $($_.Exception.Message)"
    Start-Sleep -Seconds 25
    exit 1
  }

  for ($i = 1; $i -le 15; $i++) {
    Start-Sleep -Seconds 2
    $port = Find-PanelPort -Alive -ExpectedPid $launchedPid
    if ($port) { break }
  }
  if (-not $port) {
    Write-Host ''
    Write-Host '  [失败] 等了 30 秒面板没起来。' -ForegroundColor Red
    Write-Host "         日志：$log" -ForegroundColor DarkGray
    Write-Host "         手动排查：在 $root 里跑 node src/cli.mjs panel" -ForegroundColor DarkGray
    Write-Log 'panel never came up'
    Start-Sleep -Seconds 25
    exit 1
  }
  Write-Host "  [成功] 面板已就绪（端口 $port，~$($i * 2) 秒）" -ForegroundColor Green
  Write-Log "panel live port=$port after ~$($i * 2)s"
}

$url = "http://127.0.0.1:$port"

# GUI 成员状态：只读探活，不改任何东西
Write-Host ''
Write-Host '  桌面成员状态：' -ForegroundColor Gray
try {
  $drivers = (Invoke-WebRequest -UseBasicParsing -Uri "$url/api/drivers" -TimeoutSec 25).Content | ConvertFrom-Json
  foreach ($d in $drivers.drivers) {
    if ($d.kind -eq 'mock') { continue }
    if ($d.ok) { Write-Host ("    {0,-14} 可用"   -f $d.id) -ForegroundColor Green }
    else       { Write-Host ("    {0,-14} 不可用" -f $d.id) -ForegroundColor Yellow }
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
if ($NoBrowser) {
  Write-Host "  面板地址 $url（本次按 -NoBrowser 跳过开页）" -ForegroundColor Cyan
  Write-Log "browser skipped (-NoBrowser) $url"
} else {
  Write-Host "  正在打开 $url" -ForegroundColor Cyan
  Start-Process $url
  Write-Log "browser opened $url"
}
Write-Host '  那个 node 黑窗口就是面板本体，关掉它面板就停了。' -ForegroundColor DarkGray
Start-Sleep -Seconds 6
exit 0