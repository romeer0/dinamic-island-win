# Puente SMTC (System Media Transport Controls) para Windows 10 1809+ / Windows 11.
# Corre en Windows PowerShell 5.1 (powershell.exe). Protocolo:
#   stdout: una línea JSON por actualización (≈1 por segundo)
#   stdin : una línea JSON por comando  {"cmd":"toggle|next|prev|seek|mute","arg":...}
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
Add-Type -AssemblyName System.Runtime.WindowsRuntime

$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties, Windows.Media.Control, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType = WindowsRuntime]

Add-Type -TypeDefinition @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class IslandKbd {
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
}
public static class IslandWin {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder sb, int max);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);

  public static bool HasActiveAppWindow(uint selfPid) {
    IntPtr h = GetForegroundWindow();
    if (h == IntPtr.Zero || !IsWindowVisible(h) || IsIconic(h)) return false;
    uint pid = 0;
    GetWindowThreadProcessId(h, out pid);
    if (pid == 0 || (selfPid != 0 && pid == selfPid)) return false;
    StringBuilder sb = new StringBuilder(128);
    GetClassName(h, sb, sb.Capacity);
    string cls = sb.ToString();
    if (cls == "Progman" || cls == "WorkerW" || cls == "Shell_TrayWnd" ||
        cls == "Shell_SecondaryTrayWnd" || cls == "NotifyIconOverflowWindow" ||
        cls == "TopLevelWindowForOverflowXamlIsland") return false;
    return true;
  }
}
"@

$selfPid = 0
if ($env:ISLAND_SELF_PID) { try { $selfPid = [uint32]$env:ISLAND_SELF_PID } catch { } }

$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and
    $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
  })[0]

function Await($op, [Type]$type) {
  $task = $asTask.MakeGenericMethod($type).Invoke($null, @($op))
  [void]$task.Wait(5000)
  if ($task.IsCompleted) { return $task.Result }
  return $null
}

function Emit($obj) {
  [Console]::Out.WriteLine(($obj | ConvertTo-Json -Compress -Depth 4))
  [Console]::Out.Flush()
}

$mgrType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]
$propType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties]
$mgr = $null
try { $mgr = Await ($mgrType::RequestAsync()) $mgrType } catch { }
if ($null -eq $mgr) { Emit @{ active = $false; unsupported = $true } }

$script:lastKey = ''
$script:needThumb = $false
$script:thumbTries = 0

function Get-Thumb($props) {
  try {
    $ref = $props.Thumbnail
    if ($null -eq $ref) { return $null }
    $stream = Await ($ref.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
    if ($null -eq $stream) { return $null }
    $net = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($stream)
    $ms = New-Object System.IO.MemoryStream
    $net.CopyTo($ms)
    $mime = $stream.ContentType
    if (-not $mime) { $mime = 'image/png' }
    $b64 = [Convert]::ToBase64String($ms.ToArray())
    $net.Dispose(); $ms.Dispose(); $stream.Dispose()
    if ($b64.Length -lt 64) { return $null }
    return "data:$mime;base64,$b64"
  } catch { return $null }
}

function Poll {
  $s = $mgr.GetCurrentSession()
  if ($null -eq $s) { $script:lastKey = ''; Emit @{ active = $false }; return }

  $props = Await ($s.TryGetMediaPropertiesAsync()) $propType
  $info = $s.GetPlaybackInfo()
  $tl = $s.GetTimelineProperties()

  $title = ''; $artist = ''; $album = ''
  if ($null -ne $props) { $title = [string]$props.Title; $artist = [string]$props.Artist; $album = [string]$props.AlbumTitle }
  $app = [string]$s.SourceAppUserModelId
  $key = "$app|$title|$artist"
  if ($key -ne $script:lastKey) { $script:lastKey = $key; $script:needThumb = $true; $script:thumbTries = 0 }

  $playing = ([int]$info.PlaybackStatus -eq 4)
  $start = $tl.StartTime.TotalSeconds
  $end = $tl.EndTime.TotalSeconds
  $dur = [Math]::Max(0, $end - $start)
  $pos = $tl.Position.TotalSeconds - $start
  if ($playing -and $dur -gt 0) {
    $pos += ([DateTimeOffset]::UtcNow - $tl.LastUpdatedTime).TotalSeconds
  }
  if ($pos -lt 0) { $pos = 0 }
  if ($dur -gt 0 -and $pos -gt $dur) { $pos = $dur }

  $out = [ordered]@{
    active = $true; key = $key; app = $app
    title = $title; artist = $artist; album = $album
    playing = $playing; pos = [Math]::Round($pos, 2); dur = [Math]::Round($dur, 2)
  }
  if ($script:needThumb -and $null -ne $props) {
    $t = Get-Thumb $props
    $script:thumbTries++
    if ($t) { $out.art = $t; $script:needThumb = $false }
    elseif ($script:thumbTries -ge 6) { $script:needThumb = $false }
  }
  Emit $out
}

function Handle-Command($line) {
  $c = $line | ConvertFrom-Json
  if ($c.cmd -eq 'mute') {
    # Tecla multimedia "silenciar" (VK_VOLUME_MUTE = 0xAD)
    [IslandKbd]::keybd_event(0xAD, 0, 0, [UIntPtr]::Zero)
    [IslandKbd]::keybd_event(0xAD, 0, 2, [UIntPtr]::Zero)
    return
  }
  if ($null -eq $mgr) { return }
  $s = $mgr.GetCurrentSession()
  if ($null -eq $s) { return }
  switch ($c.cmd) {
    'toggle' { [void](Await ($s.TryTogglePlayPauseAsync()) ([bool])) }
    'next'   { [void](Await ($s.TrySkipNextAsync()) ([bool])) }
    'prev'   { [void](Await ($s.TrySkipPreviousAsync()) ([bool])) }
    'seek'   { [void](Await ($s.TryChangePlaybackPositionAsync([long]([double]$c.arg * 10000000))) ([bool])) }
  }
}

$reader = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), [System.Text.Encoding]::UTF8)
$readTask = $reader.ReadLineAsync()
$sw = [System.Diagnostics.Stopwatch]::StartNew()
$lastPoll = -5000
$lastFg = -5000
$lastInWin = $null

while ($true) {
  $force = $false
  if ($readTask.IsCompleted) {
    $line = $readTask.Result
    if ($null -eq $line) { break }          # Electron cerró stdin -> salir
    $readTask = $reader.ReadLineAsync()
    try { Handle-Command $line; $force = $true } catch { }
  }
  if (($sw.ElapsedMilliseconds - $lastFg) -ge 240) {
    $lastFg = $sw.ElapsedMilliseconds
    try {
      $inWin = [IslandWin]::HasActiveAppWindow($selfPid)
      if ($inWin -ne $lastInWin) {
        $lastInWin = $inWin
        Emit @{ kind = 'fg'; inWindow = $inWin }
      }
    } catch { }
  }
  if ($null -ne $mgr -and ($force -or ($sw.ElapsedMilliseconds - $lastPoll) -ge 1000)) {
    $lastPoll = $sw.ElapsedMilliseconds
    try { Poll } catch { Emit @{ active = $false; error = $_.Exception.Message } }
  }
  Start-Sleep -Milliseconds 60
}
