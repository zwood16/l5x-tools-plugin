import { atom, read, update } from 'claude-code'
import type { CodeProps, ElementConstructor, Register, RenderElement, RenderSurface, SvgProps, TextProps } from 'claude-code'

import { linesToText, renderRung } from '../src/rll/layout'
import type { Line, Style } from '../src/rll/layout'
import { linesToSvg } from '../src/rll/svg'
import { highlightLines } from '../src/st/highlight'
import type { StKind } from '../src/st/highlight'
import { unknownWarning, aoiDefFrom, aoiNamesFrom, nonCatalogMnemonics, parseJsonText, proposeView, viewFromRoutineLogic } from '../src/model'
import type { LadderAoiDefs, LadderDensity, LadderView } from '../types'

// show_ladder always draws inline; routine reads only when the inline_routine_reads option is on.
let inlineRoutineReads = false
function drawsInline(tool: string): boolean {
  if (tool === TOOL_SHOW) return true
  return inlineRoutineReads && (tool === l5x.bundled.routine || tool === l5x.user.routine)
}

const PANE = 'ladder'
// VS Code reports widths in cells of its proportional body font, about 1.3x wider than the Code block's monospace
// cells (measured: a pane reporting 64 columns fits ~84 code characters). Keep 2 cells of slack.
const VSCODE_CELL_SCALE = 1.3
function vscodePaneColumns(reported: number): number {
  return Math.floor(reported * VSCODE_CELL_SCALE) - 2
}
// VS Code reports the transcript width once (it does not follow the chat panel), so the inline width is a setting;
// 0 uses the reported width.
let vscodeInlineColumns = 0
// How VS Code draws ladder: 'svg' (rungs as Svg images), 'code' (Code blocks) or 'text' (styled Text, misaligned in a
// proportional font). ST is Code in 'svg' and 'code'.
type VscodeRender = 'svg' | 'code' | 'text'
let vscodeRender: VscodeRender = 'svg'
// Svg source limit, in characters.
const SVG_MAX = 131072
const MAX_CALLS = 30
// A tree draws at most 100,000 characters; stop well short of that.
const CHAR_BUDGET = 60000
// The plugin's name: tools it registers are mcp__<plugin>__<name> (no API gives the name at register time).
const PLUGIN = 'l5x-tools' // state refs below must spell it as a literal
const TOOL_SHOW = `mcp__${PLUGIN}__show_ladder`
// MCP tool names of the L5X server, two families: the one bundled via plugin.json mcpServers (server key `l5x`; Claude Code names
// its tools mcp__plugin_<plugin>_<server>__<tool>) and a server the user registered under the l5xServer option.
type L5xNames = { routine: string; listAois: string; getAoi: string }
const l5x: { bundled: L5xNames; user: L5xNames } = {
  bundled: l5xNames(`plugin_${PLUGIN}_l5x`),
  user: l5xNames('l5x'),
}

// Claude Code replaces characters outside letters, digits, _ and - in a server name with _ (as far as I know;
// the typings do not say).
function l5xNames(server: string): L5xNames {
  const s = server.replace(/[^A-Za-z0-9_-]/g, '_')
  return { routine: `mcp__${s}__get_routine_logic`, listAois: `mcp__${s}__list_aois`, getAoi: `mcp__${s}__get_aoi` }
}

// Change a shape tag when the value's fields change: it declines what an
// earlier version stored, which outlives a reload.
const view = atom({ plugin: 'l5x-tools', key: 'view' } as const, null, { shape: 'ladder-view-2' })
const density = atom({ plugin: 'l5x-tools', key: 'density' } as const, 'normal', { shape: 'ladder-density-1' })
const calls = atom({ plugin: 'l5x-tools', key: 'calls' } as const, [], { shape: 'ladder-calls-1' })
const page = atom({ plugin: 'l5x-tools', key: 'page' } as const, 0, { shape: 'ladder-page-1' })

const RLL_STYLE: Record<Style, Record<string, unknown>> = {
  wire: {},
  symbol: {},
  plain: {},
  mnemonic: { bold: true },
  operand: { color: '#ff8c1a' },
  literal: { color: '#ff8c1a' },
  desc: { dimColor: true },
  comment: { color: '#3fbf3f' },
  rungNo: { dimColor: true },
  error: { color: '#ff5555' },
}

