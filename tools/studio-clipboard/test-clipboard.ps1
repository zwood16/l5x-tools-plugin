# Integration tests for the clipboard side. Overwrites the clipboard.
# Run: powershell -NoProfile -STA -ExecutionPolicy Bypass -File tools/studio-clipboard/test-clipboard.ps1
$ErrorActionPreference = 'Stop'
$cs = Join-Path $PSScriptRoot 'StudioClipboard.cs'
$ps1 = Join-Path $PSScriptRoot 'StudioClipboard.ps1'
Add-Type -Path $cs -ReferencedAssemblies 'System.Windows.Forms'

$script:pass = 0
$script:fail = 0
function Check([string]$name, [bool]$ok, [string]$detail) {
    if ($ok) { Write-Output ('PASS  ' + $name); $script:pass++ }
    else { Write-Output ('FAIL  ' + $name + ' ' + $detail); $script:fail++ }
}

$z = [IntPtr]::Zero
$rungText = "JSR(SequenceRoutine,0);`nXIC(a_bool)OTE(a_value);"
$expected = 'JSR{SequenceRoutine,0};   XIC{a_bool}OTE{a_value};   '
$multi = 'Neutral Text Multiple Rungs'

function Ansi-String([byte[]]$b) {
    if ($b -eq $null) { return $null }
    $s = [Text.Encoding]::GetEncoding(1252).GetString($b)
    return $s
}

$listenerProc = $null
try {
    # --- direct conversion ---
    Check 'set clipboard text' ([StudioClipboard.ClipboardIO]::SetText($z, $rungText)) ''
    $status = [StudioClipboard.ClipboardIO]::ConvertOnce()
    Check 'ConvertOnce status' ($status -eq 'converted 2 rung(s)') $status
    $bytes = [StudioClipboard.ClipboardIO]::GetFormatBytes($z, $multi)
    Check 'multi format present' ($null -ne $bytes) ''
    if ($null -ne $bytes) {
        Check 'NUL terminated' ($bytes[$bytes.Length - 1] -eq 0) ''
        $got = (Ansi-String $bytes).TrimEnd([char]0)
        Check 'multi format bytes' ($got -ceq $expected) ('got [' + $got + ']')
        Check 'byte length = text + NUL' ($bytes.Length -eq $expected.Length + 1) ([string]$bytes.Length)
    }
    Check 'single format absent' (-not [StudioClipboard.ClipboardIO]::IsFormatAvailable('Neutral Text Rung')) ''
    $uni = [StudioClipboard.ClipboardIO]::GetUnicodeText($z)
    Check 'unicode text unchanged' ($uni -ceq $rungText) ('got [' + $uni + ']')

    # --- already converted ---
    $status = [StudioClipboard.ClipboardIO]::ConvertOnce()
    Check 'second run skips' ($status -eq 'skip: already Studio format') $status

    # --- single rung uses single format ---
    [void][StudioClipboard.ClipboardIO]::SetText($z, 'XIC(a)OTE(b);')
    $status = [StudioClipboard.ClipboardIO]::ConvertOnce()
    $b1 = [StudioClipboard.ClipboardIO]::GetFormatBytes($z, 'Neutral Text Rung')
    Check 'single rung format' ($status -eq 'converted 1 rung(s)' -and $null -ne $b1 -and
        ((Ansi-String $b1).TrimEnd([char]0) -ceq 'XIC{a}OTE{b};   ')) $status

    # --- non-rung text ---
    [void][StudioClipboard.ClipboardIO]::SetText($z, 'hello world')
    $status = [StudioClipboard.ClipboardIO]::ConvertOnce()
    Check 'non-rung skipped' ($status -eq 'skip: not rung text') $status
    Check 'non-rung clipboard unchanged' (([StudioClipboard.ClipboardIO]::GetUnicodeText($z) -ceq 'hello world') -and
        (-not [StudioClipboard.ClipboardIO]::IsFormatAvailable($multi)) -and
        (-not [StudioClipboard.ClipboardIO]::IsFormatAvailable('Neutral Text Rung'))) ''

    # --- -Once via script ---
    [void][StudioClipboard.ClipboardIO]::SetText($z, 'XIC(x)OTE(y);')
    $out = (& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $ps1 -Once) -join ''
    Check '-Once script mode' ($out -eq 'converted 1 rung(s)') $out

    # --- listener ---
    $psArgs = '-NoProfile -STA -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + $ps1 + '"'
    $listenerProc = Start-Process -FilePath powershell.exe -ArgumentList $psArgs -WindowStyle Hidden -PassThru
    Start-Sleep -Milliseconds 2500

    [void][StudioClipboard.ClipboardIO]::SetText($z, "XIC(l1)OTE(l2);`nXIC(l3)OTE(l4);")
    $found = $false
    for ($i = 0; $i -lt 30; $i++) {
        Start-Sleep -Milliseconds 100
        if ([StudioClipboard.ClipboardIO]::IsFormatAvailable($multi)) { $found = $true; break }
    }
    Check 'listener converted clipboard' $found ''
    if ($found) {
        $lb = [StudioClipboard.ClipboardIO]::GetFormatBytes($z, $multi)
        $lgot = (Ansi-String $lb).TrimEnd([char]0)
        Check 'listener output bytes' ($lgot -ceq 'XIC{l1}OTE{l2};   XIC{l3}OTE{l4};   ') ('got [' + $lgot + ']')
    }

    # --- second instance ---
    $out2 = (& powershell.exe -NoProfile -STA -ExecutionPolicy Bypass -File $ps1) -join ''
    Check 'second instance prints Already running' ($out2 -eq 'Already running') $out2
}
finally {
    if ($listenerProc -ne $null -and -not $listenerProc.HasExited) {
        Stop-Process -Id $listenerProc.Id -Force
    }
}

Write-Output ('{0} passed, {1} failed' -f $script:pass, $script:fail)
if ($script:fail -gt 0) { exit 1 }
exit 0
