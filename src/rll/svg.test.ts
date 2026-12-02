import { expect, test } from 'claude-code/testing'
import { renderRung } from './layout'
import type { Line } from './layout'
import { DEFAULT_PALETTE } from '../palette'
import { linesToSvg } from './svg'

const wire = (text: string): Line => [{ text, style: 'wire' }]
const count = (s: string, re: RegExp) => (s.match(re) ?? []).length

test('a horizontal wire run becomes a single line', () => {
  const { svg } = linesToSvg([wire('─────')])
  expect(count(svg, /<line /g)).toBe(1)
  expect(svg).toContain('x1="0"')
  expect(svg).toContain('x2="42"')
})

test('a vertical run becomes a single line', () => {
  const { svg } = linesToSvg([wire('│'), wire('│'), wire('│')])
  expect(count(svg, /<line /g)).toBe(1)
  expect(svg).toContain('y1="0"')
  expect(svg).toContain('y2="54"')
})

test('junctions produce the right arms', () => {
  // ┬ at column 1: left+right merge with the wires, down is a separate vertical half-cell.
  const { svg } = linesToSvg([wire('─┬─'), wire(' │ ')])
  expect(count(svg, /<line /g)).toBe(2)
  expect(svg).toContain('x1="0" y1="9" x2="25.2" y2="9"')
  expect(svg).toContain('x1="12.6" y1="9" x2="12.6" y2="36"')
  // ┤ has up, down and left arms only.
  const t = linesToSvg([wire('┤')]).svg
  expect(count(t, /<line /g)).toBe(2) // up+down merge into one vertical
  expect(t).not.toContain('x2="8.4" y2="9"')
})

test('dashed arms carry a dasharray', () => {
  const { svg } = linesToSvg([wire('┄┄'), wire('┆')])
  expect(count(svg, /stroke-dasharray/g)).toBe(2)
})

test('text runs get x and textLength, spaces split runs, styles split runs', () => {
  const { svg } = linesToSvg([
    [
      { text: ' ', style: 'plain' },
      { text: 'XIC', style: 'mnemonic' },
      { text: 'a b', style: 'operand' },
    ],
  ])
  expect(svg).toContain('<text class="mnemonic" x="8.4" y="12.96" textLength="25.2" lengthAdjust="spacingAndGlyphs">XIC</text>')
  expect(svg).toContain('<text class="operand" x="33.6" y="12.96" textLength="8.4"')
  expect(svg).toContain('<text class="operand" x="50.4" y="12.96" textLength="8.4"')
  expect(count(svg, /<text /g)).toBe(3)
})

test('text is XML-escaped', () => {
  const { svg } = linesToSvg([[{ text: `<&>"'`, style: 'plain' }]])
  expect(svg).toContain('&lt;&amp;&gt;&quot;&apos;</text>')
})

test('width and height follow the grid and options', () => {
  const r = linesToSvg([wire('───'), wire('──')])
  expect(r.width).toBe(26) // ceil(3 * 8.4)
  expect(r.height).toBe(36)
  expect(r.svg).toContain('width="26" height="36"')
  const r2 = linesToSvg([wire('──')], { cellW: 10, cellH: 20 })
  expect([r2.width, r2.height]).toEqual([20, 20])
})

test('a realistic rung renders compact SVG with no box characters in text', () => {
  const lines = renderRung({ number: 3, text: 'XIC(a)[XIO(b) ,XIC(c) ]OTE(d);' }, { width: 80 })
  const { svg, width, height } = linesToSvg(lines)
  expect(svg.length).toBeLessThan(131072)
  expect(svg.startsWith('<svg ')).toBe(true)
  expect(svg.endsWith('</svg>')).toBe(true)
  expect(width).toBeGreaterThan(0)
  expect(height).toBe(lines.length * 18)
  const textBodies = [...svg.matchAll(/<text [^>]*>([^<]*)<\/text>/g)].map(m => m[1] as string)
  expect(textBodies.length).toBeGreaterThan(0)
  for (const t of textBodies) expect(t).not.toMatch(/[─-╿]/)
  expect(svg).toContain('>a</text>')
})

