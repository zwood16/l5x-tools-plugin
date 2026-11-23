// Layout + text renderer for ladder rungs.

import { lookup, isKnown, operandRowNames, compactName } from './catalog'
import { parseRung } from './parse'
import type { Elem, Instr, Seq } from './parse'

export type Style =
  | 'wire' | 'symbol' | 'mnemonic' | 'operand' | 'literal' | 'desc'
  | 'comment' | 'rungNo' | 'error' | 'plain'
export type Span = { text: string; style: Style }
export type Line = Span[]

export type RungInput = { number?: number; comment?: string; text: string }
export type AoiParam = {
  name: string
  data_type: string
  usage: 'Input' | 'Output' | 'InOut'
  required: boolean
  visible: boolean
  description?: string
}
export type AoiDef = { params: AoiParam[] }
export type Density = 'normal' | 'compact'
export type RenderOpts = {
  width: number
  operands?: Record<string, { desc?: string; tag_desc?: string; type_desc?: string; value?: string | number | boolean }>
  /** Add-On Instruction definitions by name, as the L5X MCP's get_aoi gives them. */
  aoiDefs?: Record<string, AoiDef>
  /** Names of the AOIs in the project; a mnemonic in neither the catalog nor this list is an error. */
  knownAois?: string[]
  density?: Density
}

const DESC_WRAP = 20
const DESC_MAX_LINES = 3
const MIN_GUTTER = 4

// ---------- canvas ----------

type Cell = { ch: string; style: Style }

class Canvas {
  rows: Cell[][] = []
  constructor(public w: number, public h: number) {
    for (let y = 0; y < h; y++) {
      const r: Cell[] = []
      for (let x = 0; x < w; x++) r.push({ ch: ' ', style: 'plain' })
      this.rows.push(r)
    }
  }
  put(x: number, y: number, text: string, style: Style) {
    const r = this.rows[y]
    if (!r) return
    for (let i = 0; i < text.length; i++) {
      const c = r[x + i]
      if (c) {
        c.ch = text[i] as string
        c.style = style
      }
    }
  }
  fill(x: number, y: number, n: number, ch: string, style: Style) {
    if (n > 0) this.put(x, y, ch.repeat(n), style)
  }
  restyle(from: Style, to: Style) {
    for (const r of this.rows) for (const c of r) if (c.style === from) c.style = to
  }
  toLines(): Line[] {
    return this.rows.map(r => {
      let end = r.length
      while (end > 0 && (r[end - 1] as Cell).ch === ' ') end--
      const spans: Span[] = []
      for (let i = 0; i < end; i++) {
        const c = r[i] as Cell
        const last = spans[spans.length - 1]
        if (last && last.style === c.style) last.text += c.ch
        else spans.push({ text: c.ch, style: c.style })
      }
      return spans
    })
  }
}

// ---------- boxes ----------

/** A laid-out node: w wide, `up` rows above and `down` rows below its wire row. */
type Box = {
  w: number
  up: number
  down: number
  /** Row offset (from the wire row) where the wire leaves, when it differs (wrapped series). */
  exit?: number
  paint: (c: Canvas, x: number, wy: number) => void
}
type Item = { box: Box; out: boolean }
type Ctx = Pick<RenderOpts, 'operands' | 'aoiDefs' | 'knownAois' | 'density'>

