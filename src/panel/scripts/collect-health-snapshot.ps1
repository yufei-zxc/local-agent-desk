#requires -Version 5.1
<#
.SYNOPSIS
    只读采集本地体检摘要。可选输入必须显式指定；仅 -OutFile 可以新建文件。
.EXAMPLE
    .\scripts\collect-health-snapshot.ps1 -OutFile .\health-snapshot.json
#>
[CmdletBinding()]
param(
    [string] $ClientSettingsPath,
    [string] $SharedMemoryPath,
    [string] $SyncLogPath,
    [string] $RoomPokeStatePath,
    [string] $OutFile
)

Set-StrictMode -Version 3.0
$ErrorActionPreference = 'Stop'
$culture = [Globalization.CultureInfo]::InvariantCulture
$now = [DateTime]::Now
$today = $now.ToString('yyyy-MM-dd', $culture)

function Format-Instant([DateTime] $Value) {
    $Value.ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fffZ', $culture)
}

function Get-LocalPath([string] $Path) {
    # 使用文件系统字面路径，不展开通配符、网络路径或其他 PowerShell 提供程序。
    $full = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Path)
    if ($full -notmatch '^[a-z]:\\[^:]+$' -or [IO.DriveInfo]::new($full.Substring(0, 3)).DriveType -eq 'Network') {
        throw '请指定本地文件路径。'
    }
    return $full
}

function Read-AllowedFields([string] $Path, [string[]] $Names) {
    # 用 .NET 自带的流式 JSON 读取器跳过非白名单字段和嵌套对象，不反序列化整份配置。
    if ($PSVersionTable.PSVersion.Major -le 5) { Add-Type -AssemblyName System.Runtime.Serialization }
    $stream = [IO.File]::OpenRead((Get-LocalPath $Path))
    $reader = $null
    try {
        if ($stream.ReadByte() -ne 0xEF -or $stream.ReadByte() -ne 0xBB -or $stream.ReadByte() -ne 0xBF) {
            $stream.Position = 0
        }
        $reader = [Runtime.Serialization.Json.JsonReaderWriterFactory]::CreateJsonReader(
            $stream, [Xml.XmlDictionaryReaderQuotas]::new())
        [void] $reader.MoveToContent()
        if ($reader.GetAttribute('type') -ne 'object') { return @{} }
        $fields = @{}
        [void] $reader.Read()
        while ($reader.NodeType -eq 'Element' -and $reader.Depth -eq 1) {
            $key = $reader.LocalName
            if ($key -cin $Names -and $reader.GetAttribute('type') -in 'string', 'number', 'boolean') {
                $fields[$key] = $reader.ReadElementContentAsString().Trim()
            } else {
                $reader.Skip()
            }
        }
        return $fields
    } finally {
        if ($null -ne $reader) { $reader.Close() }
        $stream.Dispose()
    }
}

function Convert-Count([string] $Value) {
    if ($Value -cmatch '^[0-9]{1,16}$' -and [long] $Value -le 9007199254740991) { return [long] $Value }
}

function Read-SyncRecord([string] $Line) {
    if ($Line -notmatch '^\s*\[(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d)\]\s+SyncAntigravityMemory\s+(.+)$') { return }
    $stamp = $Matches[1]
    $data = $Matches[2]
    $instant = [DateTime]::MinValue
    if (-not [DateTime]::TryParseExact($stamp, 'yyyy-MM-dd HH:mm:ss', $culture,
            [Globalization.DateTimeStyles]::AssumeLocal, [ref] $instant)) { return }
    if ($data -match '\]\s+SyncAntigravityMemory\s') { return }
    # 原始错误可能包含路径或其他私密信息，只保留是否存在错误。
    $parts = $data -split '\s+(?:lastSyncError|error)=', 2
    $fields = @{}
    foreach ($token in ($parts[0] -split '\s+')) {
        if ($token -match '^(ok|robocopyExit|hotLines)=(.*)$') {
            if ($fields.ContainsKey($Matches[1])) { return }
            $fields[$Matches[1]] = $Matches[2]
        }
    }
    $exitCode = Convert-Count $fields['robocopyExit']
    $lines = Convert-Count $fields['hotLines']
    if ($fields['ok'] -notin 'True', 'False' -or $null -eq $exitCode -or $null -eq $lines) { return }
    $record = @{
        lastSyncAt = Format-Instant $instant
        lastSyncOk = $fields['ok'] -eq 'True'
        robocopyExit = $exitCode
        hotLines = $lines
    }
    if ($parts.Length -gt 1 -and $parts[1].Trim()) { $record.lastSyncError = '同步日志报告错误' }
    return $record
}