test('a custom palette reaches the CSS', () => {
  const { svg } = linesToSvg([[{ text: 'a', style: 'operand' }]], { palette: { ...DEFAULT_PALETTE, operand: '#00ff00' } })
  expect(svg).toContain('.operand{fill:#00ff00;stroke:#00ff00;}')
})

// A row of wire, a symbol run, wire: cells 0..1 wire, symbol from cell 2.
const sym = (text: string): Line[] => [[{ text: '──', style: 'wire' }, { text, style: 'symbol' }, { text: '──', style: 'wire' }]]
const lineAt = (svg: string, cls: string) =>
  [...svg.matchAll(new RegExp(`<line class="${cls}" x1="([\\d.]+)" y1="([\\d.]+)" x2="([\\d.]+)" y2="([\\d.]+)"`, 'g'))].map(m => m.slice(1).map(Number))

test('a contact is two bars with the wire running into them', () => {
  const { svg } = linesToSvg(sym('┤ ├'))
  // bars at the centres of cells 2 and 4: 2*8.4+4.2 = 21 and 4*8.4+4.2 = 37.8; height 0.7*18 = 12.6 around y=9
  const bars = lineAt(svg, 'symbol')
  expect(bars).toEqual([[21, 2.7, 21, 15.3], [37.8, 2.7, 37.8, 15.3]])
  // one merged wire each side reaches the bars exactly: 0..21 and 37.8..(7*8.4=58.8)
  expect(lineAt(svg, 'wire')).toEqual([[0, 9, 21, 9], [37.8, 9, 58.8, 9]])
  expect(svg).not.toMatch(/[┤├]/)
})

test('a negated contact adds a diagonal from the left bar bottom to the right bar top', () => {
  const { svg } = linesToSvg(sym('┤/├'))
  expect(lineAt(svg, 'symbol')).toContainEqual([21, 15.3, 37.8, 2.7])
  expect(count(svg, /<line class="symbol"/g)).toBe(3)
  expect(svg).not.toMatch(/[┤├]/)
  expect(svg).not.toContain('>/</text>')
})

test('coils draw two tall arcs bulging 0.45 cell, apex at the paren cell centres, and a smaller centred letter', () => {
  for (const [text, letter] of [['( )', ''], ['(L)', 'L'], ['(U)', 'U']] as const) {
    const { svg } = linesToSvg(sym(text))
    expect(count(svg, /<path class="symbol"/g)).toBe(2)
    // 0.85 * 18 = 15.3 tall (y 1.35..16.65); left chord at 21 + 3.78, right chord at 37.8 - 3.78
    expect(svg).toContain('d="M24.78 1.35A3.78 7.65 0 0 0 24.78 16.65"')
    expect(svg).toContain('d="M34.02 1.35A3.78 7.65 0 0 1 34.02 16.65"')
    expect(lineAt(svg, 'wire')).toEqual([[0, 9, 21, 9], [37.8, 9, 58.8, 9]])
    const body = svg.replace(/<style>.*<\/style>/, '')
    expect(body).not.toMatch(/>[()]</)
    if (letter) expect(body).toContain(`x="26.25" y="12.96" textLength="6.3" style="font-size:10.5px" lengthAdjust="spacingAndGlyphs">${letter}</text>`)
    else expect(count(body, /<text /g)).toBe(0)
  }
})

test('a square tag box is a rectangle between the bracket cell centres with the label inside', () => {
  const { svg } = linesToSvg(sym('[ONS]'))
  // cells 2..6: centres 21 and 6*8.4+4.2 = 54.6
  expect(svg).toContain('<rect class="symbol" x="21" y="1.8" width="33.6" height="14.4"/>')
  expect(svg).toContain('x="25.2" y="12.96" textLength="25.2" lengthAdjust="spacingAndGlyphs">ONS</text>')
  expect(lineAt(svg, 'wire')).toEqual([[0, 9, 21, 9], [54.6, 9, 75.6, 9]])
  expect(svg.replace(/<style>.*<\/style>/, '')).not.toMatch(/>[[\]]</)
})