const LITERAL_RE = /^(-?\d+(\.\d*)?([eE][-+]?\d+)?|-?\.\d+|\d+#[0-9A-Fa-f_]+|\?)$/
const isLiteral = (s: string) => LITERAL_RE.test(s)
const show = (s: string) => (s === '?' ? '??' : s)
const valStyle = (s: string): Style => (isLiteral(s) ? 'literal' : 'operand')

const descWrap = (ctx: Ctx) => (ctx.density === 'compact' ? 16 : DESC_WRAP)
const descLinesMax = (ctx: Ctx) => (ctx.density === 'compact' ? 2 : DESC_MAX_LINES)

function findDef(ctx: Ctx, mnemonic: string): AoiDef | undefined {
  const defs = ctx.aoiDefs
  if (!defs) return undefined
  if (defs[mnemonic]) return defs[mnemonic]
  const lower = mnemonic.toLowerCase()
  const k = Object.keys(defs).find(n => n.toLowerCase() === lower)
  return k ? defs[k] : undefined
}

function isKnownAoi(ctx: Ctx, mnemonic: string): boolean {
  const lower = mnemonic.toLowerCase()
  return !!findDef(ctx, mnemonic) || (ctx.knownAois ?? []).some(n => n.toLowerCase() === lower)
}

/** Mnemonics that are in neither the catalog nor the known AOIs (only decidable when knownAois is given). */
function unknownMnemonics(seq: Seq, ctx: Ctx, out: string[] = []): string[] {
  for (const e of seq) {
    if (e.kind === 'branch') e.legs.forEach(l => unknownMnemonics(l, ctx, out))
    else if (ctx.knownAois !== undefined && !isKnown(e.mnemonic) && !isKnownAoi(ctx, e.mnemonic) && !out.includes(e.mnemonic)) {
      out.push(e.mnemonic)
    }
  }
  return out
}

function wrapWords(text: string, width: number, maxLines: number): string[] {
  const words = text.split(/\s+/).filter(w => w.length > 0)
  const lines: string[] = []
  let cur = ''
  for (const w of words) {
    if (cur === '') cur = w
    else if (cur.length + 1 + w.length <= width) cur += ' ' + w
    else {
      lines.push(cur)
      cur = w
    }
  }
  if (cur !== '') lines.push(cur)
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines)
    const lastLine = kept[maxLines - 1] as string
    kept[maxLines - 1] = (lastLine.length >= width ? lastLine.slice(0, width - 1) : lastLine) + '…'
    return kept
  }
  return lines
}

function descOf(ctx: Ctx, operand: string | undefined): string {
  if (operand === undefined) return ''
  const o = ctx.operands?.[operand]
  return (o?.desc ?? o?.tag_desc ?? o?.type_desc ?? '').trim()
}

const centerX = (x: number, w: number, len: number) => x + Math.floor((w - len) / 2)

function symbolOf(i: Instr): string {
  const e = lookup(i.mnemonic)
  switch (e.draw) {
    case 'contact': return '┤ ├'
    case 'contact-neg': return '┤/├'
    case 'coil': return '( )'
    case 'coil-l': return '(L)'
    case 'coil-u': return '(U)'
    default: return e.round ? `(${e.label ?? i.mnemonic})` : `[${e.label ?? i.mnemonic}]`
  }
}

function inlineBox(i: Instr, ctx: Ctx): Box {
  const sym = symbolOf(i)
  const compact = ctx.density === 'compact'
  const operand = i.operands[0]
  const opText = operand === undefined || operand === '' ? '' : show(operand)
  const desc = wrapWords(descOf(ctx, operand), descWrap(ctx), descLinesMax(ctx))
  const inner = Math.max(sym.length, opText.length, ...desc.map(d => d.length))
  const w = compact ? Math.max(Math.max(opText.length, ...desc.map(d => d.length)) + 1, sym.length + 2) : inner + 2
  const up = desc.length + (opText ? 1 : 0)
  return {
    w,
    up,
    down: 0,
    paint(c, x, wy) {
      c.fill(x, wy, w, '─', 'wire')
      c.put(centerX(x, w, sym.length), wy, sym, 'symbol')
      let y = wy
      if (opText) {
        y--
        c.put(centerX(x, w, opText.length), y, opText, operand !== undefined ? valStyle(operand) : 'operand')
      }
      for (let k = desc.length - 1; k >= 0; k--) {
        y--
        const d = desc[k] as string
        c.put(centerX(x, w, d.length), y, d, 'desc')
      }
    },
  }
}

type BlockRow = { name: string; value: string; raw: boolean }

const AOI_SKIP = new Set(['EnableIn', 'EnableOut'])

const PRESET_ACC = new Set(['TON', 'TOF', 'RTO', 'CTU', 'CTD'])

/** Snapshot value for a timer/counter `?` Preset (index 1) or Accum (index 2), from the `<tag>.PRE`/`.ACC` operand entries. */
function placeholderValue(i: Instr, ctx: Ctx, k: number): string | undefined {
  if ((k !== 1 && k !== 2) || i.operands[k] !== '?' || !PRESET_ACC.has(i.mnemonic.toUpperCase())) return undefined
  const v = ctx.operands?.[`${i.operands[0]}.${k === 1 ? 'PRE' : 'ACC'}`]?.value
  return typeof v === 'number' || (typeof v === 'string' && v !== '') ? String(v) : undefined
}