const ST_STYLE: Record<StKind, Record<string, unknown>> = {
  keyword: { color: '#569cd6', bold: true },
  comment: { color: '#3fbf3f' },
  string: { color: '#ce9178' },
  number: { color: '#b5cea8' },
  call: { color: '#dcdcaa' },
  operator: {},
  plain: {},
}

// The element constructors come from $.ui.resolve(e); a loose type keeps the helpers simple.
type Ctor = ElementConstructor<TextProps>

function rllLine(Text: Ctor, line: Line, mono: TextProps) {
  if (line.length === 0) return <Text {...mono}> </Text>
  return (
    <Text wrap="truncate-end" {...mono}>
      {line.map(s => (
        <Text {...RLL_STYLE[s.style]} {...mono}>{s.text}</Text>
      ))}
    </Text>
  )
}

// vscode paints mono Text in a proportional font, so a rung draws as one Code (monospace) between its leading comment
// lines and trailing error lines, which stay Text.
function rungBlockVscode(Text: Ctor, Code: ElementConstructor<CodeProps>, lines: Line[]): RenderElement[] {
  const only = (l: Line, style: Style) => {
    const real = l.filter(s => s.text.trim() !== '')
    return real.length > 0 && real.every(s => s.style === style)
  }
  let start = 0
  while (start < lines.length && only(lines[start] as Line, 'comment')) start++
  let end = lines.length
  while (end > start && only(lines[end - 1] as Line, 'error')) end--
  const plain = (l: Line) => l.map(s => s.text).join('')
  const out: RenderElement[] = []
  lines.slice(0, start).forEach(l => out.push(<Text {...RLL_STYLE.comment}>{plain(l).trimStart()}</Text>))
  const middle = lines.slice(start, end)
  if (middle.length > 0) out.push(<Code source={linesToText(middle)} />)
  lines.slice(end).forEach(l => out.push(<Text {...RLL_STYLE.error}>{plain(l).trimStart()}</Text>))
  return out
}

// Like rungBlockVscode, but the middle lines draw as one Svg. A rung whose SVG is too large falls back to Code.
function rungBlockSvg(
  Text: Ctor,
  Svg: ElementConstructor<SvgProps>,
  Code: ElementConstructor<CodeProps>,
  lines: Line[],
  rung: { number?: number; text: string },
): RenderElement[] {
  const only = (l: Line, style: Style) => {
    const real = l.filter(s => s.text.trim() !== '')
    return real.length > 0 && real.every(s => s.style === style)
  }
  let start = 0
  while (start < lines.length && only(lines[start] as Line, 'comment')) start++
  let end = lines.length
  while (end > start && only(lines[end - 1] as Line, 'error')) end--
  const plain = (l: Line) => l.map(s => s.text).join('')
  const out: RenderElement[] = []
  lines.slice(0, start).forEach(l => out.push(<Text {...RLL_STYLE.comment}>{plain(l).trimStart()}</Text>))
  const middle = lines.slice(start, end)
  if (middle.length > 0) {
    const { svg } = linesToSvg(middle)
    if (svg.length > SVG_MAX) out.push(<Code source={linesToText(middle)} />)
    else {
      const alt = rung.number !== undefined ? `Rung ${rung.number}: ${rung.text}` : `Rung: ${rung.text}`
      // No width/height: the surface draws the SVG at its own size and shrinks it to fit a narrower chat panel.
      out.push(<Svg source={svg} alt={alt} />)
    }
  }
  lines.slice(end).forEach(l => out.push(<Text {...RLL_STYLE.error}>{plain(l).trimStart()}</Text>))
  return out
}

// One Code for ST lines; startLine only when the line numbers run on without a gap.
function stCodeVscode(Code: ElementConstructor<CodeProps>, lines: { number: number; text: string }[]): RenderElement {
  const first = lines[0]
  const contiguous = first !== undefined && lines.every((l, i) => l.number === first.number + i)
  const source = lines.map(l => l.text).join('\n')
  return contiguous ? <Code source={source} startLine={first.number} /> : <Code source={source} />
}