test('a round tag with a long label is two arcs with the label inside', () => {
  const { svg } = linesToSvg(sym('(OSR)'))
  expect(count(svg, /<path class="symbol"/g)).toBe(2)
  expect(svg).toContain('lengthAdjust="spacingAndGlyphs">OSR</text>')
  expect(svg).not.toContain('>(OSR)<')
})

test('an unknown symbol run is drawn as before', () => {
  const { svg } = linesToSvg([[{ text: '┌──┐', style: 'symbol' }]])
  expect(count(svg, /<line /g)).toBe(3)
  expect(count(svg, /<path |<rect /g)).toBe(0)
  const t = linesToSvg([[{ text: '<>', style: 'symbol' }]]).svg
  expect(t).toContain('&lt;&gt;</text>')
})

test('shapes are not filled', () => {
  expect(linesToSvg(sym('[X]')).svg).toContain('path[class],rect[class]{fill:none}')
})

const rungSvg = (text: string, density: 'normal' | 'compact' = 'normal') => linesToSvg(renderRung({ number: 0, text }, { width: 80, density }))

test('an instruction box gets a shaded header band and a separator under the mnemonic row', () => {
  const lines = renderRung({ number: 0, text: 'TON(t,?,?);' }, { width: 80 })
  const { svg } = linesToSvg(lines)
  expect(count(svg, /<rect class="hdr"/g)).toBe(1)
  // find the top border row: the line holding the box's first ┌
  const top = lines.findIndex(l => l.some(s => s.text.includes('┌')))
  const m = /<rect class="hdr" x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"\/>/.exec(svg)
  expect(Number(m?.[2])).toBe(top * 18 + 9)
  expect(Number(m?.[2]) + Number(m?.[4])).toBe((top + 2) * 18)
  // the separator spans the same width at the band's bottom edge
  const x = Number(m?.[1])
  const w = Number(m?.[3])
  expect(lineAt(svg, 'symbol')).toContainEqual([x, (top + 2) * 18, x + w, (top + 2) * 18])
  // the band is drawn before any text
  expect(svg.indexOf('class="hdr"')).toBeLessThan(svg.indexOf('<text'))
})

test('rungs without instruction boxes have no header band', () => {
  expect(rungSvg('XIC(a)OTE(b);').svg).not.toContain('class="hdr"')
})

test('output pins are rounded pills on wire leads, in both densities', () => {
  for (const density of ['normal', 'compact'] as const) {
    const { svg } = rungSvg('TON(t,?,?);', density)
    expect(count(svg, /<rect class="symbol"[^>]* rx="/g)).toBe(2) // (DN) and (TT)? at least the declared pins
    expect(svg).toContain('>DN</text>')
    expect(svg).toContain('>EN</text>')
    const body = svg.replace(/<style>.*<\/style>/, '')
    expect(body).not.toMatch(/>\([A-Z]+\)</)
    expect(body).toContain('style="font-size:10.5px"')
  }
})

test('a pin run keeps its box border, and a coil or round tag with no leads is not a pin', () => {
  const { svg } = linesToSvg([[{ text: '├', style: 'symbol' }, { text: '─(EN)─', style: 'symbol' }, { text: '──', style: 'wire' }]])
  // ├ draws as box geometry (u, d, r arms); the pill sits from the ( cell centre (cell 2) to the ) cell centre (cell 5)
  expect(svg).toContain('<rect class="symbol" x="21" y="2.7" width="25.2" height="12.6" rx="6.3"/>')
  expect(svg).toContain('>EN</text>')
  const coil = linesToSvg([[{ text: '(JMP)', style: 'symbol' }]]).svg
  expect(coil).toContain('<path class="symbol"')
  expect(coil).not.toContain('rx="6.3"')
})
