import { expect, test } from 'claude-code/testing'
import { DEFAULT_PALETTE, paletteFromOptions, rllTextStyles, stTextStyles, svgCss } from './palette'

test('no options gives the default palette', () => {
  const r = paletteFromOptions({})
  expect(r.palette).toEqual(DEFAULT_PALETTE)
  expect(r.invalid).toEqual([])
})

test('hex and color names are accepted, case-insensitively and trimmed', () => {
  const r = paletteFromOptions({ color_operand: '#0F0', color_error: '#AABBCC', color_literal: ' Red ', color_wire: 'white' })
  expect(r.palette.operand).toBe('#0F0')
  expect(r.palette.error).toBe('#AABBCC')
  expect(r.palette.literal).toBe('red')
  expect(r.palette.wire).toBe('white')
  expect(r.invalid).toEqual([])
})

test('invalid values fall back to the default and are reported', () => {
  const r = paletteFromOptions({ color_operand: 'red!', color_error: '#12', color_st_call: 'rgb(1,2,3)', color_literal: 5, color_st_string: 'banana' })
  expect(r.palette.operand).toBe(DEFAULT_PALETTE.operand)
  expect(r.palette.error).toBe(DEFAULT_PALETTE.error)
  expect(r.palette.stCall).toBe(DEFAULT_PALETTE.stCall)
  expect(r.invalid).toEqual(['color_operand', 'color_literal', 'color_error', 'color_st_string', 'color_st_call'])
})

test('an empty value means the default', () => {
  const r = paletteFromOptions({ color_operand: '', color_wire: '', color_description: '' })
  expect(r.palette).toEqual(DEFAULT_PALETTE)
  expect(r.invalid).toEqual([])
})

test('text styles: empty wire has no color, mnemonic and ST keyword stay bold, empty description and rung number dim', () => {
  const t = rllTextStyles(DEFAULT_PALETTE)
  expect(t.wire).toEqual({})
  expect(t.mnemonic).toEqual({ bold: true })
  expect(t.operand).toEqual({ color: '#ff8c1a' })
  expect(t.desc).toEqual({ dimColor: true })
  expect(t.rungNo).toEqual({ dimColor: true })
  expect(stTextStyles(DEFAULT_PALETTE).keyword).toEqual({ color: '#569cd6', bold: true })
  const c = rllTextStyles({ ...DEFAULT_PALETTE, wire: 'white', mnemonic: '#fff', description: 'gray', rungNumber: '#999' })
  expect(c.symbol).toEqual({ color: 'white' })
  expect(c.mnemonic).toEqual({ bold: true, color: '#fff' })
  expect(c.desc).toEqual({ color: 'gray' })
  expect(c.rungNo).toEqual({ color: '#999' })
})

test('css: default palette keeps the theme foreground with a light-scheme override', () => {
  const css = svgCss(DEFAULT_PALETTE)
  expect(css).toContain('.wire,.symbol,.plain{fill:#d4d4d4;stroke:#d4d4d4;}')
  expect(css).toContain('.operand{fill:#ff8c1a;stroke:#ff8c1a;}')
  expect(css).toContain('.desc{fill:#d4d4d4;stroke:#d4d4d4;opacity:0.6;}')
  expect(css).toContain('@media (prefers-color-scheme: light){.wire,.symbol,.plain,.mnemonic,.desc,.rungNo{fill:#1f1f1f;stroke:#1f1f1f}rect.hdr{fill:#1f1f1f}}')
  expect(css).toContain('rect.hdr{fill:#d4d4d4;stroke:none;opacity:0.12}')
  expect(css.endsWith('text[class]{stroke:none}')).toBe(true)
})

test('css: a set wire color applies to both schemes, with no light override', () => {
  const css = svgCss({ ...DEFAULT_PALETTE, wire: '#00aaff' })
  expect(css).toContain('.wire,.symbol,.plain{fill:#00aaff;stroke:#00aaff;}')
  expect(css).toContain('.mnemonic{fill:#00aaff;stroke:#00aaff;font-weight:bold;}')
  expect(css).toContain('.desc{fill:#00aaff;stroke:#00aaff;opacity:0.6;}')
  expect(css).not.toContain('prefers-color-scheme')
})

test('css: a set description or rung number color is drawn at full opacity', () => {
  const css = svgCss({ ...DEFAULT_PALETTE, description: '#888', rungNumber: 'gray' })
  expect(css).toContain('.desc{fill:#888;stroke:#888;}')
  expect(css).toContain('.rungNo{fill:gray;stroke:gray;}')
})

test('css: only the unset theme-colored classes get the light override', () => {
  const css = svgCss({ ...DEFAULT_PALETTE, mnemonic: '#fff' })
  expect(css).toContain('@media (prefers-color-scheme: light){.wire,.symbol,.plain,.desc,.rungNo{')
})

test('css: the header band follows the wire color, in both schemes when it is set', () => {
  const css = svgCss({ ...DEFAULT_PALETTE, wire: '#00aaff' })
  expect(css).toContain('rect.hdr{fill:#00aaff;stroke:none;opacity:0.12}')
  expect(css).not.toContain('rect.hdr{fill:#1f1f1f}')
})
