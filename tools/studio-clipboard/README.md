# Studio Clipboard Converter

A small Windows background tool that lets you paste rung text copied from anywhere (the viewer's
Copy buttons, an L5X file, chat, or another computer over RDP) straight into Studio 5000.

Studio 5000 ignores plain text when pasting rungs. It only pastes from its own clipboard formats,
`Neutral Text Rung` / `Neutral Text Multiple Rungs`. This tool watches the clipboard, and when the plain text is valid L5X rung text,
it adds Studio's format alongside it. The plain text stays, so pasting into other apps is unchanged.

```
copy rung text (any app, any OS) → plain text on the Windows clipboard
    → listener converts it → Ctrl+V in Studio 5000
```

It must run on the Windows machine where Studio 5000 runs, in your logged-in desktop session.
That includes a VM you reach over RDP: Linux RDP clients (Remmina, FreeRDP) only carry plain text,
and the listener converts it when it arrives.

## Usage

Requires Windows PowerShell 5.1 (built into Windows). No build step: the C# is compiled on start.

```powershell
# Install (or update): copy to %LOCALAPPDATA%\StudioClipboard, start at logon, start it now:
powershell -ExecutionPolicy Bypass -File tools\studio-clipboard\StudioClipboard.ps1 -Install

# Remove the shortcut, stop the running listener and delete the installed copy:
powershell -ExecutionPolicy Bypass -File tools\studio-clipboard\StudioClipboard.ps1 -Uninstall

# Show the script version, the installed version and whether a listener is running:
powershell -ExecutionPolicy Bypass -File tools\studio-clipboard\StudioClipboard.ps1 -Version

# Run the listener in the foreground (Ctrl+C to stop):
powershell -STA -ExecutionPolicy Bypass -File tools\studio-clipboard\StudioClipboard.ps1

# Convert what is on the clipboard right now, once:
powershell -ExecutionPolicy Bypass -File tools\studio-clipboard\StudioClipboard.ps1 -Once

# Show the conversion of some text without touching the clipboard:
powershell -ExecutionPolicy Bypass -File tools\studio-clipboard\StudioClipboard.ps1 -Test -InputText 'XIC(a)OTE(b);'
```

Install location: `%LOCALAPPDATA%\StudioClipboard\`. `-Install` copies `StudioClipboard.ps1` and
`StudioClipboard.cs` there (plus a `version.txt`) and points the Startup shortcut at that copy, so
moving the repository or updating the plugin doesn't break the installed listener.

To update, run `-Install` again from the new copy. It stops the running listener, replaces the
installed files and restarts it, and prints `Installed`, `Updated from version X to Y` or
`Reinstalled`. Use `-Version` to compare the script and installed versions.

Only one listener runs at a time. A second start exits with `Already running`.

Log: `%LOCALAPPDATA%\StudioClipboard\log.txt` (start-up, conversions and errors; truncated at 1 MB).

## What it converts

The input is L5X neutral rung text: one or more rungs, separated by `;` and/or newlines.

```
XIC(a_bool)[OTE(a_value),CPT(a_dint,(a_timer.ACC + 5) * 2.0)];
MOVE('Text (x)',a_string);
```

becomes (`Neutral Text Multiple Rungs`, ANSI, NUL-terminated):

```
XIC{a_bool}[OTE{a_value},CPT{a_dint,(a_timer.ACC + 5) * 2.0}];   MOVE{'Text (x)',a_string};   
```

- Only the parentheses around an instruction's operand list become braces. Parentheses in
  expressions and string literals, and `[ ]` for branches and array subscripts, are kept.
- Spaces between instructions are dropped. Spaces inside operands are kept.
- One rung uses `Neutral Text Rung`, and several rungs use `Neutral Text Multiple Rungs`.

Left alone:

- Text that isn't valid rung text: prose, code, unbalanced brackets, a newline inside an operand
  list, and so on. Nothing is changed.
- Studio's own copies (its formats are already present).

Limitations:

- Rung comments are not carried. Studio's text formats have no place for them.
- Studio's format is ANSI (Windows-1252). Characters outside it, in string literals, become `?`.
- When text is converted, the clipboard is rewritten with just the plain text and Studio's format.
  Other formats the source app added (e.g. HTML) are dropped. This only happens for valid rung text.

## Files

- `StudioClipboard.cs`:
  - `RungConverter`: the text conversion.
  - `ClipboardIO`: raw Win32 clipboard access.
  - `ClipboardListener`: a message-only window registered with `AddClipboardFormatListener`.
- `StudioClipboard.ps1`: the entry point and its modes.
- `test.ps1`: converter tests, which don't touch the clipboard.
  `powershell -NoProfile -ExecutionPolicy Bypass -File tools\studio-clipboard\test.ps1`
- `test-clipboard.ps1`: integration tests. They overwrite the clipboard and start/stop a listener.
  `powershell -NoProfile -STA -ExecutionPolicy Bypass -File tools\studio-clipboard\test-clipboard.ps1`
- `test-install.ps1`: tests `-Install`, `-Uninstall` and `-Version` using temp directories. It stops
  any running listener.
  `powershell -NoProfile -ExecutionPolicy Bypass -File tools\studio-clipboard\test-install.ps1`
- `debug/dump_clip.ps1 [-OutDir dir]`: lists every clipboard format and dumps each to
  `<id>_<name>.bin`. Use it to see what an app (such as Studio) puts on the clipboard.
  `powershell -NoProfile -STA -ExecutionPolicy Bypass -File tools\studio-clipboard\debug\dump_clip.ps1`
- `debug/set_clip.ps1 -Neutral '<text>' [-Format 'Neutral Text Multiple Rungs'] [-Plain '<text>']`:
  empties the clipboard and writes the given formats by hand, without the converter.
  `powershell -NoProfile -STA -ExecutionPolicy Bypass -File tools\studio-clipboard\debug\set_clip.ps1 -Neutral 'XIC{a_bool}OTE{a_value};   '`
  Both must run in an STA PowerShell in the interactive desktop session.

Verified with Logix Designer v37.11 on Windows 11, pasting locally and from Linux over RDP.
