param([string]$OutDir = "$PSScriptRoot\clipdump")
Add-Type @"
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class Clip {
  [DllImport("user32.dll")] public static extern bool OpenClipboard(IntPtr h);
  [DllImport("user32.dll")] public static extern bool CloseClipboard();
  [DllImport("user32.dll")] public static extern uint EnumClipboardFormats(uint f);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClipboardFormatName(uint f, StringBuilder sb, int max);
  [DllImport("user32.dll")] public static extern IntPtr GetClipboardData(uint f);
  [DllImport("kernel32.dll")] public static extern IntPtr GlobalLock(IntPtr h);
  [DllImport("kernel32.dll")] public static extern bool GlobalUnlock(IntPtr h);
  [DllImport("kernel32.dll")] public static extern UIntPtr GlobalSize(IntPtr h);
}
"@
New-Item -ItemType Directory -Force $OutDir | Out-Null
if (-not [Clip]::OpenClipboard([IntPtr]::Zero)) { throw "OpenClipboard failed" }
try {
  $f = 0
  while (($f = [Clip]::EnumClipboardFormats($f)) -ne 0) {
    $sb = New-Object System.Text.StringBuilder 256
    [void][Clip]::GetClipboardFormatName($f, $sb, 256)
    $name = if ($sb.Length) { $sb.ToString() } else { "std_$f" }
    $size = 0
    $h = [Clip]::GetClipboardData($f)
    if ($h -ne [IntPtr]::Zero -and $f -notin 2,3,9,14) {  # skip bitmap/metafile/palette handles
      $size = [int][Clip]::GlobalSize($h).ToUInt64()
      $p = [Clip]::GlobalLock($h)
      if ($p -ne [IntPtr]::Zero) {
        $bytes = New-Object byte[] $size
        [Runtime.InteropServices.Marshal]::Copy($p, $bytes, 0, $size)
        [void][Clip]::GlobalUnlock($h)
        $safe = ($name -replace '[^\w\.-]', '_')
        [IO.File]::WriteAllBytes((Join-Path $OutDir "$f`_$safe.bin"), $bytes)
      }
    }
    "{0,6}  {1,-45} {2,8} bytes" -f $f, $name, $size
  }
} finally { [void][Clip]::CloseClipboard() }
