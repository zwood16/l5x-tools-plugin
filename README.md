# L5X Tools

`l5x-tools` is a Claude Code plugin for working with Studio 5000 Logix Designer projects exported as `.L5X` files. This includes:

- **The [L5X MCP server](https://github.com/zwood16/l5x-mcp)** (`l5x-mcp`).
    - Claude can explore tasks, programs, routines, tags, UDTs, AOIs and I/O modules, read logic, and find cross-references without reading the large raw XML.
    - It can also edit projects and create L5X import files for individual routines, programs, etc. These are always written to a new `.L5X` file.
- **A ladder and structured text viewer.** Ladder logic (RLL) and structured text (ST) are drawn the way Studio 5000 shows them, inline in the conversation.

Optional extra: [Logix Clipboard](#logix-clipboard-optional), a separate Windows listener that lets you paste rungs copied from the viewer straight into Studio 5000.

> [!NOTE]
> The viewer draws ladder (RLL) and structured text (ST) routines only. Function block diagrams (FBD) and sequential function charts (SFC) are not drawn, although the MCP server can read and edit them.
>
> The plugin uses Claude Code's plugin hooks modules, which are early access and may change.
>
> This project is not affiliated with Rockwell Automation in any way.

## Quick Start

### Requirements

- [Claude Code](https://docs.claude.com/en/docs/claude-code) with plugin hooks modules.
- [uv](https://docs.astral.sh/uv/getting-started/installation/). The bundled server is started with `uvx l5x-mcp@<version>`, which downloads `l5x-mcp` and its dependencies (including [py_l5x](https://github.com/zwood16/py_l5x)) from PyPI on first use. The version is pinned in `.claude-plugin/plugin.json` and moves with plugin releases.

### Install the Plugin

`l5x-tools` is published in the [zwood16-tools marketplace](https://github.com/zwood16/ai-plugins). Add the marketplace once, then install the plugin. In Claude Code:

```
/plugin marketplace add zwood16/ai-plugins
/plugin install l5x-tools@zwood16-tools
```

Or from a shell:

```bash
claude plugin marketplace add zwood16/ai-plugins
claude plugin install l5x-tools@zwood16-tools
```

Auto-update is off by default for third-party marketplaces. Turn it on in `/plugin` > **Marketplaces**, or update by hand with `/plugin marketplace update zwood16-tools`.

To run it from a clone instead, see [Install from source](#install-from-source).

Start `claude` in the folder that holds your `.L5X` exports. The server finds `.L5X` files anywhere under that folder and re-reads them when they change, so re-exporting from Studio 5000 is picked up without a restart.

`.ACD` files cannot be read. Export them to `.L5X` from Studio 5000 first (File > Save As, type L5X), or use [acd-auto-export](https://github.com/zwood16/acd-auto-export) to export them automatically.

## Configuration

Set these in the plugin's configuration menu (`/config`, or `/plugin` and choose this plugin). Changing one reloads the plugin.

| Option                  | Default | Meaning                                                                                                                                                                                                                                                           |
| ----------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `read_only`             | off     | Expose only the L5X read tools, with no edits and no component-file writes.                                                                                                                                                                                       |
| `inline_routine_reads`  | off     | Draw every routine the server reads (`get_routine_logic`) inline in the conversation. When off, rungs are only drawn inline when Claude calls `show_ladder`.                                                  |
| `ladder_density`        | `normal` | `normal` or `compact`. Compact draws rungs narrower: short operand labels in instruction boxes, descriptions wrapped at 16 characters and limited to 2 lines (normal: 20 and 3), and tighter boxes. |
| `ladder_render_vscode`  | `svg`   | How VS Code draws rungs: `svg` (vector images, scaled to the panel), `code` (monospace code blocks) or `text` (styled text, misaligned in VS Code's proportional font). Pick it in `/config`. See [VS Code and Desktop](#vs-code-and-claude-desktop). |
| `ladder_render_desktop` | `svg`   | How Claude Desktop draws rungs: `svg` (vector images, scaled to the chat column), `code` (monospace code blocks) or `text` (styled monospace text, laid out at the width Desktop reports when drawing, so it can be cut off if the chat column narrows afterwards). Pick it in `/config`. |
| `vscode_inline_columns` | `0`     | Width, in code-font columns, of rungs drawn inline in the VS Code extension. `0` uses the reported width. See [VS Code](#vs-code-and-claude-desktop).                                                                                                                                |
| `l5xServer`             | `l5x`   | Only needed if you registered an L5X MCP server yourself (see `claude mcp list`) under another name. The viewer also accepts that server's tools. Characters other than letters, digits, `_` and `-` are replaced by `_`, as Claude Code does for MCP tool names. |

The bundled server is always recognised. If you have your own `l5x-mcp` server registered as well, both may run. The viewer will accept either.

### Colors

Every ladder and structured text (ST) color is an option (set them in `/config`). Each takes a hex color (`#rrggbb` or `#rgb`) or one of `black`, `red`, `green`, `yellow`, `blue`, `magenta`, `cyan`, `white`, `gray`, `grey`; empty uses the default, and an invalid value is ignored (Claude is told in `show_ladder`'s result).

| Option                | Default   | Colors                                                   |
| --------------------- | --------- | -------------------------------------------------------- |
| `color_wire`          | (default) | Wires, symbols and plain text. Empty: the terminal's default text color, or the theme foreground in the VS Code and Desktop SVG. |
| `color_mnemonic`      | (default) | Instruction names (bold). Empty: same as wires.          |
| `color_operand`       | `#ff8c1a` | Tag operands.                                            |
| `color_literal`       | `#ff8c1a` | Numeric literals.                                        |
| `color_description`   | (dimmed)  | Tag descriptions above instructions.                     |
| `color_rung_comment`  | `#3fbf3f` | Rung comments.                                           |
| `color_rung_number`   | (dimmed)  | Rung numbers.                                            |
| `color_error`         | `#ff5555` | Rung errors.                                             |
| `color_st_keyword`    | `#569cd6` | ST keywords (bold).                                      |
| `color_st_comment`    | `#3fbf3f` | ST comments.                                             |
| `color_st_string`     | `#ce9178` | ST strings.                                              |
| `color_st_number`     | `#b5cea8` | ST numbers.                                              |
| `color_st_call`       | `#dcdcaa` | ST calls.                                                |

- In the SVG, an empty `color_wire` follows the theme (light or dark). A color you set applies to both light and dark themes, so pick one that reads on both.
- Descriptions and rung numbers are dimmed when empty; set a color to draw them at full strength.
- In VS Code, ST is drawn as a plain code block, so the ST colors do not apply there.

## MCP Server

The bundled server is [`l5x-mcp`](https://github.com/zwood16/l5x-mcp). Its README lists the read and write tools and explains how editing works. In short:

- Edits never modify the source project. Every change is written to a new `.L5X` file (in `l5x-mcp-output/` by default) that you open or import in Studio 5000.
- Logic is not checked by the tools. Open the result in Studio 5000 to verify it.

## The Viewer

| Tool           | Description                                                                                                                                                                                                                                                                                                       |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `show_ladder`  | A tool Claude calls to show rungs or structured text it proposes, before writing them. For structured text that replaces part of an existing routine, Claude passes `start_line` (the `get_routine_logic` number of the first line, default 0) so the drawing carries the routine's real line numbers. Rung text that does not parse is reported back to Claude. To show existing logic, Claude passes `routine` (with `program` or `aoi`, and optionally `start_rung`, `end_rung` and `path`) and the plugin reads and draws it. |

How rungs are drawn:

- **Inline rendering:** rungs are drawn at the full width of the window: description text over contacts and coils, instruction boxes with operand rows, branches, and right-justified outputs. Rungs that are too wide wrap with a dashed connector. Press ctrl+o to see the raw tool output instead.
- **Add-On Instructions:** AOIs are drawn with their real parameters, using `list_aois` and `get_aoi`. Source-protected AOIs are drawn with their parameters; source-protected routines can't be shown because their logic is encoded.
- **Descriptions and values:** descriptions fall back to the data type's description when the tag has none. Timer and counter `?` Preset/Accum show values when Claude reads the routine with `include_values`. These are offline snapshot values from the export, not live values.
- **Errors:** a rung that does not parse, or that uses an instruction the project does not know, is drawn in red with a `✗` and the reason under it.
- **Structured text:** shown with syntax colouring. Line numbers are drawn as Studio 5000's editor shows them, counting from 1. The L5X and `l5x-mcp` count ST lines from 0, so the viewer adds 1 (a routine's line 50 is drawn as 51; `start_line` is the 0-based number). Rung numbers are unchanged, as Studio numbers rungs from 0.
- **Copy:** every rung has a `Copy rung N` button, and the header has `Copy all`. They copy the rung text in L5X neutral form. Studio 5000 won't paste that as rungs on its own; see [Logix Clipboard](#logix-clipboard-optional).
- **Compact:** set `ladder_density` to `compact` for a narrower layout (short operand labels, shorter descriptions).

Operand labels and pins were checked against the Studio 5000 v38 help. The placement of outputs at the right rail is a best guess for the less common instructions.

### VS Code and Claude Desktop

The VS Code extension does not draw a monospace font for styled text, and Claude Desktop cuts wide text lines at the chat column. So by default (`ladder_render_vscode` and `ladder_render_desktop` = `svg`) each rung's diagram is drawn as a vector image on both, with the same colours as the terminal (comments stay green above it, errors red below). Structured text is a plain code block in VS Code and styled text on Desktop. Set the option for your surface to `code` to draw rungs as code blocks instead (operand colouring is not shown), or `text` for styled text (misaligned in VS Code today).

VS Code reports the chat width only once, so inline rungs may not fill a wide chat panel. Set `vscode_inline_columns` (40 or more, for example 140) to use the room.

## Logix Clipboard (Optional)

Studio 5000 won't paste plain text as ladder rungs, so rungs copied from the [viewer](#the-viewer) can't be pasted directly. [Logix Clipboard](https://github.com/zwood16/logix-clipboard) is a small PowerShell listener that watches the Windows clipboard. When you copy valid L5X rung text, it adds Studio's own rung format next to the text, and Ctrl+V in Studio pastes the rungs. Other text is left alone.

Install it on the Windows machine that runs Studio 5000. If Studio runs in a VM you reach over RDP, install it in the VM. Run this in PowerShell:

```powershell
powershell -ExecutionPolicy ByPass -c "irm https://raw.githubusercontent.com/zwood16/logix-clipboard/main/install.ps1 | iex"
```

The listener starts at logon. Run the same command again to update. If you installed the older Studio Clipboard Converter from this repository, the installer removes it. See the [Logix Clipboard README](https://github.com/zwood16/logix-clipboard) for uninstalling, what it converts and its limitations.

## Related Tools

The [zwood16-tools marketplace](https://github.com/zwood16/ai-plugins) also has these plugins:

- [logix-tag-mcp](https://github.com/zwood16/logix-tag-mcp): an MCP server that reads live tag values from a running Logix PLC. Claude reads the logic offline with `l5x-tools` and checks live values with `logix-tag-mcp`.
- [logix-help-mcp](https://github.com/zwood16/logix-help-mcp): an MCP server for reading the Studio 5000 Logix Designer help.

These Windows tools run alongside Studio 5000 and are not plugins:

- [acd-auto-export](https://github.com/zwood16/acd-auto-export): exports `.ACD` projects to `.L5X` with the Logix Designer SDK whenever the `.ACD` file changes.
- [logix-clipboard](https://github.com/zwood16/logix-clipboard): pastes rung text into Studio 5000. See [Logix Clipboard](#logix-clipboard-optional).

## Development

### Install from source

```bash
git clone https://github.com/zwood16/l5x-tools-plugin
cd l5x-tools-plugin
claude --plugin-dir .
```

Saving a file reloads the hooks module.

- `hooks/register.tsx`: hooks, inline drawing and the `show_ladder` tool.
- `src/rll/`: rung parser, instruction catalog and layout.
- `src/st/`: structured text highlighter.
- `src/model.ts`: the shared model.
- `example-images/` (git-ignored) is the place for local reference screenshots; it is not published.

### Running Tests

```bash
claude plugin test .
claude plugin validate .
```

`claude plugin test` runs the tests. `claude plugin validate` checks the manifest and types.
