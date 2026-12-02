// The ladder and ST colours, shared by the Text rendering (hooks/register.tsx) and the SVG (rll/svg.ts).

import type { Style } from './rll/layout'
import type { StKind } from './st/highlight'

export type Palette = {
  /** Wires, symbols and plain text; '' is the surface's default foreground. */
  wire: string
  /** Instruction mnemonics (bold); '' is the default foreground. */
  mnemonic: string
  operand: string
  literal: string
  /** Operand descriptions; '' is dimmed. */
  description: string
  rungComment: string
  /** Rung numbers; '' is dimmed. */
  rungNumber: string
  error: string
  stKeyword: string
  stComment: string
  stString: string
  stNumber: string
  stCall: string
}

export const DEFAULT_PALETTE: Palette = {
  wire: '',
  mnemonic: '',
  operand: '#ff8c1a',
  literal: '#ff8c1a',
  description: '',
  rungComment: '#3fbf3f',
  rungNumber: '',
  error: '#ff5555',
  stKeyword: '#569cd6',
  stComment: '#3fbf3f',
  stString: '#ce9178',
  stNumber: '#b5cea8',
  stCall: '#dcdcaa',
}

/** The option behind each palette key. */
export const PALETTE_OPTIONS: Record<keyof Palette, string> = {
  wire: 'color_wire',
  mnemonic: 'color_mnemonic',
  operand: 'color_operand',
  literal: 'color_literal',
  description: 'color_description',
  rungComment: 'color_rung_comment',
  rungNumber: 'color_rung_number',
  error: 'color_error',
  stKeyword: 'color_st_keyword',
  stComment: 'color_st_comment',
  stString: 'color_st_string',
  stNumber: 'color_st_number',
  stCall: 'color_st_call',
}

const HEX_RE = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i
// Names the terminal and CSS both understand.
const NAMES = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white', 'gray', 'grey']

/** The palette from the plugin options (hex or black, red, green, yellow, blue, magenta, cyan, white, gray, grey). '' means the default; an invalid value is replaced by the default and its option name reported. */
export function paletteFromOptions(options: Readonly<Record<string, unknown>>): { palette: Palette; invalid: string[] } {
  const palette: Palette = { ...DEFAULT_PALETTE }
  const invalid: string[] = []
  for (const key of Object.keys(PALETTE_OPTIONS) as (keyof Palette)[]) {
    const name = PALETTE_OPTIONS[key]
    const raw = options[name]
    if (raw === undefined || raw === null) continue
    const v = typeof raw === 'string' ? raw.trim() : ''
    if (typeof raw !== 'string' || (v !== '' && !HEX_RE.test(v) && !NAMES.includes(v.toLowerCase()))) {
      invalid.push(name)
      continue
    }
    if (v !== '') palette[key] = NAMES.includes(v.toLowerCase()) ? v.toLowerCase() : v
  }
  return { palette, invalid }
}

const color = (c: string): Record<string, unknown> => (c === '' ? {} : { color: c })

/** Text props for each rung style. */
export function rllTextStyles(p: Palette): Record<Style, Record<string, unknown>> {
  return {
    wire: color(p.wire),
    symbol: color(p.wire),
    plain: color(p.wire),
    mnemonic: { bold: true, ...color(p.mnemonic) },
    operand: color(p.operand),
    literal: color(p.literal),
    desc: p.description === '' ? { dimColor: true } : color(p.description),
    comment: color(p.rungComment),
    rungNo: p.rungNumber === '' ? { dimColor: true } : color(p.rungNumber),
    error: color(p.error),
  }
}

/** Text props for each ST token kind. */
export function stTextStyles(p: Palette): Record<StKind, Record<string, unknown>> {
  return {
    keyword: { ...color(p.stKeyword), bold: true },
    comment: color(p.stComment),
    string: color(p.stString),
    number: color(p.stNumber),
    call: color(p.stCall),
    operator: {},
    plain: {},
  }
}

const DARK_FG = '#d4d4d4'
const LIGHT_FG = '#1f1f1f'

/**
 * The CSS for the SVG's style classes. fill colours text and stroke colours lines. A '' wire (or mnemonic) uses the
 * theme foreground, light-scheme aware; a set colour applies to both schemes.
 */
export function svgCss(p: Palette): string {
  type Item = { sel: string; c: string; extra: string }
  const items: Item[] = [
    { sel: '.wire,.symbol,.plain', c: p.wire, extra: '' },
    { sel: '.mnemonic', c: p.mnemonic || p.wire, extra: 'font-weight:bold;' },
    { sel: '.operand', c: p.operand, extra: '' },
    { sel: '.literal', c: p.literal, extra: '' },
    { sel: '.comment', c: p.rungComment, extra: '' },
    { sel: '.error', c: p.error, extra: '' },
    { sel: '.desc', c: p.description || p.wire, extra: p.description === '' ? 'opacity:0.6;' : '' },
    { sel: '.rungNo', c: p.rungNumber || p.wire, extra: p.rungNumber === '' ? 'opacity:0.6;' : '' },
  ]
  const rules: string[] = []
  const light: string[] = []
  for (const it of items) {
    const c = it.c === '' ? DARK_FG : it.c
    rules.push(`${it.sel}{fill:${c};stroke:${c};${it.extra}}`)
    if (it.c === '') light.push(it.sel)
  }
  // The shaded header band of instruction boxes: the wire color, faint.
  rules.push(`rect.hdr{fill:${p.wire === '' ? DARK_FG : p.wire};stroke:none;opacity:0.12}`)
  const lightHdr = p.wire === '' ? `rect.hdr{fill:${LIGHT_FG}}` : ''
  if (light.length > 0) {
    rules.push(`@media (prefers-color-scheme: light){${light.join(',')}{fill:${LIGHT_FG};stroke:${LIGHT_FG}}${lightHdr}}`)
  }
  rules.push('text[class]{stroke:none}') // outranks the class rules above
  return rules.join('')
}