function blockSpec(i: Instr, ctx: Ctx): { rows: BlockRow[]; pins: string[] } {
  const ops = i.operands
  const compact = ctx.density === 'compact'
  if (i.mnemonic.toUpperCase() === 'JSR') {
    // JSR(Routine, InputCount, inputs..., returns...): InputCount splits the rest and is not drawn.
    const rest = ops.slice(2)
    const n = Number(ops[1])
    const inputs = Number.isInteger(n) && n >= 0 && n <= rest.length ? n : rest.length
    const rows: BlockRow[] = []
    if (ops.length > 0) rows.push({ name: compact ? compactName('Routine Name') : 'Routine Name', value: ops[0] as string, raw: false })
    rest.forEach((o, k) => {
      const label = k < inputs ? 'Input Par' : 'Return Par'
      rows.push({ name: compact ? compactName(label) : label, value: o, raw: false })
    })
    return { rows, pins: [] }
  }
  if (isKnown(i.mnemonic)) {
    const names = operandRowNames(i.mnemonic, ops.length)
    return {
      rows: ops.map((o, k) => {
        const n = names[k] as string
        return { name: compact ? compactName(n) : n, value: placeholderValue(i, ctx, k) ?? show(o), raw: false }
      }),
      pins: lookup(i.mnemonic).pins ?? [],
    }
  }
  const def = findDef(ctx, i.mnemonic)
  if (def) {
    const rows: BlockRow[] = [{ name: i.mnemonic, value: ops[0] ?? '', raw: true }]
    const isBoolOut = (p: AoiParam) => p.data_type.toUpperCase() === 'BOOL' && p.usage === 'Output'
    const params = def.params.filter(p => !AOI_SKIP.has(p.name))
    const req = params.filter(p => p.required)
    req.forEach((p, k) => rows.push({ name: p.name, value: ops[1 + k] ?? '', raw: true }))
    for (let k = 1 + req.length; k < ops.length; k++) rows.push({ name: `Operand ${k + 1}`, value: ops[k] as string, raw: true })
    const optional = params.filter(p => !p.required && p.visible)
    optional.filter(p => !isBoolOut(p)).forEach(p => rows.push({ name: p.name, value: '', raw: true }))
    return { rows, pins: optional.filter(isBoolOut).map(p => p.name) }
  }
  const known = isKnownAoi(ctx, i.mnemonic)
  const rows: BlockRow[] = ops.map((o, k) => ({
    name: k === 0 ? i.mnemonic : known ? `Operand ${k + 1}` : 'Unknown',
    value: o,
    raw: true,
  }))
  if (rows.length === 0) rows.push({ name: i.mnemonic, value: '', raw: true })
  return { rows, pins: [] }
}

function blockBox(i: Instr, ctx: Ctx): Box {
  const compact = ctx.density === 'compact'
  const { rows, pins } = blockSpec(i, ctx)
  const nrows = Math.max(rows.length, pins.length, 1)
  const trail = compact ? 0 : 1
  let inner = i.mnemonic.length + (compact ? 1 : 2)
  for (const r of rows) inner = Math.max(inner, 1 + r.name.length + (r.value ? 1 + r.value.length : 0) + trail)
  const bw = inner + 2
  const firstDesc = i.operands.map(o => descOf(ctx, o)).find(d => d !== '') ?? ''
  const desc = wrapWords(firstDesc, Math.max(descWrap(ctx), inner), descLinesMax(ctx))
  const pinTexts = pins.map(p => `(${p})`)
  const pinW = pinTexts.length ? Math.max(...pinTexts.map(p => p.length)) + (compact ? 1 : 2) : 1
  const w = Math.max(1 + bw + pinW, ...desc.map(d => d.length + 2))
  return {
    w,
    up: 2 + desc.length,
    down: nrows,
    paint(c, x, wy) {
      c.fill(x, wy, w, '─', 'wire')
      const bx = x + 1
      c.put(bx, wy - 2, '┌' + '─'.repeat(inner) + '┐', 'symbol')
      c.put(bx, wy - 1, '│', 'symbol')
      c.put(bx + 1, wy - 1, ' ' + i.mnemonic, 'mnemonic')
      c.put(bx + inner + 1, wy - 1, '│', 'symbol')
      for (let r = 0; r < nrows; r++) {
        const y = wy + r
        const pin = pinTexts[r]
        c.fill(bx + 1, y, inner, ' ', 'plain')
        c.put(bx, y, r === 0 ? '┤' : '│', 'symbol')
        c.put(bx + inner + 1, y, r === 0 || pin !== undefined ? '├' : '│', 'symbol')
        const row = rows[r]
        if (row) {
          c.put(bx + 2, y, row.name, 'plain')
          c.put(bx + inner + 1 - trail - row.value.length, y, row.value, valStyle(row.value))
        }
        if (pin !== undefined) {
          const px = bx + bw
          c.put(px, y, r === 0 && !compact ? '─' + pin + '─' : '─' + pin, 'symbol')
        }
      }
      c.put(bx, wy + nrows, '└' + '─'.repeat(inner) + '┘', 'symbol')
      let y = wy - 2
      for (let k = desc.length - 1; k >= 0; k--) {
        y--
        c.put(bx + 1, y, desc[k] as string, 'desc')
      }
    },
  }
}

