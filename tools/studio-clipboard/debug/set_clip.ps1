param(
  [string]$Neutral,        # text for the "Neutral Text Rung" format (ANSI, NUL-terminated); omit to skip
  [string]$Plain,          # text for CF_TEXT / CF_UNICODETEXT; omit to skip
  [string]$Format = "Neutral Text Rung"
)
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class ClipW {
  [DllImport("user32.dll")] public static extern bool OpenClipboard(IntPtr h);
  [DllImport("user32.dll")] public static extern bool CloseClipboard();
  [DllImport("user32.dll")] public static extern bool EmptyClipboard();
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern uint RegisterClipboardFormat(string n);
  [DllImport("user32.dll")] public static extern IntPtr SetClipboardData(uint f, IntPtr h);
  [DllImport("kernel32.dll")] public static extern IntPtr GlobalAlloc(uint flags, UIntPtr size);
  [DllImport("kernel32.dll")] public static extern IntPtr GlobalLock(IntPtr h);
  [DllImport("kernel32.dll")] public static extern bool GlobalUnlock(IntPtr h);
  public static void Put(uint fmt, byte[] data) {
    IntPtr h = GlobalAlloc(0x0042, (UIntPtr)(uint)data.Length); // GMEM_MOVEABLE|GMEM_ZEROINIT
    IntPtr p = GlobalLock(h); Marshal.Copy(data, 0, p, data.Length); GlobalUnlock(h);
    if (SetClipboardData(fmt, h) == IntPtr.Zero) throw new Exception("SetClipboardData failed " + fmt);
  }
}
"@
$ansi = [Text.Encoding]::GetEncoding(1252)
if (-not [ClipW]::OpenClipboard([IntPtr]::Zero)) { throw "OpenClipboard failed" }
try {
  [void][ClipW]::EmptyClipboard()
  if ($PSBoundParameters.ContainsKey('Neutral')) {
    $fmt = [ClipW]::RegisterClipboardFormat($Format)
    [ClipW]::Put($fmt, $ansi.GetBytes($Neutral + "`0"))
    "set $Format ($fmt)"
  }
  if ($PSBoundParameters.ContainsKey('Plain')) {
    [ClipW]::Put(1,  $ansi.GetBytes($Plain + "`0"))
    [ClipW]::Put(13, [Text.Encoding]::Unicode.GetBytes($Plain + "`0"))
    "set CF_TEXT + CF_UNICODETEXT"
  }
} finally { [void][ClipW]::CloseClipboard() }
