// Instruction catalog: how each mnemonic is drawn.
// Operand labels and pins were verified against the Studio 5000 v38 help (operand
// tables plus the ladder graphics; the graphic wins where they disagree) on 2026-11-19.
// Still uncertain: the FAL operand order (graphic order used), the JXR labels (taken from the
// v33/v35 page; SoftLogix 5800 only), SCP (no help page found, so it is not listed), and the
// `output` flags (right-rail placement), which the help never documents: they are a best guess.
// Instructions with no ladder form (TONR, TOFR, RTOR, CTUD, SCL, BAND, BOR, BXOR, BNOT) are
// left out and draw as the generic unknown-instruction box.

export type Draw = 'contact' | 'contact-neg' | 'coil' | 'coil-l' | 'coil-u' | 'tag-box' | 'block'

export type CatalogEntry = {
  draw: Draw
  /** tag-box: the text inside the brackets. */
  label?: string
  /** tag-box: draw with ( ) instead of [ ]. */
  round?: boolean
  /** block: with no operands, draw as a small tag (label/round) instead of a box. */
  emptyAsTag?: boolean
  operandNames?: string[]
  /** Label for operands beyond operandNames (default 'Operand N'). */
  extraName?: string
  pins?: string[]
  /** Sits against the right rail. */
  output: boolean
}

const TABLE: Record<string, CatalogEntry> = {}

const add = (names: string[], e: CatalogEntry) => {
  for (const n of names) TABLE[n] = e
}
const block = (names: string[], operandNames: string[], output: boolean, extra: Partial<CatalogEntry> = {}) =>
  add(names, { draw: 'block', operandNames, output, ...extra })
const tag = (name: string, label: string, round: boolean, output: boolean) =>
  add([name], { draw: 'tag-box', label, round, output })

add(['XIC'], { draw: 'contact', output: false })
add(['XIO'], { draw: 'contact-neg', output: false })
add(['OTE'], { draw: 'coil', output: true })
add(['OTL'], { draw: 'coil-l', output: true })
add(['OTU'], { draw: 'coil-u', output: true })

tag('ONS', 'ONS', false, false)
tag('LBL', 'LBL', false, false)
tag('JMP', 'JMP', true, true)
tag('RES', 'RES', true, true)
tag('NOP', 'NOP', false, true)
tag('AFI', 'AFI', false, false)
tag('TND', 'TND', true, false)
tag('MCR', 'MCR', true, true)

