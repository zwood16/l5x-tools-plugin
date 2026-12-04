# L5X Tools

`l5x-tools` is a Claude Code plugin for working with Studio 5000 Logix Designer projects exported as `.L5X` files. It includes:

- **The [L5X MCP server](https://github.com/zwood16/l5x-mcp)**, `l5x-mcp`.
    - Claude can explore tasks, programs, routines, tags, UDTs, AOIs and I/O modules, read logic, and find cross-references without reading the large raw XML.
    - Claude can also edit projects and create L5X import files for routines, programs and other components. Edits are always written to a new `.L5X` file.
- **A ladder and structured text viewer.** The viewer draws ladder logic (RLL) and structured text (ST) inline in the conversation, laid out the way Studio 5000 shows them.

Optional extra: [Logix Clipboard](https://github.com/zwood16/logix-clipboard), a separate Windows listener that lets you paste rungs copied from the viewer into Studio 5000.

> [!NOTE]
> The viewer draws ladder (RLL) and structured text (ST) routines only. It does not draw function block diagrams (FBD) or sequential function charts (SFC), although the MCP server can read and edit them.
>
> The plugin uses Claude Code's plugin hooks modules, which are early access and may change.
>
> This project is not affiliated with Rockwell Automation.

## Quick Start

### Requirements

- [Claude Code](https://docs.claude.com/en/docs/claude-code) with plugin hooks modules.
- [uv](https://docs.astral.sh/uv/getting-started/installation/). The plugin starts the bundled server with `uvx l5x-mcp@<version>`. On first use, uv downloads `l5x-mcp` and its dependencies from PyPI, including [py_l5x](https://github.com/zwood16/py_l5x). The version is pinned in `.claude-plugin/plugin.json` and changes with plugin releases.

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

To run the plugin from a clone instead, see [Install From Source](#install-from-source).

Start `claude` in the folder that holds your `.L5X` exports. The server finds `.L5X` files anywhere under that folder and re-reads a file when it changes, so it picks up a new export from Studio 5000 without a restart.

The server cannot read `.ACD` files. Export them to `.L5X` from Studio 5000 first, with File > Save As and the L5X file type, or use [acd-auto-export](https://github.com/zwood16/acd-auto-export) to export them automatically.

## Configuration

Set these options in the plugin's configuration menu: run `/config`, or run `/plugin` and choose this plugin. Changing an option reloads the plugin.

| Option                  | Default  | Meaning                                                                                                                                                                                                                                                                    |
| ----------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `read_only`             | off      | Expose only the L5X read tools. Claude cannot edit projects or write component files.                                                                                                                                                                                      |
| `inline_routine_reads`  | off      | Draw every routine the server reads with `get_routine_logic` inline in the conversation. When off, the viewer draws rungs only when Claude calls `show_ladder`.                                                                                                            |
| `ladder_density`        | `normal` | `normal` or `compact`. Compact draws narrower rungs. It uses short operand labels in instruction boxes, wraps descriptions at 16 characters with at most 2 lines, and draws tighter boxes. Normal wraps descriptions at 20 characters with at most 3 lines.                |
| `ladder_render_vscode`  | `svg`    | How VS Code draws rungs. `svg` draws vector images scaled to the panel. `code` draws monospace code blocks. `text` draws styled text, which is misaligned in VS Code's proportional font. See [VS Code and Claude Desktop](#vs-code-and-claude-desktop).                   |
| `ladder_render_desktop` | `svg`    | How Claude Desktop draws rungs. `svg` draws vector images scaled to the chat column. `code` draws monospace code blocks. `text` draws styled monospace text at the width Desktop reports when drawing, so rungs are cut off if the chat column narrows afterwards.         |
| `vscode_inline_columns` | `0`      | Width of rungs drawn inline in the VS Code extension, in code-font columns. `0` uses the width VS Code reports. See [VS Code and Claude Desktop](#vs-code-and-claude-desktop).                                                                                             |
| `l5xServer`             | `l5x`    | Set this only if you registered an L5X MCP server yourself under another name. `claude mcp list` shows the names. The viewer then also accepts that server's tools. Characters other than letters, digits, `_` and `-` become `_`, as Claude Code does for MCP tool names. |

The viewer always recognizes the bundled server. If you also registered your own `l5x-mcp` server, both run, and the viewer accepts either.

### Colors

Every ladder and structured text color is an option in `/config`. Each takes a hex color, `#rrggbb` or `#rgb`, or one of `black`, `red`, `green`, `yellow`, `blue`, `magenta`, `cyan`, `white`, `gray` or `grey`. An empty option uses the default. The viewer ignores an invalid value and reports it to Claude in the `show_ladder` result.

| Option               | Default   | Colors                                                                                                                                |
| -------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `color_wire`         | (default) | Wires, symbols and plain text. When empty, the terminal's default text color, or the theme foreground in the VS Code and Desktop SVG. |
| `color_mnemonic`     | (default) | Instruction names, in bold. When empty, the wire color.                                                                               |
| `color_operand`      | `#ff8c1a` | Tag operands.                                                                                                                         |
| `color_literal`      | `#ff8c1a` | Numeric literals.                                                                                                                     |
| `color_description`  | (dimmed)  | Tag descriptions above instructions.                                                                                                  |
| `color_rung_comment` | `#3fbf3f` | Rung comments.                                                                                                                        |
| `color_rung_number`  | (dimmed)  | Rung numbers.                                                                                                                         |
| `color_error`        | `#ff5555` | Rung errors.                                                                                                                          |
| `color_st_keyword`   | `#569cd6` | ST keywords, in bold.                                                                                                                 |
| `color_st_comment`   | `#3fbf3f` | ST comments.                                                                                                                          |
| `color_st_string`    | `#ce9178` | ST strings.                                                                                                                           |
| `color_st_number`    | `#b5cea8` | ST numbers.                                                                                                                           |
| `color_st_call`      | `#dcdcaa` | ST function and instruction calls.                                                                                                    |

- In the SVG, an empty `color_wire` follows the light or dark theme. A color you set applies to both themes, so pick one that reads on both.
- Descriptions and rung numbers are dimmed when their option is empty. Set a color to draw them at full strength.
- VS Code draws ST as a plain code block, so the ST colors do not apply there.

## MCP Server

The bundled server is [`l5x-mcp`](https://github.com/zwood16/l5x-mcp). It gives Claude Code tools to navigate and edit L5X projects and to generate L5X component exports.

See the [`l5x-mcp` README](https://github.com/zwood16/l5x-mcp) for its configuration and usage.

## The Viewer

The viewer is a tool Claude uses to draw ladder logic or structured text that it reads or writes. For structured text, the viewer adds syntax highlighting and Studio 5000 line numbers. For ladder logic, it turns the L5X neutral text into rungs laid out the way Studio 5000 Logix Designer draws them.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/example-rungs-dark.svg">
  <img alt="Four example rungs drawn by show_ladder: a start/stop seal-in, a TON jam timer, a latch/unlatch branch, and an ADD and GEQ counter branch" src="docs/images/example-rungs-light.svg">
</picture>

_Example ladder rungs drawn by the SVG renderer._

Every drawing has copy buttons for its text and rungs. You can paste structured text anywhere, but Studio 5000 does not paste plain text as rungs in the ladder editor. The optional [Logix Clipboard](https://github.com/zwood16/logix-clipboard) listener lets you paste copied rungs into the Logix Designer ladder editor with Ctrl+V.

Without Logix Clipboard, paste a rung into Studio 5000 Logix Designer this way:

1. Copy a rung from Claude Code. The copy is the rung in Rockwell's neutral text format.
2. In Studio 5000's ladder editor, double-click the rung number. The rung text edit bar opens at the top of the ladder editor.
3. In the dropdown, select `Neutral Text`. This is the format the L5X files use.
4. Paste the rung and accept the edit. The rung updates.

### Details

Claude calls the `show_ladder` tool to draw logic in the conversation.

- **Proposed logic.** Claude passes rungs or structured text it proposes, so you can review them before Claude writes them.
- **Existing logic.** Claude passes `routine`, with `program` or `aoi`. It can also pass `start_rung`, `end_rung` and `path`. The plugin then reads the routine and draws it.
- **Line numbers.** For structured text that replaces part of an existing routine, Claude passes `start_line`, the `get_routine_logic` number of the first line. The default is 0. The drawing then carries the routine's real line numbers.
- **Parse errors.** The tool reports rung text that does not parse back to Claude, so Claude can fix the rung and draw it again.

How the viewer draws rungs:

- **Layout.** Rungs fill the width of the window, with description text over contacts and coils, instruction boxes with operand rows, branches, and outputs aligned to the right rail. A rung too wide for the window wraps with a dashed connector. Press Ctrl+O to see the raw tool output instead.
- **Add-On Instructions.** The viewer draws AOIs with their real parameters, using `list_aois` and `get_aoi`. It draws source-protected AOIs with their parameters. It cannot show source-protected routines, because their logic is encoded.
- **Descriptions and values.** When a tag has no description, the viewer uses its data type's description. A timer or counter `?` Preset or Accum shows a value when Claude reads the routine with `include_values`. These are offline snapshot values from the export, not live values.
- **Errors.** A rung that does not parse, or that uses an instruction the project does not define, is drawn in red with a `✗` and the reason under it.
- **Structured text.** ST has syntax coloring. Line numbers match Studio 5000's editor, which counts from 1. The L5X and `l5x-mcp` count ST lines from 0, so the viewer adds 1. A routine's line 50 is drawn as 51, and `start_line` takes the 0-based number. Rung numbers are unchanged, because Studio also numbers rungs from 0.
- **Copy.** Every rung has a `Copy rung N` button, and the header has `Copy all`. Rungs are copied as L5X neutral text. To paste them into Studio 5000, follow the steps above or use [Logix Clipboard](https://github.com/zwood16/logix-clipboard).
- **Compact.** Set `ladder_density` to `compact` for shorter operand labels and shorter descriptions.

Operand labels and pins were checked against the Studio 5000 v38 help. For the less common instructions, which outputs sit at the right rail is a best guess.

### VS Code and Claude Desktop

The VS Code extension does not use a monospace font for styled text, and Claude Desktop cuts wide text lines at the chat column. So by default, with `ladder_render_vscode` and `ladder_render_desktop` set to `svg`, both apps draw each rung's diagram as a vector image. The image uses the same colors as the terminal. Comments stay green above the image, and errors stay red below it. VS Code shows structured text as a plain code block, and Desktop shows it as styled text. Set the option for your app to `code` to draw rungs as code blocks, which lose the operand coloring, or to `text` for styled text, which is misaligned in VS Code.

VS Code reports the chat width only once, so inline rungs do not fill a chat panel you widen later. Set `vscode_inline_columns` to 40 or more, for example 140, to use the room.

## Development

### Install From Source

```bash
git clone https://github.com/zwood16/l5x-tools-plugin
cd l5x-tools-plugin
claude --plugin-dir .
```

Saving a file reloads the hooks module.

- `hooks/register.tsx`: hooks, inline drawing and the `show_ladder` tool.
- `src/rll/`: rung parser, instruction catalog, layout and SVG renderer.
- `src/st/`: structured text highlighter.
- `src/model.ts`: the shared model.
- `src/palette.ts`: the color options and their defaults.
- `docs/images/`: the README's example rungs.
- `example-images/` is git-ignored. Keep local reference screenshots there; they are not published.

### Running Tests

```bash
claude plugin test .
claude plugin validate .
```

`claude plugin test` runs the tests. `claude plugin validate` checks the manifest and types.
