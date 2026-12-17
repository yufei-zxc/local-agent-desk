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

param([switch]$Restart, [switch]$NoBrowser, [switch]$WriteUrl)

$ErrorActionPreference = 'Continue'
$root     = 'C:\Users\Lenovo\.dsh\agent-collab'
$basePort = 7788
$log      = Join-Path $root 'workbench-launch.log'

function Write-Log($msg) {
  $line = "[{0}] {1}" -f (Get-Date -Format 'MM-dd HH:mm:ss'), $msg
  Add-Content -LiteralPath $log -Value $line -Encoding UTF8
}

# ---- 2026-12-08 修复「双击后看不到窗口」（第二版）----
# 第一版是在本脚本里用 ShellExecuteW 开页 + 按标题枚举隐藏窗口再拉出来。WorkBuddy 审查
# （sessions\20261208093629565-代码审查-1740\artifacts\task-1.md）指出它有四个高危：
#   · reveal 只等 1.8 秒，而实测窗口 9 秒才出现 —— 匹配不到就静默 exit 0；
#   · 按子串 agent-collab 匹配会误伤资源管理器/编辑器窗口，命中「可见」窗口时还会让修复直接 return；
#   · $opened = ShellOpen -gt 32 判据在本机已实证误判（opened=False 与 reveal 成功同秒并存）；
#   · 判失败时补开第二个窗口，而 Start-Process 正是继承隐藏标记的那条老路。
#
# 根治思路：把「隐藏启动」和「开页」彻底解耦。本脚本不再开页，只把 URL 写出来；
# 由 启动工作台.vbs 负责开页 —— wscript 是 GUI 宿主，不受 SW_HIDE 继承链影响。
# 代理实测（20:20）：wscript 以最小化样式启动（复刻 .lnk 的 WindowStyle=7）后
# sh.Run "charmap.exe", 1, False，冷启动的子窗口 IsWindowVisible=True —— 继承链确实在 .vbs 这层断掉。
$script:UrlFile = Join-Path $root 'workbench-url.txt'

# ---- 2026-12-17：双击并发保护 ----
# 用户连点桌面图标时，多个 VBS/ps1 同时进入「停旧面板 → 起新面板」，
# 会互相抢端口、互删 url 文件，甚至起出 7788+7789 两个面板（实测 20:51）。
# 用命名互斥量把启动器串行化：第一个正常执行重启；后续并发者等它结束后
# 不再重复重启，只负责确认面板在线并打开页面。
$script:IsDuplicateLaunch = $false
$script:LauncherMutex = New-Object System.Threading.Mutex($false, 'AgentCollabWorkbenchLauncher')
$script:GotMutex = $false
try { $script:GotMutex = $script:LauncherMutex.WaitOne(0) } catch { $script:GotMutex = $true }
if (-not $script:GotMutex) {
  Write-Log 'launcher duplicate: waiting for active launcher'
  try { $script:GotMutex = $script:LauncherMutex.WaitOne(45000) } catch { $script:GotMutex = $true }
  if (-not $script:GotMutex) {
    Write-Log 'launcher duplicate: wait timeout'
    exit 1
  }
  $script:IsDuplicateLaunch = $true
  Write-Log 'launcher duplicate: acquired, skip restart'
}
# 拿到锁后清掉上一次的地址：重启失败时 VBS 不会误开旧页面。
try { if (Test-Path -LiteralPath $script:UrlFile) { Remove-Item -LiteralPath $script:UrlFile -Force -ErrorAction SilentlyContinue } } catch { }

function Write-UrlFile([string]$Url) {
  try {
    # 不带 BOM：.vbs 用 OpenTextFile 按 ANSI 读，带 BOM 会把 URL 前面粘上三个怪字符。
    [System.IO.File]::WriteAllText($script:UrlFile, $Url, (New-Object System.Text.UTF8Encoding($false)))
    Write-Log "url written $Url"
    return $true
  } catch {
    Write-Log "url write failed: $($_.Exception.Message)"
    return $false
  }
}