block(['TON', 'TOF', 'RTO'], ['Timer', 'Preset', 'Accum'], true, { pins: ['EN', 'DN'] })
block(['CTU'], ['Counter', 'Preset', 'Accum'], true, { pins: ['CU', 'DN'] })
block(['CTD'], ['Counter', 'Preset', 'Accum'], true, { pins: ['CD', 'DN'] })
block(['MOV', 'MOVE'], ['Source', 'Dest'], true)
block(['EQU', 'EQ', 'NEQ', 'NE', 'LES', 'LT', 'GRT', 'GT', 'LEQ', 'LE', 'GEQ', 'GE'], ['Source A', 'Source B'], false)
block(['LIM', 'LIMIT'], ['Low Limit', 'Test', 'High Limit'], false)
block(['MEQ'], ['Source', 'Mask', 'Compare'], false)
block(['ADD', 'SUB', 'MUL', 'DIV', 'MOD', 'AND', 'OR', 'XOR'], ['Source A', 'Source B', 'Dest'], true)
block(['CPT'], ['Dest', 'Expression'], true)
block(['CMP'], ['Expression'], false)
block(['COP', 'CPS', 'FLL'], ['Source', 'Dest', 'Length'], true)
block(['CLR'], ['Dest'], true)
block(['NOT'], ['Source', 'Dest'], true)
block(['BTD'], ['Source', 'Source Bit', 'Dest', 'Dest Bit', 'Length'], true)
// JSR(Routine, InputCount, inputs..., returns...): the layout splits the operands; see blockSpec.
block(['JSR'], ['Routine Name'], true)
block(['SBR'], [], false, { extraName: 'Input Par', emptyAsTag: true, label: 'SBR', round: false })
block(['RET'], [], true, { extraName: 'Return Par', emptyAsTag: true, label: 'RET', round: true })
block(['MSG'], ['Message Control'], true, { pins: ['EN', 'DN', 'ER'] })
block(['OSR', 'OSF'], ['Storage Bit', 'Output Bit'], false, { pins: ['SB', 'OB'] })
block(['MVM'], ['Source', 'Mask', 'Dest'], true)
block(['SWPB'], ['Source', 'Order Mode', 'Dest'], true)
block(['ABS', 'NEG', 'SQRT', 'SQR'], ['Source', 'Dest'], true)
block(['BSL', 'BSR'], ['Array', 'Control', 'Source Bit', 'Length'], true, { pins: ['EN', 'DN'] })
block(['FFL'], ['Source', 'FIFO', 'Control', 'Length', 'Position'], true, { pins: ['EN', 'DN', 'EM'] })
block(['FFU'], ['FIFO', 'Dest', 'Control', 'Length', 'Position'], true, { pins: ['EU', 'DN', 'EM'] })
block(['LFL'], ['Source', 'LIFO', 'Control', 'Length', 'Position'], true, { pins: ['EN', 'DN', 'EM'] })
block(['LFU'], ['LIFO', 'Dest', 'Control', 'Length', 'Position'], true, { pins: ['EU', 'DN', 'EM'] })
block(['SQO'], ['Array', 'Mask', 'Dest', 'Control', 'Length', 'Position'], true, { pins: ['EN', 'DN'] })
block(['SQI'], ['Array', 'Mask', 'Source', 'Control', 'Length', 'Position'], false)
block(['SQL'], ['Array', 'Source', 'Control', 'Length', 'Position'], true, { pins: ['EN', 'DN'] })
// FAL operand order is the graphic's (Mode; Dest; Expression); the table says Expression; Destination.
block(['FAL'], ['Control', 'Length', 'Position', 'Mode', 'Dest', 'Expression'], true, { pins: ['EN', 'DN', 'ER'] })
block(['FSC'], ['Control', 'Length', 'Position', 'Mode', 'Expression'], false, { pins: ['EN', 'DN', 'ER'] })
block(['GSV'], ['Class Name', 'Instance Name', 'Attribute Name', 'Dest'], true)
block(['SSV'], ['Class Name', 'Instance Name', 'Attribute Name', 'Source'], true)
// JXR: SoftLogix 5800 only; labels from the v33/v35 page.
block(['JXR'], ['External Routine Name', 'External Routine Control'], true, { extraName: 'Parameter', pins: ['EN', 'DN', 'ER'] })

/** Catalog lookup. Unknown mnemonics (AOIs) get a generic output block. */
export function lookup(mnemonic: string): CatalogEntry {
  return TABLE[mnemonic.toUpperCase()] ?? { draw: 'block', output: true }
}

export function isKnown(mnemonic: string): boolean {
  return TABLE[mnemonic.toUpperCase()] !== undefined
}

/** Display names for a known block's operand rows. */
export function operandRowNames(mnemonic: string, count: number): string[] {
  const e = lookup(mnemonic)
  const out: string[] = []
  for (let i = 0; i < count; i++) out.push(e.operandNames?.[i] ?? e.extraName ?? `Operand ${i + 1}`)
  return out
}

/** Short operand names for the compact density. */
const COMPACT_NAMES: Record<string, string> = {
  'Source A': 'SrcA',
  'Source B': 'SrcB',
  Source: 'Src',
  Dest: 'Dest',
  Preset: 'Pre',
  Accum: 'Acc',
  Timer: 'Tmr',
  Counter: 'Ctr',
  Expression: 'Expr',
  Length: 'Len',
  Control: 'Ctl',
  Position: 'Pos',
  'Instance Name': 'Instance',
  'Attribute Name': 'Attribute',
  'Class Name': 'Class',
  'Input Par': 'In',
  'Return Par': 'Ret',
}

export function compactName(name: string): string {
  return COMPACT_NAMES[name] ?? name
}
