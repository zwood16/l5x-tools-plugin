# Table-driven tests for StudioClipboard.RungConverter.
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File tools/studio-clipboard/test.ps1
$ErrorActionPreference = 'Stop'
Add-Type -Path (Join-Path $PSScriptRoot 'StudioClipboard.cs') -ReferencedAssemblies 'System.Windows.Forms'

$single = 'Neutral Text Rung'
$multi = 'Neutral Text Multiple Rungs'

$multiOut = 'JSR{SequenceRoutine,0};   XIC{a_bool}[OTE{a_value},TON{a_timer,?,?},CPT{a_dint,a_timer.ACC * 2.0}];   MOVE{''Test text'',a_string};   MOVE{10,a_2d_array[0,1]};   '
$r1 = 'JSR(SequenceRoutine,0);'
$r2 = 'XIC(a_bool)[OTE(a_value),TON(a_timer,?,?),CPT(a_dint,a_timer.ACC * 2.0)];'
$r3 = 'MOVE(''Test text'',a_string);'
$r4 = 'MOVE(10,a_2d_array[0,1]);'

$cases = @(
    @{ Name = '1 real single capture'
       In = 'XIC(resetRobotFault)[TON(faultResetTimer,?,?),ONS(ons.7)MOVE(0,seq.fault),XIC(faultResetTimer.TT)OTE(robotUI.faultReset),XIC(faultResetTimer.DN)OTU(resetRobotFault)];'
       Format = $single
       Out = 'XIC{resetRobotFault}[TON{faultResetTimer,?,?},ONS{ons.7}MOVE{0,seq.fault},XIC{faultResetTimer.TT}OTE{robotUI.faultReset},XIC{faultResetTimer.DN}OTU{resetRobotFault}];   ' },
    @{ Name = '2 multi, LF joined'
       In = (@($r1, $r2, $r3, $r4) -join "`n"); Format = $multi; Out = $multiOut },
    @{ Name = '3a multi, CRLF joined'
       In = (@($r1, $r2, $r3, $r4) -join "`r`n"); Format = $multi; Out = $multiOut },
    @{ Name = '3b multi, 3-space joined'
       In = (@($r1, $r2, $r3, $r4) -join '   '); Format = $multi; Out = $multiOut },
    @{ Name = '4 no trailing semicolon'
       In = 'CPT(a_dint,(a_timer.ACC + 5) * 2.0)'; Format = $single
       Out = 'CPT{a_dint,(a_timer.ACC + 5) * 2.0};   ' },
    @{ Name = '5 parens in string'
       In = 'MOVE(''Pasted (test)'',a_string);'; Format = $single
       Out = 'MOVE{''Pasted (test)'',a_string};   ' },
    @{ Name = '6 dollar escape in string'
       In = 'MOVE(''it$''s (x)'',s);'; Format = $single
       Out = 'MOVE{''it$''s (x)'',s};   ' },
    @{ Name = '7 function in expression'
       In = 'CPT(x,ABS(a)+b);'; Format = $single; Out = 'CPT{x,ABS(a)+b};   ' },
    @{ Name = '8 top-level spaces dropped'
       In = 'XIC(a) OTE(b) ;'; Format = $single; Out = 'XIC{a}OTE{b};   ' },
    @{ Name = '9 nested branches, empty leg'
       In = '[[XIC(a),XIC(b)]OTL(c),XIO(d)][,OTE(e)];'; Format = $single
       Out = '[[XIC{a},XIC{b}]OTL{c},XIO{d}][,OTE{e}];   ' },
    @{ Name = '10 NOP()'
       In = 'NOP();'; Format = $single; Out = 'NOP{};   ' },
    @{ Name = '11 AOI mixed case'
       In = 'SeqCtrl(seq,mode,disableHmiStart);'; Format = $single
       Out = 'SeqCtrl{seq,mode,disableHmiStart};   ' },
    @{ Name = '12 stray empty rungs dropped'
       In = ';XIC(a)OTE(b);;'; Format = $single; Out = 'XIC{a}OTE{b};   ' }
)

$rejects = @(
    '', '   ', 'hello world', 'XIC(a', 'XIC(a]', '[XIC(a);', 'XIC(a)];',
    'XIC(a),OTE(b);', 'XIC a;', '123', 'MOVE(''abc,x);', "XIC(a`nb);",
    'Some prose sentence with (parens).', ';;;'
)

$fail = 0
$pass = 0

foreach ($c in $cases) {
    $r = [StudioClipboard.RungConverter]::Convert($c.In)
    if ($r -eq $null) {
        Write-Output ('FAIL  ' + $c.Name + ' : got NULL')
        $fail++
    } elseif ($r.Format -cne $c.Format -or $r.Text -cne $c.Out) {
        Write-Output ('FAIL  ' + $c.Name)
        Write-Output ('      expected: ' + $c.Format + '|' + $c.Out + '|')
        Write-Output ('      actual:   ' + $r.Format + '|' + $r.Text + '|')
        $fail++
    } else {
        Write-Output ('PASS  ' + $c.Name)
        $pass++
    }
}

$rc = [StudioClipboard.RungConverter]::Convert($r1 + $r2)
if ($rc -ne $null -and $rc.RungCount -eq 2) { Write-Output 'PASS  RungCount = 2'; $pass++ }
else { Write-Output 'FAIL  RungCount = 2'; $fail++ }

$idx = 0
foreach ($t in $rejects) {
    $idx++
    $r = [StudioClipboard.RungConverter]::Convert($t)
    $label = '13.' + $idx + ' reject [' + ($t -replace "`n", '\n') + ']'
    if ($r -eq $null) { Write-Output ('PASS  ' + $label); $pass++ }
    else { Write-Output ('FAIL  ' + $label + ' : got ' + $r.Format + '|' + $r.Text); $fail++ }
}

if ([StudioClipboard.RungConverter]::Convert($null) -eq $null) { Write-Output 'PASS  13.n reject [null]'; $pass++ }
else { Write-Output 'FAIL  13.n reject [null]'; $fail++ }
$long = 'XIC(a)' + (' ' * 1000000) + ';'
if ([StudioClipboard.RungConverter]::Convert($long) -eq $null) { Write-Output 'PASS  13.L reject [>1,000,000 chars]'; $pass++ }
else { Write-Output 'FAIL  13.L reject [>1,000,000 chars]'; $fail++ }

Write-Output ('{0} passed, {1} failed' -f $pass, $fail)
if ($fail -gt 0) { exit 1 }
exit 0