function textOf(r: { text?: string; result?: unknown }): string | undefined {
  if (typeof r.text === 'string') return r.text
  if (typeof r.result === 'string') return r.result
  const res = r.result as { content?: { type?: string; text?: string }[] } | undefined
  if (res && Array.isArray(res.content)) {
    return res.content.map(c => (typeof c.text === 'string' ? c.text : '')).join('')
  }
  return undefined
}

/** Split items into pages of at most `budget` rows (at least one item each). */
function paginate(heights: number[], budget: number): number[][] {
  const pages: number[][] = []
  let cur: number[] = []
  let used = 0
  heights.forEach((h, i) => {
    if (cur.length > 0 && used + h > budget) {
      pages.push(cur)
      cur = []
      used = 0
    }
    cur.push(i)
    used += h
  })
  if (cur.length > 0) pages.push(cur)
  return pages
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function setView($: any, v: LadderView, id?: string) {
  await update($, view, () => v)
  await update($, page, () => 0)
  if (id !== undefined) {
    await update($, calls, list => [...list.filter(c => c.id !== id), { id, view: v }].slice(-MAX_CALLS))
  }
}

// AOI names and definitions per project file, for this session.
const aoiCache = new Map<string, { names: string[]; defs: LadderAoiDefs }>()

// The AOI names (and a place for definitions) of a project file, cached; undefined on any failure.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function aoiLookup($: any, path: string, fam: L5xNames) {
  try {
    let c = aoiCache.get(path)
    if (!c) {
      const listed = await $.tool.call({ tool: fam.listAois, path })
      if (listed.isError || listed.deny !== undefined) return undefined
      const names = aoiNamesFrom(parseJsonText(textOf(listed) ?? ''))
      if (!names) return undefined
      c = { names, defs: {} as LadderAoiDefs }
      aoiCache.set(path, c)
    }
    return c
  } catch (_err) {
    return undefined
  }
}

// Look up the AOIs a view's rungs call and add them to the view. Fails silently.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function enrich($: any, v: LadderView, id: string | undefined, names: L5xNames) {
  try {
    if (v.kind !== 'rll' || !v.source) return
    const mnemonics = nonCatalogMnemonics(v.rungs)
    if (mnemonics.length === 0) return
    const cache = await aoiLookup($, v.source, names)
    if (!cache) return
    for (const m of mnemonics) {
      const name = cache.names.find(n => n.toLowerCase() === m.toLowerCase())
      if (name === undefined || cache.defs[name] !== undefined) continue
      const got = await $.tool.call({ tool: names.getAoi, name, path: v.source })
      if (got.isError || got.deny !== undefined) continue
      const def = aoiDefFrom(parseJsonText(textOf(got) ?? ''))
      if (def) cache.defs[name] = def
    }
    const same = (cur: LadderView | null | undefined) =>
      cur !== null && cur !== undefined && cur.kind === 'rll' && cur.source === v.source && cur.title === v.title && cur.note === v.note
    const enriched = (cur: LadderView): LadderView =>
      cur.kind === 'rll' ? { ...cur, knownAois: cache.names, aoiDefs: { ...cur.aoiDefs, ...cache.defs } } : cur
    await update($, view, cur => (same(cur) ? enriched(cur as LadderView) : cur))
    if (id !== undefined) {
      await update($, calls, list => list.map(c => (c.id === id && same(c.view) ? { id, view: enriched(c.view) } : c)))
    }
  } catch (_err) {
    // leave knownAois and aoiDefs unset
  }
}

