<#
.SYNOPSIS
  Converts L5X neutral rung text on the clipboard to Studio 5000's neutral clipboard format.
.DESCRIPTION
  Default (no switch): listen for clipboard changes and convert rung text as it is copied.
.PARAMETER Test
  Convert stdin (or -InputText) and print NULL or "<Format>|<Text>".
.PARAMETER Once
  Convert the current clipboard contents once and print the status.
.PARAMETER Install
  Create a Startup shortcut that runs the listener hidden, and start it now.
.PARAMETER Uninstall
  Remove the Startup shortcut and stop running listener instances.
.PARAMETER InputText
  Text to convert in -Test mode instead of reading stdin.
#>
param(
    [switch]$Test,
    [switch]$Once,
    [switch]$Install,
    [switch]$Uninstall,
    [string]$InputText
)

$ErrorActionPreference = 'Stop'
$scriptPath = Join-Path $PSScriptRoot 'StudioClipboard.ps1'
$shortcutName = 'Studio Clipboard Converter.lnk'
$psExe = Join-Path $PSHOME 'powershell.exe'

function Load-Converter {
    Add-Type -Path (Join-Path $PSScriptRoot 'StudioClipboard.cs') `
        -ReferencedAssemblies 'System.Windows.Forms'
}

if ($Install) {
    $startup = [Environment]::GetFolderPath('Startup')
    $lnk = Join-Path $startup $shortcutName
    $psArgs = '-NoProfile -STA -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + $scriptPath + '"'
    $shell = New-Object -ComObject WScript.Shell
    $sc = $shell.CreateShortcut($lnk)
    $sc.TargetPath = $psExe
    $sc.Arguments = $psArgs
    $sc.WorkingDirectory = $PSScriptRoot
    $sc.WindowStyle = 7
    $sc.Save()
    Write-Output ('Created shortcut: ' + $lnk)
    Start-Process -FilePath $psExe -ArgumentList $psArgs -WindowStyle Hidden
    Write-Output 'Started listener (a second instance exits immediately via the mutex).'
    exit 0
}

if ($Uninstall) {
    $lnk = Join-Path ([Environment]::GetFolderPath('Startup')) $shortcutName
    if (Test-Path -LiteralPath $lnk) {
        Remove-Item -LiteralPath $lnk -Force
        Write-Output ('Removed shortcut: ' + $lnk)
    } else {
        Write-Output 'No startup shortcut found.'
    }
    $procs = Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object {
        $_.ProcessId -ne $PID -and
        $_.CommandLine -match 'StudioClipboard\.ps1' -and
        $_.CommandLine -notmatch '-(Uninstall|Once|Test)\b'
    }
    $count = 0
    foreach ($p in $procs) {
        Stop-Process -Id $p.ProcessId -Force
        Write-Output ('Stopped listener PID ' + $p.ProcessId)
        $count++
    }
    if ($count -eq 0) { Write-Output 'No running listener found.' }
    exit 0
}

if ($Test) {
    Load-Converter
    if ($PSBoundParameters.ContainsKey('InputText')) {
        $text = $InputText
    } else {
        $text = [Console]::In.ReadToEnd()
    }
    $result = [StudioClipboard.RungConverter]::Convert($text)
    if ($result -eq $null) {
        [Console]::Out.Write("NULL`n")
    } else {
        [Console]::Out.Write($result.Format + '|' + $result.Text + "`n")
    }
    exit 0
}

if ($Once) {
    Load-Converter
    Write-Output ([StudioClipboard.ClipboardIO]::ConvertOnce())
    exit 0
}

# Default: listen mode. Needs STA.
if ([Threading.Thread]::CurrentThread.ApartmentState -ne [Threading.ApartmentState]::STA) {
    & $psExe -NoProfile -STA -ExecutionPolicy Bypass -File $scriptPath
    exit $LASTEXITCODE
}

$createdNew = $false
$mutex = New-Object System.Threading.Mutex($true, 'Local\StudioClipboardConverter', [ref]$createdNew)
if (-not $createdNew) {
    Write-Output 'Already running'
    exit 0
}

$logDir = Join-Path $env:LOCALAPPDATA 'StudioClipboard'
if (-not (Test-Path -LiteralPath $logDir)) { New-Item -ItemType Directory -Path $logDir | Out-Null }
$logFile = Join-Path $logDir 'log.txt'
if ((Test-Path -LiteralPath $logFile) -and ((Get-Item -LiteralPath $logFile).Length -gt 1MB)) {
    Clear-Content -LiteralPath $logFile
}

$script:logPath = $logFile
function Write-Log([string]$msg) {
    $line = (Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + ' ' + $msg
    Add-Content -LiteralPath $script:logPath -Value $line
}

try {
    Load-Converter
    Write-Log 'started'
    $logger = [Action[string]]{ param($m) Write-Log $m }
    $listener = New-Object StudioClipboard.ClipboardListener($logger)
    try {
        [System.Windows.Forms.Application]::Run()
    } finally {
        $listener.Dispose()
    }
} catch {
    Write-Log ('fatal: ' + $_.Exception.Message)
    throw
} finally {
    $mutex.ReleaseMutex()
    $mutex.Dispose()
}