function instrBox(i: Instr, ctx: Ctx): Box {
  const e = lookup(i.mnemonic)
  if (e.draw !== 'block' || (e.emptyAsTag && i.operands.length === 0)) return inlineBox(i, ctx)
  return blockBox(i, ctx)
}

function hasOutput(e: Elem): boolean {
  if (e.kind === 'instr') return lookup(e.mnemonic).output
  return e.legs.some(l => l.some(hasOutput))
}

function buildItems(seq: Seq, avail: number, ctx: Ctx): Item[] {
  const items: Item[] = seq.map(e => ({
    out: hasOutput(e),
    box: e.kind === 'instr' ? instrBox(e, ctx) : branchBox(e.legs, avail, ctx),
  }))
  // One column of wire between a rail and a branch rail that would touch it.
  const spacer = (): Item => ({
    out: false,
    box: { w: 1, up: 0, down: 0, paint: (c, x, wy) => c.put(x, wy, '─', 'wire') },
  })
  if (seq.length > 0) {
    if ((seq[seq.length - 1] as Elem).kind === 'branch') items.push(spacer())
    if ((seq[0] as Elem).kind === 'branch') items.unshift(spacer())
  }
  return items
}

/** Build items; if the series will have to wrap, rebuild narrower to leave room for connector columns. */
function buildFitted(seq: Seq, avail: number, ctx: Ctx): Item[] {
  const items = buildItems(seq, avail, ctx)
  const total = items.reduce((a, b) => a + b.box.w, 0)
  return total > avail ? buildItems(seq, Math.max(avail - 3, 1), ctx) : items
}

function series(items: Box[], fillAt: number, fill: number): Box {
  // Insert `fill` columns of wire before items[fillAt].
  const parts: Box[] = items.slice()
  if (fill > 0) {
    parts.splice(fillAt, 0, {
      w: fill,
      up: 0,
      down: 0,
      paint: (c, x, wy) => c.fill(x, wy, fill, '─', 'wire'),
    })
  }
  return {
    w: parts.reduce((a, b) => a + b.w, 0),
    up: Math.max(0, ...parts.map(p => p.up)),
    down: Math.max(0, ...parts.map(p => p.down)),
    paint(c, x, wy) {
      let cx = x
      for (const p of parts) {
        p.paint(c, cx, wy)
        cx += p.w
      }
    },
  }
}

/**
 * Lay out a series within `avail` columns. With `justifyTo`, pad with wire
 * before the first output (or at the end) so the result is at least that wide.
 */
