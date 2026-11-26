using System;
using System.Collections.Generic;
using System.Text;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

namespace StudioClipboard
{
    public class ConvertResult
    {
        public string Format;
        public string Text;
        public int RungCount;
    }

    public static class RungConverter
    {
        private const int MaxLength = 1000000;
        private const string FormatSingle = "Neutral Text Rung";
        private const string FormatMultiple = "Neutral Text Multiple Rungs";

        private static bool IsIdentStart(char c)
        {
            return (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || c == '_';
        }

        private static bool IsIdentPart(char c)
        {
            return IsIdentStart(c) || (c >= '0' && c <= '9');
        }

        private static bool IsSpace(char c)
        {
            return c == ' ' || c == '\t' || c == '\r' || c == '\n';
        }

        // Converts L5X neutral rung text (parentheses) to Studio's neutral
        // clipboard text (braces around instruction operand lists).
        // Returns null when the text is not valid rung text.
        public static ConvertResult Convert(string text)
        {
            if (text == null) return null;
            if (text.Trim().Length == 0) return null;
            if (text.Length > MaxLength) return null;

            List<string> rungs = new List<string>();
            StringBuilder rung = new StringBuilder();
            int instructions = 0;
            int branchDepth = 0;
            bool operandMode = false;
            Stack<char> nest = new Stack<char>();

            int i = 0;
            int n = text.Length;
            while (i < n)
            {
                char c = text[i];

                if (operandMode)
                {
                    if (c == '\r' || c == '\n') return null;

                    if (c == '\'')
                    {
                        rung.Append(c);
                        i++;
                        bool closed = false;
                        while (i < n)
                        {
                            char s = text[i];
                            if (s == '$')
                            {
                                if (i + 1 >= n) return null;
                                rung.Append(s);
                                rung.Append(text[i + 1]);
                                i += 2;
                                continue;
                            }
                            rung.Append(s);
                            i++;
                            if (s == '\'')
                            {
                                closed = true;
                                break;
                            }
                        }
                        if (!closed) return null;
                        continue;
                    }

                    if (c == '(')
                    {
                        nest.Push(')');
                        rung.Append(c);
                    }
                    else if (c == '[')
                    {
                        nest.Push(']');
                        rung.Append(c);
                    }
                    else if (c == ')' || c == ']')
                    {
                        if (nest.Count > 0)
                        {
                            if (nest.Peek() != c) return null;
                            nest.Pop();
                            rung.Append(c);
                        }
                        else if (c == ')')
                        {
                            rung.Append('}');
                            operandMode = false;
                        }
                        else
                        {
                            return null;
                        }
                    }
                    else
                    {
                        rung.Append(c);
                    }
                    i++;
                    continue;
                }

                // TOP mode
                if (IsSpace(c))
                {
                    i++;
                    continue;
                }

                if (IsIdentStart(c))
                {
                    int start = i;
                    while (i < n && IsIdentPart(text[i])) i++;
                    string ident = text.Substring(start, i - start);
                    while (i < n && IsSpace(text[i])) i++;
                    if (i >= n || text[i] != '(') return null;
                    i++;
                    rung.Append(ident);
                    rung.Append('{');
                    instructions++;
                    operandMode = true;
                    nest.Clear();
                    continue;
                }

                if (c == '[')
                {
                    rung.Append(c);
                    branchDepth++;
                }
                else if (c == ']')
                {
                    if (branchDepth == 0) return null;
                    rung.Append(c);
                    branchDepth--;
                }
                else if (c == ',')
                {
                    if (branchDepth == 0) return null;
                    rung.Append(c);
                }
                else if (c == ';')
                {
                    if (branchDepth != 0) return null;
                    if (instructions > 0) rungs.Add(rung.ToString());
                    rung.Length = 0;
                    instructions = 0;
                }
                else
                {
                    return null;
                }
                i++;
            }

            if (operandMode || branchDepth != 0) return null;
            if (instructions > 0) rungs.Add(rung.ToString());
            if (rungs.Count == 0) return null;

            StringBuilder output = new StringBuilder();
            foreach (string r in rungs)
            {
                output.Append(r);
                output.Append(";   ");
            }

            ConvertResult result = new ConvertResult();
            result.RungCount = rungs.Count;
            result.Format = rungs.Count == 1 ? FormatSingle : FormatMultiple;
            result.Text = output.ToString();
            return result;
        }
    }