// One call's inline ladder block. `budget` is shared by every block drawn in one tree.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function drawCallBlock($: any, e: any, entry: { id: string; view: LadderView }, budget: { used: number }): Promise<RenderElement> {
    const v = entry.view as LadderView
    const dens = (await read($, density)) as LadderDensity
    const { Box, Text, Button, Code, Svg } = $.ui.resolve(e) as ReturnType<typeof $.ui.resolve>
    const isVscode = e.surface === 'vscode'
    const vscodeCode = isVscode && vscodeRender !== 'text'
    const vscodeSvg = isVscode && vscodeRender === 'svg'
    const mono: TextProps = e.surface === 'terminal' ? {} : { mono: true }
    const width = isVscode && vscodeInlineColumns > 0 ? vscodeInlineColumns : Math.max(40, (e.viewport?.columns ?? 100) - 4)
    const id = entry.id
    const copy = async (press: { surface: RenderSurface }, text: string, what: string) => {
      const r = await $.ui.copy({ text, surface: press.surface })
      $.ui.toast(r.isCopied ? `${what} copied` : `Copy failed: ${r.reason}`)
    }

    const body: RenderElement[] = []
    let more = 0
    let allText = ''
    if (v.kind === 'rll') {
      allText = v.rungs.map(r => r.text).join('\n')
      v.rungs.forEach((rung, i) => {
        if (budget.used >= CHAR_BUDGET) {
          more++
          return
        }
        const lines = renderRung(rung, { width, operands: v.operands, aoiDefs: v.aoiDefs, knownAois: v.knownAois, density: dens })
        budget.used += lines.reduce((a, l) => a + l.reduce((b, sp) => b + sp.text.length, 0) + 1, 0) + 40
        const label = rung.number !== undefined ? `Copy rung ${rung.number}` : 'Copy rung'
        body.push(
          <Box flexDirection="column" key={`rung-${id}-${i}`}>
            {vscodeSvg ? rungBlockSvg(Text, Svg, Code, lines, rung) : vscodeCode ? rungBlockVscode(Text, Code, lines) : lines.map(l => rllLine(Text, l, mono))}
            <Button key={`copy-${id}-${i}`} plain dimColor label={label} onPress={(p: { surface: RenderSurface }) => void copy(p, rung.text, `Rung ${rung.number ?? i}`)} />
            <Text> </Text>
          </Box>,
        )
      })
    } else {
      allText = v.lines.map(l => l.text).join('\n')
      const toks = highlightLines(v.lines.map(l => l.text))
      const gutter = String(Math.max(...v.lines.map(l => l.number))).length
      const rows: RenderElement[] = []
      const shown: { number: number; text: string }[] = []
      v.lines.forEach((l, i) => {
        if (budget.used >= CHAR_BUDGET) {
          more++
          return
        }
        budget.used += l.text.length + gutter + 2
        if (vscodeCode) {
          shown.push(l)
          return
        }
        rows.push(
          <Text wrap="truncate-end" key={`st-${id}-${i}`} {...mono}>
            <Text dimColor {...mono}>{String(l.number).padStart(gutter)} </Text>
            {(toks[i] ?? []).map(t => (
              <Text {...ST_STYLE[t.kind]} {...mono}>{t.text}</Text>
            ))}
          </Text>,
        )
      })
      body.push(<Box flexDirection="column" key={`st-${id}`}>{vscodeCode ? (shown.length > 0 ? stCodeVscode(Code, shown) : null) : rows}</Box>)
    }

    return (
      <Box flexDirection="column">
        <Box justifyContent="space-between">
          <Text dimColor wrap="truncate-end">
            {v.title}
            {v.note ? `  ${v.note}` : ''}
          </Text>
          <Button key={`copy-all-${id}`} label="Copy all" onPress={(p: { surface: RenderSurface }) => void copy(p, allText, 'All')} />
        </Box>
        {body}
        {more > 0 && <Text dimColor>… {more} more {v.kind === 'rll' ? 'rungs' : 'lines'} — /ladder to page through them</Text>}
      </Box>
    )
}