$vpn = [ordered]@{ crashes24h = 0; mode = 'unknown'; killSwitch = $false }
try {
    $filter = @{ LogName = 'Application'; Id = 1000; StartTime = $now.AddHours(-24); EndTime = $now }
    # Application Error 事件的第 0、3 个数据项是应用名和故障模块。事件默认按时间倒序返回。
    Get-WinEvent -FilterHashtable $filter -ErrorAction Stop | ForEach-Object {
        $values = $_.Properties
        if ($values.Count -gt 0 -and [IO.Path]::GetFileName([string] $values[0].Value) -ieq 'ppvpn.exe') {
            $vpn.crashes24h++
            if ($vpn.crashes24h -eq 1 -and $values.Count -gt 3) {
                $module = [IO.Path]::GetFileName([string] $values[3].Value).Trim()
                if ($module -match '^[\p{L}\p{Nd} ._()+-]{1,120}$') { $vpn.lastCrashModule = $module }
            }
        }
    }
} catch { } # 无匹配事件或无读取权限时保留默认值，不输出系统错误正文。

if ($ClientSettingsPath) {
    try {
        $settings = Read-AllowedFields $ClientSettingsPath @('connection_mode', 'kill_switch')
        $mode = ([string] $settings['connection_mode']).ToLowerInvariant()
        if ($mode -in 'compatible', 'enhanced', 'off') { $vpn.mode = $mode }
        $vpn.killSwitch = $settings['kill_switch'] -in 'true', '1'
    } catch { }
}

$top = @()
try {
    $top = @(Get-Process -ErrorAction Stop | ForEach-Object {
        try {
            $seconds = $_.CPU
            $name = $_.ProcessName.Trim()
            if ($_.Id -ne 0 -and $name -and $null -ne $seconds -and $seconds -ge 0) {
                [pscustomobject]@{
                    name = $name.Substring(0, [Math]::Min(120, $name.Length))
                    cpuSeconds = [Math]::Round([double] $seconds, 4)
                    memMb = [Math]::Round($_.WorkingSet64 / 1MB, 2)
                }
            }
        } catch { } # 枚举时进程可能已经退出。
    } | Sort-Object -Property cpuSeconds -Descending | Select-Object -First 5)
} catch { }

$disks = @()
try {
    $disks = @(Get-CimInstance -ClassName Win32_LogicalDisk -Filter 'DriveType=3' -Property DeviceID, FreeSpace, Size -ErrorAction Stop |
        ForEach-Object {
            if ($_.DeviceID -match '^[A-Z]:$' -and $_.Size -gt 0 -and $null -ne $_.FreeSpace) {
                $total = [Math]::Round($_.Size / 1GB, 4)
                $free = [Math]::Round($_.FreeSpace / 1GB, 4)
                if ($total -gt 0 -and $free -ge 0 -and $free -le $total) {
                    [ordered]@{ drive = $_.DeviceID; freeGb = $free; totalGb = $total; freePct = $free * 100 / $total }
                }
            }
        })
} catch { }

$memory = [ordered]@{ hotLines = 0; maxLines = 200 }
if ($SyncLogPath) {
    try {
        $last = $null
        foreach ($line in [IO.File]::ReadLines((Get-LocalPath $SyncLogPath))) {
            $record = Read-SyncRecord $line
            if ($null -ne $record) { $last = $record }
        }
        if ($null -ne $last) {
            foreach ($key in $last.Keys) { $memory[$key] = $last[$key] }
        }
    } catch { }
}
if ($SharedMemoryPath) {
    try {
        # 当前文件的实测行数优先于上次同步时的行数（包括空文件）。
        $count = 0L
        foreach ($line in [IO.File]::ReadLines((Get-LocalPath $SharedMemoryPath))) { $count++ }
        $memory.hotLines = $count
    } catch { }
}

$room = [ordered]@{ date = $today; count = 0; dailyCap = 3 }
if ($RoomPokeStatePath) {
    try {
        $state = Read-AllowedFields $RoomPokeStatePath @('date', 'count', 'dailyCap', 'enabled')
        $visits = Convert-Count $state['count']
        $cap = Convert-Count $state['dailyCap']
        if ($state['date'] -eq $today -and $null -ne $visits) { $room.count = $visits }
        if ($null -ne $cap) { $room.dailyCap = $cap }
        if ($state['enabled'] -in 'true', 'false', '1', '0') { $room.enabled = $state['enabled'] -in 'true', '1' }
    } catch { }
}

$snapshot = [ordered]@{
    capturedAt = Format-Instant $now
    ppvpn = $vpn
    cpu = @{ topProcesses = $top }
    disks = $disks
    sharedMemory = $memory
    roomPoke = $room
}
$json = ConvertTo-Json -InputObject $snapshot -Depth 6 -Compress
Write-Output $json
if ($OutFile) {
    # CreateNew 也能防止输出文件覆盖输入、已有快照或链接指向的文件。
    $destination = Get-LocalPath $OutFile
    $file = [IO.File]::Open($destination, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write)
    try {
        $bytes = [Text.Encoding]::UTF8.GetBytes($json)
        $file.Write($bytes, 0, $bytes.Length)
    } finally {
        $file.Dispose()
    }
}
