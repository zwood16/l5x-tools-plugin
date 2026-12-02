// Converts the rung character grid (Line[]) into an SVG: box-drawing characters become line geometry, everything
// else becomes text runs pinned to the cell grid, so the result does not depend on the viewer's font.

import { DEFAULT_PALETTE, svgCss } from '../palette'
import type { Palette } from '../palette'
import type { Line, Style } from './layout'

export type SvgOpts = {
  cellW: number
  cellH: number
  fontSize: number
  strokeWidth: number
  palette: Palette
}

const DEFAULTS: SvgOpts = { cellW: 8.4, cellH: 18, fontSize: 14, strokeWidth: 1.25, palette: DEFAULT_PALETTE }
const FONT = "ui-monospace, SFMono-Regular, Menlo, Consolas, 'DejaVu Sans Mono', monospace"

type Arm = 's' | 'd' // solid | dashed
type Arms = { u?: Arm; d?: Arm; l?: Arm; r?: Arm }

// Every box-drawing character layout.ts emits (light solid ones plus the dashed ones), and the common siblings.
const BOX: Record<string, Arms> = {
  '─': { l: 's', r: 's' },
  '│': { u: 's', d: 's' },
  '┌': { d: 's', r: 's' },
  '┐': { d: 's', l: 's' },
  '└': { u: 's', r: 's' },
  '┘': { u: 's', l: 's' },
  '├': { u: 's', d: 's', r: 's' },
  '┤': { u: 's', d: 's', l: 's' },
  '┬': { d: 's', l: 's', r: 's' },
  '┴': { u: 's', l: 's', r: 's' },
  '┼': { u: 's', d: 's', l: 's', r: 's' },
  '┄': { l: 'd', r: 'd' },
  '┈': { l: 'd', r: 'd' },
  '╌': { l: 'd', r: 'd' },
  '┆': { u: 'd', d: 'd' },
  '┊': { u: 'd', d: 'd' },
  '╎': { u: 'd', d: 'd' },
}

const num = (n: number): string => String(Math.round(n * 100) / 100)

const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')

type Seg = { a: number; b: number }

/** Merge touching or overlapping intervals. */
function merge(segs: Seg[]): Seg[] {
  const sorted = [...segs].sort((p, q) => p.a - q.a)
  const out: Seg[] = []
  for (const s of sorted) {
    const last = out[out.length - 1]
    if (last && s.a <= last.b + 1e-9) last.b = Math.max(last.b, s.b)
    else out.push({ ...s })
  }
  return out
}