// show_ladder with routine: read the routine here and draw it, so the model need not copy the rungs.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function showRoutine($: any, e: any, inp: Record<string, unknown>) {
  let fam = l5x.user
  try {
    const tools = await $.tool.list()
    if (tools.some((t: { name: string }) => t.name === l5x.bundled.routine)) fam = l5x.bundled
  } catch (_err) {
    // keep the user-named server
  }
  const args: Record<string, unknown> = { tool: fam.routine, include_values: true }
  for (const k of ['routine', 'program', 'aoi', 'start_rung', 'end_rung', 'path']) {
    if (inp[k] !== undefined) args[k] = inp[k]
  }
  // $.tool.call rejects when no tool has that name: the L5X server is down or never connected (for example its root
  // directory is missing). Answer with that instead of leaving the call unanswered.
  let r
  try {
    r = await $.tool.call(args)
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err)
    return {
      deny:
        `show_ladder could not read routine "${String(inp.routine)}": the L5X MCP server is not connected (${why}). ` +
        'Check /mcp for the l5x server and its error, or pass the rungs or st to show_ladder directly.',
    }
  }
  if (r.deny !== undefined) return { deny: typeof r.deny === 'string' ? r.deny : (textOf(r) ?? 'get_routine_logic was denied.') }
  const text = textOf(r) ?? ''
  if (r.isError === true) return { deny: text || 'get_routine_logic failed.' }
  const data = parseJsonText(text) as { truncated?: unknown; next_start_rung?: unknown } | undefined
  const v = viewFromRoutineLogic(data)
  if (!v) return { deny: `show_ladder: get_routine_logic returned no rungs or lines for routine "${String(inp.routine)}".` }
  await setView($, v, e.tool_use_id)
  await enrich($, v, e.tool_use_id, fam)
  const count = v.kind === 'rll' ? v.rungs.length : v.lines.length
  const unit = v.kind === 'rll' ? 'rung' : 'line'
  let msg = `Drew ${count} ${unit}${count === 1 ? '' : 's'} of ${v.title} inline in the transcript (also in the /ladder pane).`
  const next = data && typeof data.next_start_rung === 'number' ? data.next_start_rung : undefined
  if (next !== undefined || data?.truncated === true) {
    msg += ` Truncated${v.note ? `: ${v.note} shown` : ''}${next !== undefined ? `; call show_ladder again with start_rung=${next} to continue` : ''}.`
  }
  return { result: msg }
}

