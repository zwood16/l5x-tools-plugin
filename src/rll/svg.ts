// Converts the rung character grid (Line[]) into an SVG: box-drawing characters become line geometry, everything
// else becomes text runs pinned to the cell grid, so the result does not depend on the viewer's font.

import type { Line, Style } from './layout'

export type SvgOpts = {
  cellW: number
  cellH: number
  fontSize: number
  strokeWidth: number
}

const DEFAULTS: SvgOpts = { cellW: 8.4, cellH: 18, fontSize: 14, strokeWidth: 1.25 }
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

const STYLE_CSS = [
  // fill colours text, stroke colours lines; text gets no stroke (a stroke would thicken every glyph)
  '.wire,.symbol,.plain{fill:#d4d4d4;stroke:#d4d4d4}',
  '.mnemonic{fill:#d4d4d4;stroke:#d4d4d4;font-weight:bold}',
  '.operand,.literal{fill:#ff8c1a;stroke:#ff8c1a}',
  '.comment{fill:#3fbf3f;stroke:#3fbf3f}',
  '.error{fill:#ff5555;stroke:#ff5555}',
  '.desc,.rungNo{fill:#d4d4d4;stroke:#d4d4d4;opacity:0.6}',
  '@media (prefers-color-scheme: light){.wire,.symbol,.plain,.mnemonic,.desc,.rungNo{fill:#1f1f1f;stroke:#1f1f1f}}',
  'text[class]{stroke:none}', // outranks the class rules above
].join('')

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

  grid.forEach((cells, y) => {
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

  const css = `text{font-family:${FONT};font-size:${o.fontSize}px;white-space:pre}line{stroke-width:${o.strokeWidth};stroke-linecap:butt}${STYLE_CSS}`
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<style>${css}</style>${lineEls.join('')}${texts.join('')}</svg>`
  return { svg, width, height }
}