export function linesToSvg(lines: Line[], opts: Partial<SvgOpts> = {}): { svg: string; width: number; height: number } {
  const o: SvgOpts = { ...DEFAULTS, ...opts }
  const { cellW, cellH } = o
  let cols = 0
  const rows = lines.length

  // Per-line cells as code points with their style.
  const grid: { ch: string; style: Style }[][] = lines.map(line => {
    const cells: { ch: string; style: Style }[] = []
    for (const sp of line) for (const ch of Array.from(sp.text)) cells.push({ ch, style: sp.style })
    cols = Math.max(cols, cells.length)
    return cells
  })

  const width = Math.max(1, Math.ceil(cols * cellW))
  const height = Math.max(1, Math.ceil(rows * cellH))

  // Collect arms as intervals: horizontal per (row, style, dash), vertical per (column, style, dash).
  const hSegs = new Map<string, Seg[]>()
  const vSegs = new Map<string, Seg[]>()
  const push = (m: Map<string, Seg[]>, key: string, a: number, b: number) => {
    const list = m.get(key)
    if (list) list.push({ a, b })
    else m.set(key, [{ a, b }])
  }
  const texts: string[] = []
  const shapes: string[] = []

  // Studio-style shapes for instruction symbols: contact, negated contact, coils, tag boxes.
  const bar = 0.35 * cellH // half-height of contact bars
  const coilH = 0.425 * cellH // half-height of coil arcs
  const coilRx = 0.45 * cellW // how far a coil arc bulges
  const lineEl = (x1: number, y1: number, x2: number, y2: number) =>
    `<line class="symbol" x1="${num(x1)}" y1="${num(y1)}" x2="${num(x2)}" y2="${num(y2)}"/>`
  // A half-ellipse arc bulging left (apex at `apex`, chord at apex + rx) or right.
  const arc = (apex: number, cy: number, rx: number, h: number, left: boolean) => {
    const e = left ? apex + rx : apex - rx
    return `<path class="symbol" d="M${num(e)} ${num(cy - h)}A${num(rx)} ${num(h)} 0 0 ${left ? 0 : 1} ${num(e)} ${num(cy + h)}"/>`
  }
  // Draws the shape for a symbol run of cells x0..x1 in row y; false when the run is not a known symbol.
  const drawSymbol = (y: number, x0: number, x1: number, text: string, pinOnly = false): boolean => {
    const cy = y * cellH + cellH / 2
    const cl = x0 * cellW + cellW / 2 // centre of the first cell
    const cr = x1 * cellW + cellW / 2 // centre of the last cell
    const lead = (a: number, b: number) => push(hSegs, `${y}|wire|s`, a, b)
    const label = (from: number, to: number, t: string, scale = 1) => {
      const w = (to - from) * cellW
      const inset = (w - w * scale) / 2
      const size = scale === 1 ? '' : ` style="font-size:${num(o.fontSize * scale)}px"`
      texts.push(
        `<text class="symbol" x="${num(from * cellW + inset)}" y="${num(y * cellH + cellH * 0.72)}" textLength="${num(w * scale)}"${size} lengthAdjust="spacingAndGlyphs">${esc(t)}</text>`,
      )
    }
    const chars = Array.from(text)
    const n = chars.length
    // Output pin: wire leads (─) around a rounded pill; a run with no leading ─ is a coil or round tag instead.
    const pin = /^(─+)\(([A-Za-z0-9_]+)\)(─*)$/.exec(text)
    if (pin) {
      const lead0 = (pin[1] as string).length
      const name = pin[2] as string
      const pl = (x0 + lead0) * cellW + cellW / 2 // '(' centre
      const pr = (x1 - (pin[3] as string).length) * cellW + cellW / 2 // ')' centre
      const h = 0.7 * cellH
      lead(x0 * cellW, pl)
      if ((pin[3] as string).length > 0) lead(pr, (x1 + 1) * cellW)
      shapes.push(`<rect class="symbol" x="${num(pl)}" y="${num(cy - h / 2)}" width="${num(pr - pl)}" height="${num(h)}" rx="${num(h / 2)}"/>`)
      label(x0 + lead0 + 1, x1 - (pin[3] as string).length, name, 0.75)
      return true
    }
    if (pinOnly) return false
    if (text === '┤ ├' || text === '┤/├') {
      lead(x0 * cellW, cl)
      lead(cr, (x1 + 1) * cellW)
      shapes.push(lineEl(cl, cy - bar, cl, cy + bar), lineEl(cr, cy - bar, cr, cy + bar))
      if (text === '┤/├') shapes.push(lineEl(cl, cy + bar, cr, cy - bar))
      return true
    }
    if (n === 3 && chars[0] === '(' && chars[2] === ')') {
      lead(x0 * cellW, cl)
      lead(cr, (x1 + 1) * cellW)
      shapes.push(arc(cl, cy, coilRx, coilH, true), arc(cr, cy, coilRx, coilH, false))
      if (chars[1] !== ' ') label(x0 + 1, x1, chars[1] as string, 0.75)
      return true
    }
    if (n >= 3 && chars[0] === '[' && chars[n - 1] === ']' && !chars.slice(1, -1).some(c => c === '[' || c === ']')) {
      lead(x0 * cellW, cl)
      lead(cr, (x1 + 1) * cellW)
      const h = 0.4 * cellH
      shapes.push(`<rect class="symbol" x="${num(cl)}" y="${num(cy - h)}" width="${num(cr - cl)}" height="${num(2 * h)}"/>`)
      label(x0 + 1, x1, chars.slice(1, -1).join(''))
      return true
    }
    if (n >= 4 && chars[0] === '(' && chars[n - 1] === ')' && !chars.slice(1, -1).some(c => c === '(' || c === ')')) {
      lead(x0 * cellW, cl)
      lead(cr, (x1 + 1) * cellW)
      shapes.push(arc(cl, cy, coilRx, coilH, true), arc(cr, cy, coilRx, coilH, false))
      label(x0 + 1, x1, chars.slice(1, -1).join(''))
      return true
    }
    // An instruction box's top border: shade the header (mnemonic) row and separate it from the operand rows.
    const below = grid[y + 1]
    if (
      n >= 3 && chars[0] === '┌' && chars[n - 1] === '┐' && below !== undefined &&
      below[x0]?.ch === '│' && below[x1]?.ch === '│' &&
      below.slice(x0 + 1, x1).some(c => c.style === 'mnemonic')
    ) {
      const sep = (y + 2) * cellH
      shapes.push(`<rect class="hdr" x="${num(cl)}" y="${num(cy)}" width="${num(cr - cl)}" height="${num(sep - cy)}"/>`)
      shapes.push(lineEl(cl, sep, cr, sep))
    }
    return false
  }

  grid.forEach((cells, y) => {
    // Symbol runs drawn as shapes; their cells are skipped below.
    const skip = new Set<number>()
    for (let x = 0; x < cells.length; ) {
      if ((cells[x] as { style: Style }).style !== 'symbol') {
        x++
        continue
      }
      let e = x
      while (e + 1 < cells.length && (cells[e + 1] as { style: Style }).style === 'symbol') e++
      const text = cells.slice(x, e + 1).map(c => c.ch).join('')
      if (drawSymbol(y, x, e, text)) for (let k = x; k <= e; k++) skip.add(k)
      // a pin run starts with the box's own ├ border, which draws as usual
      else if (text.startsWith('├') && drawSymbol(y, x + 1, e, text.slice(1), true)) for (let k = x + 1; k <= e; k++) skip.add(k)
      x = e + 1
    }
    let run: { start: number; text: string; style: Style } | null = null
    const flush = () => {
      if (!run) return
      const len = Array.from(run.text).length
      const base = y * cellH + cellH * 0.72
      texts.push(
        `<text class="${run.style}" x="${num(run.start * cellW)}" y="${num(base)}" textLength="${num(len * cellW)}" lengthAdjust="spacingAndGlyphs">${esc(run.text)}</text>`,
      )
      run = null
    }
    cells.forEach((c, x) => {
      if (skip.has(x)) {
        flush()
        return
      }
      const arms = BOX[c.ch]
      if (arms) {
        flush()
        const cx = x * cellW + cellW / 2
        const cy = y * cellH + cellH / 2
        if (arms.l) push(hSegs, `${y}|${c.style}|${arms.l}`, x * cellW, cx)
        if (arms.r) push(hSegs, `${y}|${c.style}|${arms.r}`, cx, (x + 1) * cellW)
        if (arms.u) push(vSegs, `${x}|${c.style}|${arms.u}`, y * cellH, cy)
        if (arms.d) push(vSegs, `${x}|${c.style}|${arms.d}`, cy, (y + 1) * cellH)
      } else if (c.ch === ' ') {
        flush()
      } else if (run && run.style === c.style && run.start + Array.from(run.text).length === x) {
        run.text += c.ch
      } else {
        flush()
        run = { start: x, text: c.ch, style: c.style }
      }
    })
    flush()
  })

  const dash = (k: string) => (k === 'd' ? ' stroke-dasharray="3 3"' : '')
  const lineEls: string[] = []
  for (const [key, segs] of hSegs) {
    const [y, style, kind] = key.split('|') as [string, string, string]
    const cy = Number(y) * cellH + cellH / 2
    for (const s of merge(segs)) {
      lineEls.push(`<line class="${style}" x1="${num(s.a)}" y1="${num(cy)}" x2="${num(s.b)}" y2="${num(cy)}"${dash(kind)}/>`)
    }
  }
  for (const [key, segs] of vSegs) {
    const [x, style, kind] = key.split('|') as [string, string, string]
    const cx = Number(x) * cellW + cellW / 2
    for (const s of merge(segs)) {
      lineEls.push(`<line class="${style}" x1="${num(cx)}" y1="${num(s.a)}" x2="${num(cx)}" y2="${num(s.b)}"${dash(kind)}/>`)
    }
  }

  const css = `text{font-family:${FONT};font-size:${o.fontSize}px;white-space:pre}line,path,rect{stroke-width:${o.strokeWidth};stroke-linecap:butt}path[class],rect[class]{fill:none}${svgCss(o.palette)}`
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<style>${css}</style>${lineEls.join('')}${shapes.join('')}${texts.join('')}</svg>`
  return { svg, width, height }
}