function layoutSeq(items: Item[], avail: number, justifyTo?: number): Box {
  avail = Math.max(avail, 1)
  const total = items.reduce((a, b) => a + b.box.w, 0)
  const firstOut = (list: Item[]) => {
    const k = list.findIndex(it => it.out)
    return k < 0 ? list.length : k
  }
  if (total <= avail) {
    const fill = justifyTo !== undefined ? Math.max(0, justifyTo - total) : 0
    return series(items.map(i => i.box), firstOut(items), fill)
  }

  // Wrap into chunks with continuation connectors.
  type Chunk = { box: Box; left: number; last: boolean }
  const chunks: Chunk[] = []
  let s = 0
  while (s < items.length) {
    const left = chunks.length > 0 ? 1 : 0
    const rest = items.slice(s)
    const restW = rest.reduce((a, b) => a + b.box.w, 0)
    if (restW <= avail - left) {
      const fill = justifyTo !== undefined ? Math.max(0, justifyTo - left - restW) : 0
      chunks.push({ box: series(rest.map(i => i.box), firstOut(rest), fill), left, last: true })
      break
    }
    const budget = avail - left - 1
    let n = 0
    let sum = 0
    while (s + n < items.length && (n === 0 || sum + (items[s + n] as Item).box.w <= budget)) {
      sum += (items[s + n] as Item).box.w
      n++
    }
    chunks.push({ box: series(items.slice(s, s + n).map(i => i.box), 0, 0), left, last: false })
    s += n
  }

  // Vertical placement: wire row of each chunk relative to the first chunk's.
  const wys: number[] = []
  let w = avail
  chunks.forEach((ch, k) => {
    if (k === 0) wys.push(0)
    else {
      const prev = chunks[k - 1] as Chunk
      const loopRow = (wys[k - 1] as number) + prev.box.down + 1
      wys.push(loopRow + 1 + ch.box.up)
    }
    w = Math.max(w, ch.left + ch.box.w + (ch.last ? 0 : 1))
  })
  const lastK = chunks.length - 1
  const last = chunks[lastK] as Chunk
  const finalW = w
  return {
    w: finalW,
    up: (chunks[0] as Chunk).box.up,
    down: (wys[lastK] as number) + last.box.down,
    exit: wys[lastK] as number,
    paint(c, x, wy) {
      chunks.forEach((ch, k) => {
        const cwy = wy + (wys[k] as number)
        ch.box.paint(c, x + ch.left, cwy)
        if (k > 0) {
          // left connector: from the loop row above down to this wire row
          const prevWy = wy + (wys[k - 1] as number)
          const loopRow = prevWy + (chunks[k - 1] as Chunk).box.down + 1
          c.put(x, loopRow, '┌', 'wire')
          for (let y = loopRow + 1; y < cwy; y++) c.put(x, y, '┆', 'wire')
          c.put(x, cwy, '└', 'wire')
        }
        if (!ch.last) {
          const rx = x + finalW - 1
          const endX = x + ch.left + ch.box.w
          c.fill(endX, cwy, rx - endX, '┄', 'wire')
          c.put(rx, cwy, '┐', 'wire')
          const loopRow = cwy + ch.box.down + 1
          for (let y = cwy + 1; y < loopRow; y++) c.put(rx, y, '┆', 'wire')
          c.put(rx, loopRow, '┘', 'wire')
          c.fill(x + 1, loopRow, rx - x - 1, '┄', 'wire')
        }
      })
    },
  }
}

function branchBox(legs: Seq[], avail: number, ctx: Ctx): Box {
  const legAvail = Math.max(avail - 2, 1)
  const legItems = legs.map(l => buildFitted(l, legAvail, ctx))
  const W = Math.max(1, ...legItems.map(li => layoutSeq(li, legAvail).w))
  const boxes = legItems.map(li => layoutSeq(li, legAvail, W))
  const W2 = Math.max(W, ...boxes.map(b => b.w))
  const offs: number[] = []
  boxes.forEach((b, k) => {
    if (k === 0) offs.push(0)
    else {
      const pk = boxes[k - 1] as Box
      offs.push((offs[k - 1] as number) + pk.down + 1 + b.up)
    }
  })
  const n = boxes.length
  const lastOff = offs[n - 1] as number
  return {
    w: W2 + 2,
    up: (boxes[0] as Box).up,
    down: lastOff + (boxes[n - 1] as Box).down,
    paint(c, x, wy) {
      const rx = x + W2 + 1
      boxes.forEach((b, k) => {
        const lwy = wy + (offs[k] as number)
        b.paint(c, x + 1, lwy)
        c.fill(x + 1 + b.w, lwy + (b.exit ?? 0), W2 - b.w, '─', 'wire')
      })
      const leftEnd = wy + lastOff
      const rightEnd = leftEnd + ((boxes[n - 1] as Box).exit ?? 0)
      for (let y = wy + 1; y < leftEnd; y++) c.put(x, y, '│', 'wire')
      for (let y = wy + 1; y < rightEnd; y++) c.put(rx, y, '│', 'wire')
      if (n === 1) {
        c.put(x, wy, '─', 'wire')
        c.put(rx, wy, '─', 'wire')
        return
      }
      c.put(rx, wy, '┬', 'wire')
      boxes.forEach((b, k) => {
        const lwy = wy + (offs[k] as number)
        c.put(x, lwy, k === 0 ? '┬' : k === n - 1 ? '└' : '├', 'wire')
        const ey = lwy + (b.exit ?? 0)
        if (k === n - 1) c.put(rx, ey, '┘', 'wire')
        else if (ey !== wy) c.put(rx, ey, '┤', 'wire')
      })
    },
  }
}