    public static class ClipboardIO
    {
        private const uint CF_UNICODETEXT = 13;
        private const uint GMEM_MOVEABLE = 0x0002;

        private static readonly string[] StudioFormats = new string[]
        {
            "Neutral Text Rung",
            "Neutral Text Multiple Rungs",
            "Logix Designer Ladder Element Ver 25"
        };

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool OpenClipboard(IntPtr hWndNewOwner);
        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool CloseClipboard();
        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool EmptyClipboard();
        [DllImport("user32.dll")]
        private static extern bool IsClipboardFormatAvailable(uint format);
        [DllImport("user32.dll", SetLastError = true)]
        private static extern IntPtr GetClipboardData(uint uFormat);
        [DllImport("user32.dll", SetLastError = true)]
        private static extern IntPtr SetClipboardData(uint uFormat, IntPtr hMem);
        [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern uint RegisterClipboardFormat(string lpszFormat);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern IntPtr GlobalAlloc(uint uFlags, UIntPtr dwBytes);
        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern IntPtr GlobalLock(IntPtr hMem);
        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool GlobalUnlock(IntPtr hMem);
        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern IntPtr GlobalFree(IntPtr hMem);
        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern UIntPtr GlobalSize(IntPtr hMem);

        public static bool OpenWithRetry(IntPtr hwnd)
        {
            for (int attempt = 0; attempt < 10; attempt++)
            {
                if (OpenClipboard(hwnd)) return true;
                Thread.Sleep(25);
            }
            return false;
        }

        // Stores bytes as a clipboard format. The clipboard must be open.
        private static bool SetRaw(uint format, byte[] bytes)
        {
            IntPtr h = GlobalAlloc(GMEM_MOVEABLE, new UIntPtr((uint)bytes.Length));
            if (h == IntPtr.Zero) return false;
            IntPtr p = GlobalLock(h);
            if (p == IntPtr.Zero)
            {
                GlobalFree(h);
                return false;
            }
            Marshal.Copy(bytes, 0, p, bytes.Length);
            GlobalUnlock(h);
            if (SetClipboardData(format, h) == IntPtr.Zero)
            {
                GlobalFree(h);
                return false;
            }
            return true;
        }

        private static byte[] UnicodeBytes(string text)
        {
            return Encoding.Unicode.GetBytes(text + "\0");
        }

        private static byte[] AnsiBytes(string text)
        {
            return Encoding.GetEncoding(1252).GetBytes(text + "\0");
        }

        public static uint FormatId(string name)
        {
            return RegisterClipboardFormat(name);
        }

        public static bool IsFormatAvailable(string name)
        {
            return IsClipboardFormatAvailable(RegisterClipboardFormat(name));
        }

        // Reads CF_UNICODETEXT, or null if unavailable.
        public static string GetUnicodeText(IntPtr hwnd)
        {
            if (!IsClipboardFormatAvailable(CF_UNICODETEXT)) return null;
            if (!OpenWithRetry(hwnd)) return null;
            try
            {
                IntPtr h = GetClipboardData(CF_UNICODETEXT);
                if (h == IntPtr.Zero) return null;
                IntPtr p = GlobalLock(h);
                if (p == IntPtr.Zero) return null;
                try
                {
                    return Marshal.PtrToStringUni(p);
                }
                finally
                {
                    GlobalUnlock(h);
                }
            }
            finally
            {
                CloseClipboard();
            }
        }

        // Reads a registered format's raw bytes (NUL terminator included), or null.
        public static byte[] GetFormatBytes(IntPtr hwnd, string name)
        {
            uint fmt = RegisterClipboardFormat(name);
            if (!IsClipboardFormatAvailable(fmt)) return null;
            if (!OpenWithRetry(hwnd)) return null;
            try
            {
                IntPtr h = GetClipboardData(fmt);
                if (h == IntPtr.Zero) return null;
                int size = (int)GlobalSize(h).ToUInt32();
                IntPtr p = GlobalLock(h);
                if (p == IntPtr.Zero) return null;
                try
                {
                    byte[] buf = new byte[size];
                    Marshal.Copy(p, buf, 0, size);
                    return buf;
                }
                finally
                {
                    GlobalUnlock(h);
                }
            }
            finally
            {
                CloseClipboard();
            }
        }

        // Replaces the clipboard with only CF_UNICODETEXT text (test helper).
        public static bool SetText(IntPtr hwnd, string text)
        {
            if (!OpenWithRetry(hwnd)) return false;
            try
            {
                if (!EmptyClipboard()) return false;
                return SetRaw(CF_UNICODETEXT, UnicodeBytes(text));
            }
            finally
            {
                CloseClipboard();
            }
        }

        public static string TryConvertClipboard(IntPtr hwnd)
        {
            try
            {
                foreach (string name in StudioFormats)
                {
                    if (IsFormatAvailable(name)) return "skip: already Studio format";
                }
                if (!IsClipboardFormatAvailable(CF_UNICODETEXT)) return "skip: no text";

                if (!OpenWithRetry(hwnd)) return "error: could not open clipboard";
                string text;
                try
                {
                    text = null;
                    IntPtr h = GetClipboardData(CF_UNICODETEXT);
                    if (h != IntPtr.Zero)
                    {
                        IntPtr p = GlobalLock(h);
                        if (p != IntPtr.Zero)
                        {
                            try { text = Marshal.PtrToStringUni(p); }
                            finally { GlobalUnlock(h); }
                        }
                    }
                }
                finally
                {
                    CloseClipboard();
                }
                if (text == null) return "skip: no text";

                ConvertResult result = RungConverter.Convert(text);
                if (result == null) return "skip: not rung text";

                if (!OpenWithRetry(hwnd)) return "error: could not open clipboard for write";
                try
                {
                    if (!EmptyClipboard()) return "error: EmptyClipboard failed";
                    if (!SetRaw(CF_UNICODETEXT, UnicodeBytes(text)))
                        return "error: SetClipboardData(text) failed";
                    uint fmt = RegisterClipboardFormat(result.Format);
                    if (!SetRaw(fmt, AnsiBytes(result.Text)))
                        return "error: SetClipboardData(" + result.Format + ") failed";
                }
                finally
                {
                    CloseClipboard();
                }
                return "converted " + result.RungCount + " rung(s)";
            }
            catch (Exception ex)
            {
                return "error: " + ex.Message;
            }
        }

        // One-shot conversion using a temporary message-only owner window.
        public static string ConvertOnce()
        {
            using (OwnerWindow w = new OwnerWindow())
            {
                return TryConvertClipboard(w.Handle);
            }
        }
    }