export const register: Register = (on, options) => {
  const inl = Number(options.vscode_inline_columns)
  vscodeInlineColumns = Number.isFinite(inl) && inl >= 40 ? Math.floor(inl) : 0
  vscodeRender = options.vscode_render === 'code' || options.vscode_render === 'text' ? options.vscode_render : 'svg'
  inlineRoutineReads = options.inline_routine_reads === true || options.inline_routine_reads === 'true'
  const server = typeof options.l5xServer === 'string' && options.l5xServer !== '' ? options.l5xServer : 'l5x'
  l5x.user = l5xNames(server)

  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'ladder', description: 'Show the Ladder pane (Studio 5000 style rungs and ST)' })
    await $.tool.register({
      name: 'show_ladder',
      description:
        'Draw Studio 5000 ladder rungs or structured text for the user, inline in the conversation and in the Ladder pane. ' +
        (inlineRoutineReads
          ? 'get_routine_logic results are also drawn for the user, so do not call show_ladder just to repeat one. '
          : 'get_routine_logic results are NOT shown to the user: the user only sees logic that show_ladder draws. ') +
        'Call show_ladder when the user asks to see or show logic, or to preview rungs or ST you generated or propose to write. ' +
        'To show existing logic, pass routine (plus program or aoi, optional start_rung / end_rung, and path) instead of copying rungs; ' +
        'the plugin reads the routine itself. Do not call it while just investigating. ' +
        'Give exactly one of rungs, st or routine. ' +
        'Optional path (the L5X project file) lets the viewer check unknown instructions against the project\'s AOIs; ' +
        'instructions that are not built-in and have no entry in aoiDefs are reported back to you.',
      isDeferred: false,
      inputSchema: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'L5X project file, used to look up the project\'s AOI names' },
          title: { type: 'string', description: 'Pane title, e.g. "FanucRobot / Logic" (not used with routine)' },
          routine: { type: 'string', description: 'Name of an existing routine to read and draw, instead of rungs or st' },
          program: { type: 'string', description: 'Program that holds the routine (with routine)' },
          aoi: { type: 'string', description: 'Add-On Instruction that holds the routine (with routine, instead of program)' },
          start_rung: { type: 'integer', description: 'First rung (or ST line) number to draw, 0-based (with routine)' },
          end_rung: { type: 'integer', description: 'Last rung (or ST line) number to draw, 0-based inclusive (with routine)' },
          rungs: {
            type: 'array',
            description: 'Ladder rungs in L5X neutral text, e.g. XIC(a)[XIO(b) ,XIC(c) ]OTE(d);',
            items: {
              type: 'object',
              properties: {
                number: { type: 'integer' },
                comment: { type: 'string' },
                text: { type: 'string' },
              },
              required: ['text'],
            },
          },
          st: { type: 'string', description: 'Structured text source to show instead of rungs' },
          aoiDefs: {
            type: 'object',
            description:
              'Optional AOI definitions by AOI name: { params: [{ name, data_type, usage, required, visible }] } (the parameters list of get_aoi)',
            additionalProperties: { type: 'object' },
          },
          operands: {
            type: 'object',
            description:
              'Map of operand (tag name) to { desc } shown above contacts and coils. Accepts the operands map from get_routine_logic as-is; <timer>.PRE / .ACC entries with a value fill ? Preset/Accum (get_routine_logic with include_values=true provides them).',
            additionalProperties: {
              type: 'object',
              properties: {
                desc: { type: 'string' },
                tag_desc: { type: 'string' },
                type_desc: { type: 'string' },
                value: {},
              },
            },
          },
        },
      },
    })
    // MCP servers connect asynchronously after session start, so check later
    // to avoid a false "not found" toast while the server is still connecting.
    $.clock.after(30_000, async () => {
      try {
        const tools = await $.tool.list()
        if (!tools.some(t => t.name === l5x.bundled.routine || t.name === l5x.user.routine)) {
          $.ui.toast('l5x-tools: L5X MCP server not connected — is uv installed? (see README)')
        }
      } catch (_err) {
        // cannot check; stay quiet
      }
    })
    try {
      const saved = await $.store.get('density')
      if (saved === 'compact' || saved === 'normal') await update($, density, () => saved as LadderDensity)
    } catch (_err) {
      // density stays at its default
    }
    return next(e)
  })

  on('command.run', { command: 'ladder' }, async $ => {
    await $.ui.open({ id: PANE, title: 'Ladder' })
    return { text: 'Ladder pane opened.' }
  })

  on('tool.call', { tool: new RegExp(`^(${[l5x.bundled.routine, l5x.user.routine].map(n => n.replace(/[^A-Za-z0-9_]/g, '\\$&')).join('|')})$`) }, async ($, e, next) => {
    const r = await next(e)
    try {
      if (r.deny === undefined && r.isError !== true) {
        const text = textOf(r)
        if (text !== undefined) {
          const v = viewFromRoutineLogic(parseJsonText(text))
          if (v) {
            await setView($, v, e.tool_use_id)
            $.clock.after(1, () => {
              void enrich($, v, e.tool_use_id, e.tool === l5x.bundled.routine ? l5x.bundled : l5x.user)
            })
          }
        }
      }
    } catch (_err) {
      // never disturb the real result
    }
    return r
  })

  on('tool.run', { tool: TOOL_SHOW }, async ($, e) => {
    const inp = e as unknown as Record<string, unknown>
    if (typeof inp.routine === 'string' && inp.routine !== '' && inp.rungs === undefined && inp.st === undefined) {
      return showRoutine($, e, inp)
    }
    const res = proposeView(e)
    if (!res.ok) return { deny: res.message }
    let v = res.view
    let names: string[] | undefined
    const path = (e as { path?: unknown }).path
    if (v.kind === 'rll' && typeof path === 'string' && path !== '') {
      let fam = l5x.user
      try {
        const tools = await $.tool.list()
        if (tools.some((t: { name: string }) => t.name === l5x.bundled.listAois)) fam = l5x.bundled
      } catch (_err) {
        // keep the user-named server
      }
      const c = await aoiLookup($, path, fam)
      if (c) {
        names = c.names
        v = { ...v, knownAois: c.names }
      }
    }
    await setView($, v, e.tool_use_id)
    const warning = unknownWarning(res.unknown, names)
    return { result: warning ? `${res.message}\n${warning}` : res.message }
  })

  // One compact line in place of the engine's row, which prints every argument.
  on('ui.render', { component: 'ToolUse' }, async ($, e, next) => {
    // VS Code drops the ToolResult block under a row a hook replaced, so keep the engine's row there.
    if (e.props.tool !== TOOL_SHOW || e.props.isExpanded === true || e.surface === 'vscode') return next(e)
    const { Box, Text } = $.ui.resolve(e)
    const input = (e.props.input ?? {}) as {
      title?: unknown; rungs?: unknown; st?: unknown; path?: unknown
      routine?: unknown; program?: unknown; aoi?: unknown; start_rung?: unknown; end_rung?: unknown
    }
    const str = (v: unknown) => (typeof v === 'string' && v !== '' ? v : undefined)
    const routine = str(input.routine)
    const title = routine !== undefined
      ? [str(input.program) ?? str(input.aoi), routine].filter(x => x).join(' / ')
      : typeof input.title === 'string' && input.title !== '' ? input.title : 'untitled'
    let what = ''
    if (routine !== undefined) {
      const a = typeof input.start_rung === 'number' ? input.start_rung : undefined
      const b = typeof input.end_rung === 'number' ? input.end_rung : undefined
      if (a !== undefined || b !== undefined) what = `rungs ${a ?? 0}${b !== undefined ? `-${b}` : '+'}`
    } else if (Array.isArray(input.rungs)) what = `${input.rungs.length} rung${input.rungs.length === 1 ? '' : 's'}`
    else if (typeof input.st === 'string') what = `${input.st.split('\n').length} lines of ST`
    const path = typeof input.path === 'string' && input.path !== '' ? input.path.split(/[\\/]/).pop() : undefined
    const detail = ` · ${title}${what ? ` · ${what}` : ''}${path ? ` · checked against ${path}` : ''}`
    const dot = e.props.isErrored ? { color: '#ff5555' } : e.props.isRunning ? { dimColor: true } : { color: '#3fbf3f' }
    return (
      <Box>
        <Text {...dot}>● </Text>
        <Text bold>show_ladder</Text>
        <Text dimColor wrap="truncate-end">{detail}</Text>
      </Box>
    )
  })

  on('ui.render', { component: 'ToolResult' }, async ($, e, next) => {
    if (!drawsInline(e.props.tool) || e.props.isExpanded === true || e.props.isErrored) return next(e)
    const entry = (await read($, calls)).find(c => c.id === e.props.tool_use_id)
    if (!entry) return next(e)
    return drawCallBlock($, e, entry, { used: 0 })
  })

  // The engine folds read-only MCP calls (get_routine_logic) into a ToolGroup line: keep it, draw ours after it.
  on('ui.render', { component: 'ToolGroup' }, async ($, e, next) => {
    if (e.props.isExpanded) return next(e)
    const stored = await read($, calls)
    const entries = e.props.calls
      .filter(c => drawsInline(c.tool) && !c.isRunning && !c.isErrored && c.tool_use_id !== undefined)
      .map(c => stored.find(x => x.id === c.tool_use_id))
      .filter((x): x is { id: string; view: LadderView } => x !== undefined)
    if (entries.length === 0) return next(e)
    const { Box } = $.ui.resolve(e)
    const engine = await next(e)
    const budget = { used: 0 }
    const blocks: RenderElement[] = []
    for (const entry of entries) blocks.push(await drawCallBlock($, e, entry, budget))
    return (
      <Box flexDirection="column">
        {engine}
        {blocks}
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button, Code } = $.ui.resolve(e)
    // The pane is not SVG yet: 'svg' and 'code' both draw Code.
    const vscodeCode = e.surface === 'vscode' && vscodeRender !== 'text'
    const v = (await read($, view)) as LadderView | null
    const cur = (await read($, page)) as number
    const dens = (await read($, density)) as LadderDensity
    if (!v) {
      return (
        <Box flexDirection="column">
          <Text dimColor>Ask Claude to read a routine (get_routine_logic) or run /ladder</Text>
        </Box>
      )
    }

    const mono: TextProps = e.surface === 'terminal' ? {} : { mono: true }
    const reported = (e.props as { bodyColumns?: number }).bodyColumns ?? 80
    const cols = Math.max(20, vscodeCode ? vscodePaneColumns(reported) : reported)
    const rows = e.viewport?.rows ?? 30
    const budget = Math.max(6, rows - 6)
    const copy = async (press: { surface: RenderSurface }, text: string, what: string) => {
      const r = await $.ui.copy({ text, surface: press.surface })
      $.ui.toast(r.isCopied ? `${what} copied` : `Copy failed: ${r.reason}`)
    }

    let body: RenderElement[] = []
    let pages: number[][] = []
    let pageNo = 0
    let allText = ''

    if (v.kind === 'rll') {
      const rendered = v.rungs.map(r => renderRung(r, { width: cols - 1, operands: v.operands, aoiDefs: v.aoiDefs, knownAois: v.knownAois, density: dens }))
      pages = paginate(rendered.map(l => l.length + 2), budget)
      pageNo = Math.min(Math.max(cur, 0), Math.max(pages.length - 1, 0))
      allText = v.rungs.map(r => r.text).join('\n')
      body = (pages[pageNo] ?? []).map(i => {
        const rung = v.rungs[i] as LadderView extends never ? never : (typeof v.rungs)[number]
        const label = rung.number !== undefined ? `Copy rung ${rung.number}` : `Copy rung`
        return (
          <Box flexDirection="column" key={`rung-${i}`}>
            {vscodeCode ? rungBlockVscode(Text, Code, rendered[i] ?? []) : (rendered[i] ?? []).map(l => rllLine(Text, l, mono))}
            <Button key={`copy-${rung.number ?? i}`} plain dimColor label={label} onPress={(p: { surface: RenderSurface }) => void copy(p, rung.text, `Rung ${rung.number ?? i}`)} />
            <Text> </Text>
          </Box>
        )
      })
    } else {
      const toks = highlightLines(v.lines.map(l => l.text))
      const gutter = String(Math.max(...v.lines.map(l => l.number))).length
      pages = paginate(v.lines.map(() => 1), Math.max(5, rows - 4))
      pageNo = Math.min(Math.max(cur, 0), Math.max(pages.length - 1, 0))
      allText = v.lines.map(l => l.text).join('\n')
      if (vscodeCode) {
        const shown = (pages[pageNo] ?? []).map(i => v.lines[i] as { number: number; text: string })
        body = shown.length > 0 ? [stCodeVscode(Code, shown)] : []
      } else {
        body = (pages[pageNo] ?? []).map(i => {
          const l = v.lines[i] as { number: number; text: string }
          return (
            <Text wrap="truncate-end" key={`st-${i}`} {...mono}>
              <Text dimColor {...mono}>{String(l.number).padStart(gutter)} </Text>
              {(toks[i] ?? []).map(t => (
                <Text {...ST_STYLE[t.kind]} {...mono}>{t.text}</Text>
              ))}
            </Text>
          )
        })
      }
    }

    const last = Math.max(pages.length - 1, 0)
    return (
      <Box flexDirection="column">
        <Box justifyContent="space-between">
          <Text dimColor wrap="truncate-end">
            {v.title}
            {v.note ? `  ${v.note}` : ''}
          </Text>
          <Box gap={1}>
            {v.kind === 'rll' && (
              <Button
                key="density"
                plain
                label={dens === 'compact' ? 'Normal' : 'Compact'}
                onPress={async () => {
                  const next: LadderDensity = dens === 'compact' ? 'normal' : 'compact'
                  await update($, density, () => next)
                  await $.store.set('density', next)
                }}
              />
            )}
            <Button key="copy-all" label="Copy all" onPress={(p: { surface: RenderSurface }) => void copy(p, allText, 'All')} />
          </Box>
        </Box>
        {pages.length > 1 && (
          <Box gap={2}>
            <Button key="prev" plain label="◀ Prev" onPress={() => update($, page, n => Math.max(0, Math.min(n, last) - 1))} />
            <Text dimColor>
              page {pageNo + 1}/{pages.length}
            </Text>
            <Button key="next" plain label="Next ▶" onPress={() => update($, page, n => Math.min(last, Math.min(n, last) + 1))} />
          </Box>
        )}
        <Text> </Text>
        {body}
      </Box>
    )
  })
}