// ---------- rung ----------

function wrapPlain(text: string, width: number): string[] {
  const out: string[] = []
  for (const para of text.split(/\r?\n/)) {
    let cur = ''
    for (const word of para.split(/\s+/).filter(x => x)) {
      let wd = word
      while (wd.length > width) {
        if (cur) {
          out.push(cur)
          cur = ''
        }
        out.push(wd.slice(0, width))
        wd = wd.slice(width)
      }
      if (cur === '') cur = wd
      else if (cur.length + 1 + wd.length <= width) cur += ' ' + wd
      else {
        out.push(cur)
        cur = wd
      }
    }
    if (cur) out.push(cur)
  }
  return out
}

function makeCtx(opts: RenderOpts): Ctx {
  return { operands: opts.operands, aoiDefs: opts.aoiDefs, knownAois: opts.knownAois, density: opts.density }
}

/** Natural (unjustified, unwrapped) width in columns of a rung's ladder part. */
export function measureRung(input: RungInput, opts: RenderOpts): number {
  const parsed = parseRung(input.text)
  const items = buildItems(parsed.rung, 100000, makeCtx(opts))
  return layoutSeq(items, 100000).w
}

export function renderRung(input: RungInput, opts: RenderOpts): Line[] {
  const width = Math.max(opts.width, 20)
  const ctx = makeCtx(opts)
  const parsed = parseRung(input.text)
  const errors = [...parsed.errors, ...unknownMnemonics(parsed.rung, ctx).map(m => `unknown instruction ${m}`)]
  const hasErr = errors.length > 0
  const numStr = input.number !== undefined ? String(input.number) : ''
  const gw = Math.max(MIN_GUTTER, numStr.length + (hasErr ? 2 : 0))
  const indent = gw + 1
  const commentLines = input.comment ? wrapPlain(input.comment, Math.max(width - indent, 10)) : []
  const errLines: Line[] = errors.map(e => [{ text: ' '.repeat(indent) + '✗ ' + e, style: 'error' as Style }])

  if (parsed.rung.length === 0 && parsed.errors.length > 0) {
    const lines: Line[] = commentLines.map(t => [{ text: ' '.repeat(indent) + t, style: 'comment' as Style }])
    for (const t of wrapPlain(input.text.trim(), Math.max(width - indent, 10))) {
      lines.push([{ text: ' '.repeat(indent) + t, style: 'error' }])
    }
    return lines.concat(errLines)
  }

  const avail = Math.max(width - indent - 1, 1)
  const items = buildFitted(parsed.rung, avail, ctx)
  const box = layoutSeq(items, avail, avail)
  const content = Math.max(box.w, avail)
  const railX = indent + content
  const cw = railX + 1
  const top = commentLines.length
  const wy = top + box.up
  const ladderRows = box.up + 1 + box.down
  const canvas = new Canvas(cw, top + ladderRows)
  commentLines.forEach((t, k) => canvas.put(indent, k, t, 'comment'))
  box.paint(canvas, indent, wy)
  for (let k = 0; k < ladderRows; k++) {
    canvas.put(gw, top + k, '│', 'wire')
    canvas.put(railX, top + k, '│', 'wire')
  }
  if (hasErr) canvas.restyle('wire', 'error')
  if (numStr) canvas.put(gw - numStr.length - (hasErr ? 2 : 0), wy, numStr, 'rungNo')
  if (hasErr) canvas.put(gw - 2, wy, numStr ? ' ✗' : '✗', 'error')
  return canvas.toLines().concat(errLines)
}

export function linesToText(lines: Line[]): string {
  return lines.map(l => l.map(s => s.text).join('')).join('\n')
}

export function renderRungText(input: RungInput, opts: RenderOpts): string {
  return linesToText(renderRung(input, opts))
}