    // Message-only window that can own the clipboard.
    public class OwnerWindow : NativeWindow, IDisposable
    {
        public OwnerWindow()
        {
            CreateParams cp = new CreateParams();
            cp.Parent = new IntPtr(-3); // HWND_MESSAGE
            CreateHandle(cp);
        }

        public virtual void Dispose()
        {
            if (Handle != IntPtr.Zero) DestroyHandle();
        }
    }

    public class ClipboardListener : OwnerWindow
    {
        private const int WM_CLIPBOARDUPDATE = 0x031D;

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool AddClipboardFormatListener(IntPtr hwnd);
        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool RemoveClipboardFormatListener(IntPtr hwnd);

        private Action<string> log;
        private bool registered;

        public ClipboardListener(Action<string> log)
        {
            this.log = log;
            registered = AddClipboardFormatListener(Handle);
            if (!registered) throw new InvalidOperationException("AddClipboardFormatListener failed");
        }

        protected override void WndProc(ref Message m)
        {
            if (m.Msg == WM_CLIPBOARDUPDATE)
            {
                string status;
                try { status = ClipboardIO.TryConvertClipboard(Handle); }
                catch (Exception ex) { status = "error: " + ex.Message; }
                if (log != null && (status.StartsWith("converted") || status.StartsWith("error")))
                {
                    try { log(status); } catch (Exception) { }
                }
            }
            base.WndProc(ref m);
        }

        public override void Dispose()
        {
            if (registered && Handle != IntPtr.Zero)
            {
                RemoveClipboardFormatListener(Handle);
                registered = false;
            }
            base.Dispose();
        }
    }
}
