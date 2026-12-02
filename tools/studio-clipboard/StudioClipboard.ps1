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
  Copy the script to %LOCALAPPDATA%\StudioClipboard, create a Startup shortcut that runs the
  listener hidden from there, and start it now. Running it again updates the installed copy.
.PARAMETER Uninstall
  Remove the Startup shortcut, stop running listeners and delete the installed copy.
.PARAMETER Version
  Print the script version, the installed version and whether a listener is running.
.PARAMETER InputText
  Text to convert in -Test mode instead of reading stdin.
.PARAMETER InstallRoot
  Test only: install directory override.
.PARAMETER StartupDir
  Test only: Startup folder override.
#>
param(
    [switch]$Test,
    [switch]$Once,
    [switch]$Install,
    [switch]$Uninstall,
    [switch]$Version,
    [string]$InputText,
    [Parameter(DontShow = $true)][string]$InstallRoot,
    [Parameter(DontShow = $true)][string]$StartupDir
)

$ScriptVersion = '1.0.0'

$ErrorActionPreference = 'Stop'
$scriptPath = Join-Path $PSScriptRoot 'StudioClipboard.ps1'
$shortcutName = 'Studio Clipboard Converter.lnk'
$psExe = Join-Path $PSHOME 'powershell.exe'
$installFiles = @('StudioClipboard.ps1', 'StudioClipboard.cs')

if ($InstallRoot) { $installDir = $InstallRoot } else { $installDir = Join-Path $env:LOCALAPPDATA 'StudioClipboard' }
if ($StartupDir) { $startupFolder = $StartupDir } else { $startupFolder = [Environment]::GetFolderPath('Startup') }

function Load-Converter {
    Add-Type -Path (Join-Path $PSScriptRoot 'StudioClipboard.cs') `
        -ReferencedAssemblies 'System.Windows.Forms'
}

# Listener instances: powershell.exe running StudioClipboard.ps1 without a one-shot switch.
function Get-ListenerProcesses {
    return @(Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object {
        $_.ProcessId -ne $PID -and
        $_.CommandLine -match 'StudioClipboard\.ps1' -and
        $_.CommandLine -notmatch '\s-(Uninstall|Once|Test|Install|Version)\b'
    })
}

function Stop-Listener {
    $count = 0
    foreach ($p in (Get-ListenerProcesses)) {
        Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue
        Wait-Process -Id $p.ProcessId -Timeout 5 -ErrorAction SilentlyContinue
        Write-Host ('Stopped listener PID ' + $p.ProcessId)
        $count++
    }
    return $count
}

function Get-InstalledVersion {
    $vf = Join-Path $installDir 'version.txt'
    if (Test-Path -LiteralPath $vf) {
        return ([IO.File]::ReadAllText($vf)).Trim()
    }
    return $null
}

function Same-Path([string]$a, [string]$b) {
    $fa = [IO.Path]::GetFullPath($a).TrimEnd('\')
    $fb = [IO.Path]::GetFullPath($b).TrimEnd('\')
    return ($fa -ieq $fb)
}

if ($Version) {
    Write-Output ('Script version: ' + $ScriptVersion)
    $iv = Get-InstalledVersion
    if ($iv) { Write-Output ('Installed version: ' + $iv) } else { Write-Output 'Installed version: not installed' }
    if (@(Get-ListenerProcesses).Count -gt 0) { Write-Output 'Listener running: yes' } else { Write-Output 'Listener running: no' }
    exit 0
}

if ($Install) {
    $oldVersion = Get-InstalledVersion
    [void](Stop-Listener)

    if (-not (Test-Path -LiteralPath $installDir)) { New-Item -ItemType Directory -Path $installDir | Out-Null }
    if (-not (Same-Path $PSScriptRoot $installDir)) {
        foreach ($f in $installFiles) {
            Copy-Item -LiteralPath (Join-Path $PSScriptRoot $f) -Destination (Join-Path $installDir $f) -Force
        }
    }
    [IO.File]::WriteAllText((Join-Path $installDir 'version.txt'), $ScriptVersion)

    $installedScript = Join-Path $installDir 'StudioClipboard.ps1'
    $psArgs = '-NoProfile -STA -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + $installedScript + '"'
    if (-not (Test-Path -LiteralPath $startupFolder)) { New-Item -ItemType Directory -Path $startupFolder | Out-Null }
    $lnk = Join-Path $startupFolder $shortcutName
    $shell = New-Object -ComObject WScript.Shell
    $sc = $shell.CreateShortcut($lnk)
    $sc.TargetPath = $psExe
    $sc.Arguments = $psArgs
    $sc.WorkingDirectory = $installDir
    $sc.WindowStyle = 7
    $sc.Save()
    Write-Output ('Shortcut: ' + $lnk)

    Start-Process -FilePath $psExe -ArgumentList $psArgs -WindowStyle Hidden
    Write-Output 'Started listener.'

    if (-not $oldVersion) {
        Write-Output ('Installed version ' + $ScriptVersion + ' to ' + $installDir)
    } elseif ($oldVersion -ne $ScriptVersion) {
        Write-Output ('Updated from version ' + $oldVersion + ' to ' + $ScriptVersion)
    } else {
        Write-Output ('Reinstalled version ' + $ScriptVersion)
    }
    exit 0
}

if ($Uninstall) {
    $lnk = Join-Path $startupFolder $shortcutName
    if (Test-Path -LiteralPath $lnk) {
        Remove-Item -LiteralPath $lnk -Force
        Write-Output ('Removed shortcut: ' + $lnk)
    } else {
        Write-Output 'No startup shortcut found.'
    }
    $n = Stop-Listener
    if ($n -eq 0) { Write-Output 'No running listener found.' }
    foreach ($f in ($installFiles + 'version.txt')) {
        $fp = Join-Path $installDir $f
        if (Test-Path -LiteralPath $fp) {
            Remove-Item -LiteralPath $fp -Force
            Write-Output ('Deleted ' + $fp)
        }
    }
    if ((Test-Path -LiteralPath $installDir) -and
        (@(Get-ChildItem -LiteralPath $installDir -Force).Count -eq 0)) {
        Remove-Item -LiteralPath $installDir -Force
        Write-Output ('Removed empty directory ' + $installDir)
    }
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
