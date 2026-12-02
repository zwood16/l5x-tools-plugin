# Tests for -Install / -Uninstall / -Version using temp dirs (never the real Startup folder or
# real install dir). Note: Stop-Listener stops ALL running StudioClipboard listeners, including
# one you started from elsewhere.
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File tools/studio-clipboard/test-install.ps1
$ErrorActionPreference = 'Stop'
$ps1 = Join-Path $PSScriptRoot 'StudioClipboard.ps1'
$base = Join-Path ([IO.Path]::GetTempPath()) ('scinst_' + [Guid]::NewGuid().ToString('N'))
$instDir = Join-Path $base 'install'
$startDir = Join-Path $base 'startup'
$instPs1 = Join-Path $instDir 'StudioClipboard.ps1'
$lnk = Join-Path $startDir 'Studio Clipboard Converter.lnk'

$script:pass = 0
$script:fail = 0
function Check([string]$name, [bool]$ok, [string]$detail) {
    if ($ok) { Write-Output ('PASS  ' + $name); $script:pass++ }
    else { Write-Output ('FAIL  ' + $name + ' ' + $detail); $script:fail++ }
}

function Run-Script([string]$scriptFile, [string[]]$extra) {
    $a = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $scriptFile) + $extra +
        @('-InstallRoot', $instDir, '-StartupDir', $startDir)
    return ((& powershell.exe @a) -join "`n")
}

# Listener processes whose command line references the temp install dir.
function Get-InstalledListeners {
    return @(Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object {
        $_.CommandLine -like ('*' + $instDir + '*') -and
        $_.CommandLine -notmatch '\s-(Uninstall|Once|Test|Install|Version)\b'
    })
}

function Wait-Listener([int]$seconds) {
    for ($i = 0; $i -lt ($seconds * 10); $i++) {
        $l = @(Get-InstalledListeners)
        if ($l.Count -gt 0) { return $l }
        Start-Sleep -Milliseconds 100
    }
    return @()
}

try {
    New-Item -ItemType Directory -Path $base | Out-Null

    # fresh install
    $out = Run-Script $ps1 @('-Install')
    Check 'fresh: output says Installed version' ($out -match 'Installed version 1\.0\.0 to ') $out
    Check 'fresh: script copied' (Test-Path (Join-Path $instDir 'StudioClipboard.ps1')) ''
    Check 'fresh: cs copied' (Test-Path (Join-Path $instDir 'StudioClipboard.cs')) ''
    Check 'fresh: version.txt' ((Test-Path (Join-Path $instDir 'version.txt')) -and
        ([IO.File]::ReadAllText((Join-Path $instDir 'version.txt')).Trim() -eq '1.0.0')) ''
    Check 'fresh: shortcut exists' (Test-Path $lnk) ''
    if (Test-Path $lnk) {
        $sc = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk)
        Check 'fresh: shortcut args point at install dir' ($sc.Arguments -like ('*"' + $instPs1 + '"*')) $sc.Arguments
        Check 'fresh: shortcut working dir' ($sc.WorkingDirectory -ieq $instDir) $sc.WorkingDirectory
    }
    $l1 = @(Wait-Listener 8)
    Check 'fresh: listener running from install dir' ($l1.Count -eq 1) ([string]$l1.Count)
    $pid1 = $null
    if ($l1.Count -gt 0) { $pid1 = $l1[0].ProcessId }

    # -Version while installed
    $out = Run-Script $ps1 @('-Version')
    Check '-Version script version' ($out -match 'Script version: 1\.0\.0') $out
    Check '-Version installed version' ($out -match 'Installed version: 1\.0\.0') $out
    Check '-Version listener running' ($out -match 'Listener running: yes') $out

    # reinstall
    $out = Run-Script $ps1 @('-Install')
    Check 'reinstall: output says Reinstalled' ($out -match 'Reinstalled version 1\.0\.0') $out
    $l2 = @(Wait-Listener 8)
    Check 'reinstall: new listener running' ($l2.Count -eq 1) ([string]$l2.Count)
    if ($l2.Count -gt 0 -and $pid1 -ne $null) {
        Check 'reinstall: old PID gone, new PID differs' (($l2[0].ProcessId -ne $pid1) -and
            ($null -eq (Get-Process -Id $pid1 -ErrorAction SilentlyContinue))) ''
    }

    # simulated upgrade
    [IO.File]::WriteAllText((Join-Path $instDir 'version.txt'), '0.9.0')
    $out = Run-Script $ps1 @('-Install')
    Check 'upgrade: output says Updated' ($out -match 'Updated from version 0\.9\.0 to 1\.0\.0') $out
    [void](Wait-Listener 8)

    # install from the installed copy itself
    $out = Run-Script $instPs1 @('-Install')
    Check 'self-install: succeeds' ($out -match 'Reinstalled version 1\.0\.0') $out
    Check 'self-install: files intact' ((Test-Path $instPs1) -and (Test-Path (Join-Path $instDir 'StudioClipboard.cs'))) ''
    $l3 = @(Wait-Listener 8)
    Check 'self-install: listener running' ($l3.Count -eq 1) ([string]$l3.Count)

    # uninstall
    $out = Run-Script $ps1 @('-Uninstall')
    Check 'uninstall: shortcut gone' (-not (Test-Path $lnk)) $out
    Check 'uninstall: script files gone' (-not (Test-Path $instPs1) -and
        -not (Test-Path (Join-Path $instDir 'StudioClipboard.cs')) -and
        -not (Test-Path (Join-Path $instDir 'version.txt'))) $out
    Start-Sleep -Milliseconds 500
    Check 'uninstall: no listener running' (@(Get-InstalledListeners).Count -eq 0) ''
    $out = Run-Script $ps1 @('-Version')
    Check '-Version after uninstall' (($out -match 'Installed version: not installed') -and
        ($out -match 'Listener running: no')) $out
}
finally {
    foreach ($p in (Get-InstalledListeners)) {
        Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue
    }
    Start-Sleep -Milliseconds 300
    if (Test-Path $base) { Remove-Item -LiteralPath $base -Recurse -Force -ErrorAction SilentlyContinue }
}

Write-Output ('{0} passed, {1} failed' -f $script:pass, $script:fail)
if ($script:fail -gt 0) { exit 1 }
exit 0
