# l5x-tools

Studio 5000 L5X tools for Claude Code:

- the L5X MCP server (`l5x-mcp`), bundled through `mcpServers` in `.claude-plugin/plugin.json`, so Claude can read routines, tags, AOIs and so on from `.L5X` project exports;
- a viewer that draws ladder logic (RLL) and structured text (ST) the way Studio 5000 shows them, in the transcript and in a pane.

## Related tools

- [l5x-mcp](https://github.com/zwood16/l5x-mcp): the MCP server this plugin bundles.
    - [py_l5x](https://github.com/zwood16/py_l5x): the L5X parser used by the L5X MCP server.
- [studio5000-docs-mcp](https://github.com/zwood16/studio5000-docs-mcp): An MCP server for reading the Studio 5000 documentation

## Requirements

- Claude Code with plugin hooks modules. The mod API this plugin uses is early access and may change.
- `uv` installed and on `PATH`. The bundled server is started with `uvx`, which downloads the server and its dependencies on first use.
    - Windows: `winget install --id=astral-sh.uv -e`, or `powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"`
    - Linux and macOS: `curl -LsSf https://astral.sh/uv/install.sh | sh`

The server reads `.L5X` files under the project folder Claude Code is started in. `.ACD` files cannot be read: export them to `.L5X` from Studio 5000 first (File > Save As, type L5X).

## Options

Set these in the plugin's configuration menu (`/config`, or `/plugin` and choose this plugin). Changing one reloads the plugin.

- `read_only` (default off): expose only the L5X read tools, with no edits and no component-file writes.
- `l5xServer` (default `l5x`): only needed if you registered an L5X MCP server yourself (see `claude mcp list`) under another name. The bundled server is always recognised. The viewer also accepts tools from a server with this name; characters other than letters, digits, `_` and `-` are replaced by `_`, as Claude Code does for MCP tool names.

- `vscode_inline_columns` (default `0`): the width, in code-font columns, of rungs drawn inline in the VS Code extension. VS Code reports the chat width only once, so inline rungs may not fill a wide chat panel; set this (40 or more, for example 140) to use the room. `0` uses the reported width. The `/ladder` pane follows its own width and needs no setting.
- `inline_routine_reads` (default off): also draw every `get_routine_logic` call inline in the conversation. Off, only `show_ladder` draws inline; routine reads still update the `/ladder` pane.

If you have your own `l5x` server registered as well, both may run. The viewer accepts either, and looks up AOIs through the same server the routine came from.

## The viewer

- **Inline rendering:** when Claude draws rungs with `show_ladder` (or, with `inline_routine_reads` on, reads a routine with `get_routine_logic`), the rungs are drawn in the transcript at the full width of the window: description text over contacts and coils, instruction boxes with operand rows, branches, and right-justified outputs. Rungs that are too wide wrap with a dashed connector. Press ctrl+o to see the raw tool output instead.
- **Add-On Instructions:** AOIs are drawn with their real parameters, using `list_aois` and `get_aoi`. Source-protected AOIs are drawn with their parameters; source-protected routines can't be shown (their logic is encoded).
- **Descriptions and values:** descriptions fall back to the data type's description when the tag has none. Timer/counter `?` Preset/Accum show their values when Claude reads the routine with `include_values` (offline snapshot values from the export, not live).
- **Errors:** a rung that does not parse, or that uses an instruction the project does not know, is drawn in red with a `✗` and the reason under it.
- **Copy:** every rung has a `Copy rung N` button, and the header has `Copy all`. They copy the rung text in L5X neutral form. Studio 5000 won't paste plain text as rungs; run the [Studio Clipboard Converter](tools/studio-clipboard/README.md) on the Windows machine with Studio (including a VM over RDP) and the copied rungs paste with Ctrl+V.
- **Compact:** the `Compact` / `Normal` button in the header switches to a narrower layout (short operand labels, shorter descriptions). The choice is remembered.
- **`/ladder`:** opens a side pane with the most recent routine read or proposed rungs, paged for long routines.
- **`show_ladder`:** a tool Claude can call to show rungs it proposes (or structured text) before writing them. It reports rung text that does not parse back to Claude. An optional `path` lets it check unknown instructions against the project's AOIs. To show existing logic, Claude passes `routine` (with `program` or `aoi`, and optionally `start_rung`, `end_rung` and `path`) instead of rungs; the plugin reads the routine itself and draws it.
- Structured text is shown with syntax colouring.
- **VS Code extension:** VS Code does not draw a monospace font for styled text, so there each rung's diagram is drawn in a code block (comments stay green above it, errors red below), and structured text is a plain code block. Operand colouring inside the diagram is not shown there.

Operand labels and pins were checked against the Studio 5000 v38 help. The placement of outputs at the right rail is a best guess for the less common instructions.

## Developing

- Load from a folder: `claude --plugin-dir <this folder>`. Saving a file reloads the hooks module.
- Run the tests: `claude plugin test <this folder>`. Check the manifest and types: `claude plugin validate <this folder>`.
- Source: `hooks/register.tsx` (hooks, pane, tool), `src/rll/` (parser, catalog, layout), `src/st/` (ST highlighter), `src/model.ts`.
- `example-images/` (git-ignored) is the place for local reference screenshots; it is not published.
