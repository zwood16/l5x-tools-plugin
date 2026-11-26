# Pasting rungs into Studio 5000: findings and plan

Status: implemented as the clipboard listener in [tools/studio-clipboard](../../tools/studio-clipboard/README.md)
(plan step 3, which also covers step 2). Verified on 2026-11-26: plain-text rungs pasted into Studio, both
copied locally and copied on Linux and sent over RDP. Studio pastes its format even with plain text on the
clipboard too. This file keeps the research and the original plan.
Tested against Logix Designer v37.11 (5069-L310ERMS3 project) on Windows 11.

## Problem

The viewer's `Copy rung N` / `Copy all` buttons put L5X neutral text (`XIC(a)OTE(b);`) on the
clipboard as plain text. Studio 5000 won't paste it. Rungs copied *in* Studio paste fine, but stop
working once they are round-tripped through any other app (e.g. Notepad).

## Findings

### What Studio puts on the clipboard

A rung copy in Studio registers these formats (dumped with `dump_clip.ps1`):

| Format | Contents |
|---|---|
| `CF_TEXT` / `CF_UNICODETEXT` | `XIC(resetRobotFault)[TON(faultResetTimer,?,?),...];` (parens) |
| `Neutral Text Rung` (1 rung) | Same text with **braces**: `XIC{resetRobotFault}[TON{faultResetTimer,?,?},...];` |
| `Neutral Text Multiple Rungs` (2+ rungs) | Same, several rungs on one line |
| `Logix Designer Ladder Element Ver 25` | Binary MFC CArchive (`CRung`, `CWire`, `CIns`, ...) |
| `RSLogix5000 Ladder Element Ver 17.01` / `... Ver` | Older binary variants |
| `CF_HDROP` | Scrap file `%TEMP%\RSLogix 5000 RLL Scrap '<text>...'.shs` |

On paste, Studio ignores plain text. Another app re-copying the text writes back only `CF_TEXT`, so
nothing pasteable is left.

### What we verified by writing the clipboard ourselves (`set_clip.ps1`)

Writing **only** the neutral text format (no binary, no scrap file, no plain text) pastes
correctly, and the text is genuinely parsed. Edits to it (a branch leg removed, expressions/strings/
indices changed) showed up in the pasted logic.

Format rules:

- Format name: `Neutral Text Rung` for one rung, `Neutral Text Multiple Rungs` for several.
- Encoding: ANSI (cp1252), NUL-terminated.
- Each rung ends in `;` followed by 3 spaces. Multiple rungs are joined on one line:
  `JSR{SequenceRoutine,0};   XIC{a_bool}[OTE{a_value}];   MOVE{10,a_2d_array[0,1]};   `
- Only the parentheses that wrap an **instruction's operand list** become `{` `}`.
  - Parentheses inside expressions stay: `CPT{a_dint,(a_timer.ACC + 5) * 2.0}`
  - Parentheses inside string literals stay: `MOVE{'Pasted (test)',a_string}`
  - Branches and array subscripts keep `[ ]`: `a_2d_array[1,0]`
- `?` operands (e.g. TON preset/accum) paste as 0.

Not verified / not covered:

- **Rung comments** are not in the text formats. They would only travel via the binary format,
  which we haven't decoded.
- Instructions with unusual operand syntax (AOI calls, ST-style operands, `GSV`/`SSV` class names)
  have not been tested.

### Copying from Linux over RDP

The workflow: Claude runs on Linux, and Studio runs in a Windows VM reached over RDP.

Neither RDP client carries the custom format. After copying a rung in Studio inside the VM,
`wl-paste --list-types` on Linux showed:

- **Remmina:** `text/uri-list`, `x-special/gnome-copied-files`, `x-special/mate-copied-files`,
  `image/bmp`. Only the scrap-file drop and an image came across, and the text formats were missing.
- **FreeRDP:** text types (`text/plain`, `UTF8_STRING`, ...), image types, `text/uri-list`, and
  `x-special/freerdp-clipboard-update-*`. There was no `Neutral Text Rung`.

So the custom format can't be produced from Linux. Plain text is the only thing that reliably
crosses RDP, and the conversion has to happen on the Windows side.

## Plan

### 1. Converter (shared logic)

This is a pure function: L5X neutral text → Studio neutral text.

- Walk the text and track nesting depth and quoted strings (`'...'`).
- An `(` directly after an instruction mnemonic (identifier at depth 0 of an operand list, i.e.
  not inside another instruction's operands) opens an operand list, so emit `{` and push a marker.
  Its matching `)` emits `}`.
- Any other `(`/`)` (inside an operand: expressions, function calls like `ABS(x)`) is copied
  unchanged. Quoted strings are copied verbatim.
- Normalise rung terminators to `;   ` (semicolon + 3 spaces) and join rungs on one line.
- Unit-test against the captured samples above.

Possible need: the same converter in TypeScript (plugin) and in PowerShell/C# (VM listener). Keep the
spec in this file as the single source of truth.

### 2. Windows-native copy (plugin running on Windows)

- On Windows, the Copy buttons also write `Neutral Text Rung` / `Neutral Text Multiple Rungs`
  through a native helper, either a PowerShell call (no build, ~0.5–1 s startup) or a small bundled
  exe (fast, but must be built and shipped).
- Keep plain text on the clipboard too, so pasting into other apps still works. Verify that Studio
  still pastes with both present.
- Non-Windows: keep the current plain-text copy.

### 3. VM-side clipboard listener (Linux → RDP → Studio)

- Plugin on Linux copies plain text with a marker, e.g. a first line `L5XRUNG:` (exact marker
  TBD; it must survive RDP text transfer and not collide with real logic).
- A small listener on the VM (`AddClipboardFormatListener`, PowerShell or C#, set to start at logon)
  sees the marker, strips it, converts the text, and rewrites the clipboard as the neutral format
  (+ plain text without the marker).
- It must run **in the interactive desktop session**. A process started over SSH/Herdr can't reach
  the user's clipboard.
- Alternative/fallback: a hotkey that converts whatever is on the clipboard on demand, so the
  marker isn't needed.
- The user then presses Ctrl+V in Studio as normal.

## Tools in this folder

- `dump_clip.ps1 [-OutDir dir]`: lists every clipboard format and dumps each to `<id>_<name>.bin`.
- `set_clip.ps1 -Neutral '<text>' [-Format 'Neutral Text Multiple Rungs'] [-Plain '<text>']`:
  empties the clipboard and writes the given formats.

Both use Win32 clipboard APIs and must run in an STA PowerShell in the interactive session:

```powershell
powershell -NoProfile -STA -ExecutionPolicy Bypass -File .\docs\clipboard\dump_clip.ps1
powershell -NoProfile -STA -ExecutionPolicy Bypass -File .\docs\clipboard\set_clip.ps1 `
  -Neutral 'XIC{a_bool}OTE{a_value};   '
```