# 扫 base..base+9，认「有 lock 字段」这个面板指纹，避免把别的服务当成面板。
# -Confirm：判定「已在跑」时用。taskkill 是异步的，进程正在终止时端口仍可能应答一次。
#   复审 Q6 实测：固定睡 1.5 秒既消不掉竞态，还会把「只是探测偶发超时的健康面板」
#   误判成死 → 返回 null → 起第二个面板，违背本脚本的硬约束。
#   改为「PID 存活校验 + 同端口重试」：
#     · PID 已消失 → 端口是将死进程占的，换下一个端口；
#     · PID 还在但探测失败 → 重试同一端口；只要进程活着就认它，绝不另起实例。
# 先看端口通不通（200ms 内定生死），再发 HTTP。
# 不加这一步时，扫空端口每个要等满 IWR 的 2 秒超时，冷启动光扫端口就要 20 秒。
function Test-PortOpen([int]$Port) {
  $c = New-Object System.Net.Sockets.TcpClient
  try {
    $iar = $c.BeginConnect('127.0.0.1', $Port, $null, $null)
    if (-not $iar.AsyncWaitHandle.WaitOne(200)) { return $false }
    $c.EndConnect($iar)
    return $true
  } catch { return $false } finally { $c.Close() }
}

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
    if (-not (Test-PortOpen $p)) { continue }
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
    foreach ($wait in @(600, 400, 600)) {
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

function Stop-PanelForRestart {
  $stopped = 0
  for ($p = $basePort; $p -lt ($basePort + 10); $p++) {
    if (-not (Test-PortOpen $p)) { continue }
    $h = Get-PanelHealth $p
    if (-not $h) { continue }
    $procId = 0
    if ($h.PSObject.Properties['pid'] -and $h.pid) { [void][int]::TryParse([string]$h.pid, [ref]$procId) }
    if ($procId -le 0) { continue }
    $cmd = ''
    try { $cmd = [string](Get-CimInstance Win32_Process -Filter "ProcessId=$procId" -ErrorAction SilentlyContinue).CommandLine } catch { }
    if ($cmd -notmatch 'cli\.mjs' -or $cmd -notmatch 'panel') {
      Write-Host "  [跳过] 端口 $p 的进程 $procId 不像工作台面板，不结束：$cmd" -ForegroundColor Yellow
      Write-Log "restart skip non-panel port=$p pid=$procId"
      continue
    }
    try {
      Stop-Process -Id $procId -Force -ErrorAction Stop
      $stopped++
      Write-Host "  已结束旧面板（端口 $p，pid $procId）" -ForegroundColor Gray
      Write-Log "restart stop pid=$procId port=$p"
    } catch {
      Write-Host "  [错误] 结束旧面板失败 pid=$procId：$($_.Exception.Message)" -ForegroundColor Red
      Write-Log "restart stop failed pid=$procId err=$($_.Exception.Message)"
    }
    $waited = 0
    while ((Test-PortOpen $p) -and $waited -lt 20) { Start-Sleep -Milliseconds 250; $waited++ }
  }
  return $stopped
}

# ⚠️ 2026-12-08 修：这行原来裸调 Clear-Host。在没有控制台句柄的环境里（WMI 起的隐藏进程、
#    看护器用 -File 调用、任何无窗口宿主）它会抛
#      Exception setting "CursorPosition": "句柄无效。"
#    并且是**语句终止级**错误：脚本当场中断，后面的扫端口、起面板、写日志一条都不执行 ——
#    表现就是「看护器明明在跑，面板却永远拉不起来」，日志里也没有任何记录。
#    清屏纯粹是给人看的，失败就跳过，绝不能让它挡住拉起。
try { Clear-Host } catch { }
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

if ($Restart -and -not $script:IsDuplicateLaunch) {
  Write-Host ''
  Write-Host '  重启模式：先结束已在跑的面板，再起新进程…' -ForegroundColor Gray
  $stopped = Stop-PanelForRestart
  Write-Log "restart requested stopped=$stopped"
  $still = Find-PanelPort -Confirm
  if ($still) {
    Write-Host "  [失败] 端口 $still 仍有面板在跑，重启未完成（未另启新实例）。" -ForegroundColor Red
    Write-Log "restart aborted port=$still still alive"
    exit 1
  }
} elseif ($Restart -and $script:IsDuplicateLaunch) {
  Write-Log 'restart skipped for duplicate launcher'
}

$port = Find-PanelPort -Confirm
Write-Host ''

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

  # 无窗口 + 脱离进程树：交给 sessions/spawn-panel.mjs 用 node 的 spawn(windowsHide) 起。
  # 为什么不继续用 WMI Win32_Process.Create（2026-12-08 17:00 取证）：
  #   WMI 创建的控制台进程会分配一个新控制台，这台机器默认终端是 Windows Terminal，
  #   于是每次启动都在桌面上弹一个 WT 窗口。实测带窗口的探针 10 分钟内随
  #   WindowsTerminal 进程一起消失，同一时段 windowsHide 的探针原地存活 —— 那个窗口
  #   一关，面板就被连带终止，不留崩溃记录、不留事件日志。这正是「工作台自己没了」的成因。
  $spawner  = Join-Path $root 'sessions\spawn-panel.mjs'
  $panelLog = Join-Path $root 'sessions\panel.log'
  $launchedPid = 0
  try {
    $out = (& $node $spawner $node (Join-Path $root 'src\cli.mjs') $root $basePort $panelLog 2>&1) | Out-String
    $code = $LASTEXITCODE
    [void][int]::TryParse($out.Trim(), [ref]$launchedPid)
    if ($code -ne 0 -or $launchedPid -le 0) {
      Write-Host "  [错误] 启动失败（退出码 $code）：$($out.Trim())" -ForegroundColor Red
      Write-Log "spawn failed exit=$code out=$($out.Trim())"
      Start-Sleep -Seconds 25
      exit 1
    }
    Write-Log "launch (no-window) pid=$launchedPid node=$node"
  } catch {
    Write-Host "  [错误] 无法启动：$($_.Exception.Message)" -ForegroundColor Red
    Write-Log "spawn threw: $($_.Exception.Message)"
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

# 2026-12-08 20:00 修「一直看不到启动动效」：
# 原来打开的是固定地址 http://127.0.0.1:7788，而浏览器里早开着这个页 ——
# ShellExecute 只是把已有标签页拉到前面，页面根本不重载，动效只在加载时播一次，所以永远看不到。
# 改成带一次性查询参数：URL 变了，浏览器必须导航，页面重载，动效才会播。
# 面板是静态页，多余的 ?boot= 参数不参与任何逻辑，不影响功能。
$openUrl = "$url/?boot=$([DateTimeOffset]::Now.ToUnixTimeMilliseconds())"

# 先把地址给出来、该开的页开掉：探活慢不该拖住「能不能用」这件事
Write-Host ''
if ($WriteUrl) {
  # 由 .vbs 开页（推荐路径）。本脚本被 SW_HIDE 拉起，自己开页会继承隐藏标记，
  # 所以只把地址落盘，交给 GUI 宿主的 wscript 去开。
  Write-Host "  面板地址 $openUrl（交给 .vbs 开页）" -ForegroundColor Cyan
  if (-not (Write-UrlFile $openUrl)) { exit 1 }
} elseif ($NoBrowser) {
  Write-Host "  面板地址 $url（本次按 -NoBrowser 跳过开页）" -ForegroundColor Cyan
  Write-Log "browser skipped (-NoBrowser) $url"
} else {
  # 直接跑本脚本 / 启动工作台.cmd 时走这里：此时控制台是可见的，不会继承隐藏标记。
  Write-Host "  正在打开 $openUrl" -ForegroundColor Cyan
  Start-Process $openUrl
  Write-Log "browser opened $openUrl (direct)"
}

# GUI 成员状态：只读探活，不改任何东西；最多等 3 秒，超时就跳过
Write-Host ''
Write-Host '  桌面成员状态（只读探活，最多 3 秒）：' -ForegroundColor Gray
try {
  $drivers = (Invoke-WebRequest -UseBasicParsing -Uri "$url/api/drivers" -TimeoutSec 3).Content | ConvertFrom-Json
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
  Write-Host '    （探活超时，不影响使用；面板页里有同样的成员状态）' -ForegroundColor DarkGray
}

Write-Host ''
Write-Host '  面板在后台无窗口运行：没有黑窗口可误关，关浏览器不影响它。' -ForegroundColor DarkGray
Start-Sleep -Seconds 1
try { $script:LauncherMutex.ReleaseMutex() } catch { }
exit 0