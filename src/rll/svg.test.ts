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
