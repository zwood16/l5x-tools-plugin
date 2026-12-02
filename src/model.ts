// Pure helpers: build a ladder view from tool output or the show_ladder input.

import { parseRung } from './rll/parse'
import { isKnown } from './rll/catalog'
import type { LadderView, LadderRung, LadderOperands, LadderAoiDefs } from '../types'

/** Parse a tool result's text as JSON; tolerate text wrapped around the object. */
export function parseJsonText(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch (_e) {
    const a = text.indexOf('{')
    const b = text.lastIndexOf('}')
    if (a >= 0 && b > a) {
      try {
        return JSON.parse(text.slice(a, b + 1))
      } catch (_e2) {
        return undefined
      }
    }
    return undefined
  }
}

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)

/** The view for a get_routine_logic result, or null when it holds no rung text or lines. */
export function viewFromRoutineLogic(data: unknown): LadderView | null {
  if (!isObj(data)) return null
  const container = isObj(data.container) && typeof data.container.name === 'string' ? data.container.name : ''
  const routine = typeof data.routine === 'string' ? data.routine : ''
  const title = [container, routine].filter(x => x).join(' / ') || 'Routine'
  const source = typeof data.file === 'string' ? data.file : ''

  if (Array.isArray(data.rungs)) {
    const rungs: LadderRung[] = []
    for (const r of data.rungs) {
      if (!isObj(r) || typeof r.text !== 'string') continue
      rungs.push({
        number: typeof r.number === 'number' ? r.number : undefined,
        comment: typeof r.comment === 'string' && r.comment !== '' ? r.comment : undefined,
        text: r.text,
      })
    }
    if (rungs.length === 0) return null
    const nums = rungs.map(r => r.number).filter((n): n is number => n !== undefined)
    const total = typeof data.total_rungs === 'number' ? data.total_rungs : undefined
    let note: string | undefined
    if (nums.length > 0) {
      note = `rungs ${nums[0]}–${nums[nums.length - 1]}` + (total !== undefined ? ` of ${total}` : '')
    }
    const operands = isObj(data.operands) ? (data.operands as LadderOperands) : undefined
    return { kind: 'rll', title, source, rungs, operands, note }
  }

  // FBD and SFC routines also come back as `lines` (a text rendering); only ST is drawn.
  if (Array.isArray(data.lines) && (data.type === undefined || data.type === 'ST')) {
    const lines: { number: number; text: string }[] = []
    for (const l of data.lines) {
      if (isObj(l) && typeof l.text === 'string') {
        // get_routine_logic numbers ST lines from 0 (as the L5X does); Studio 5000's editor numbers them from 1.
        lines.push({ number: typeof l.number === 'number' ? l.number + 1 : lines.length + 1, text: l.text })
      }
    }
    if (lines.length === 0) return null
    const total = typeof data.total_lines === 'number' ? data.total_lines : undefined
    const first = (lines[0] as { number: number }).number
    const last = (lines[lines.length - 1] as { number: number }).number
    return { kind: 'st', title, source, lines, note: `lines ${first}–${last}` + (total !== undefined ? ` of ${total}` : '') }
  }
  return null
}

export type ProposeResult = { ok: true; view: LadderView; message: string; unknown: string[] } | { ok: false; message: string }

/** Validate show_ladder's input and build its view plus the text the model reads back. */
export function proposeView(input: unknown): ProposeResult {
  if (!isObj(input)) return { ok: false, message: 'show_ladder: input must be an object.' }
  const hasRungs = Array.isArray(input.rungs) && input.rungs.length > 0
  const hasSt = typeof input.st === 'string' && input.st !== ''
  const hasRoutine = typeof input.routine === 'string' && input.routine !== ''
  if (Number(hasRungs) + Number(hasSt) + Number(hasRoutine) !== 1) {
    return { ok: false, message: 'show_ladder: give exactly one of "rungs", "st" or "routine".' }
  }
  if (hasRoutine) return { ok: false, message: 'show_ladder: "routine" is resolved by the plugin, not by proposeView.' }
  // start_line is checked only with st; with rungs or routine it is ignored.
  const title = typeof input.title === 'string' && input.title !== '' ? input.title : 'Proposed'

  if (hasSt) {
    // start_line is the get_routine_logic (0-based) number of the first line; lines are drawn as Studio numbers them.
    const first = input.start_line === undefined ? 0 : input.start_line
    if (typeof first !== 'number' || !Number.isInteger(first) || first < 0) {
      return { ok: false, message: 'show_ladder: "start_line" must be an integer of 0 or more (the get_routine_logic number of the first line of "st").' }
    }
    const lines = (input.st as string).replace(/\r\n?/g, '\n').split('\n').map((text, i) => ({ number: first + 1 + i, text }))
    return {
      ok: true,
      view: { kind: 'st', title, source: 'proposed', lines },
      unknown: [],
      message: `Drew ${lines.length} line${lines.length === 1 ? '' : 's'} of structured text inline in the transcript.`,
    }
  }

  const rungs: LadderRung[] = []
  const problems: string[] = []
  ;(input.rungs as unknown[]).forEach((r, i) => {
    if (!isObj(r) || typeof r.text !== 'string') {
      problems.push(`rung at index ${i}: missing "text"`)
      return
    }
    const number = typeof r.number === 'number' ? r.number : undefined
    const comment = typeof r.comment === 'string' && r.comment !== '' ? r.comment : undefined
    rungs.push({ number, comment, text: r.text })
    const p = parseRung(r.text)
    if (!p.ok) problems.push(`rung ${number ?? `at index ${i}`}: ${p.errors.join('; ')}`)
  })
  const operands = isObj(input.operands) ? (input.operands as LadderOperands) : undefined
  const aoiDefs = isObj(input.aoiDefs) ? (input.aoiDefs as LadderAoiDefs) : undefined
  let message = `Drew ${rungs.length} rung${rungs.length === 1 ? '' : 's'} inline in the transcript.`
  if (problems.length > 0) {
    message += ` ${problems.length} failed to parse (drawn as errors; fix the rung text and call show_ladder again):\n` + problems.join('\n')
  }
  const defined = Object.keys(aoiDefs ?? {}).map(n => n.toLowerCase())
  const unknown = nonCatalogMnemonics(rungs).filter(m => !defined.includes(m.toLowerCase()))
  return { ok: true, view: { kind: 'rll', title, source: 'proposed', rungs, operands, aoiDefs }, message, unknown }
}

/** Every mnemonic used in rung text that is not a catalog instruction, deduplicated. */
export function nonCatalogMnemonics(rungs: LadderRung[]): string[] {
  const out: string[] = []
  const walk = (seq: ReturnType<typeof parseRung>['rung']) => {
    for (const e of seq) {
      if (e.kind === 'branch') e.legs.forEach(walk)
      else if (!isKnown(e.mnemonic) && !out.includes(e.mnemonic)) out.push(e.mnemonic)
    }
  }
  for (const r of rungs) walk(parseRung(r.text).rung)
  return out
}

/** AOI names from a list_aois result. */
export function aoiNamesFrom(data: unknown): string[] | undefined {
  if (!isObj(data) || !Array.isArray(data.aois)) return undefined
  return data.aois.filter(isObj).map(a => a.name).filter((n): n is string => typeof n === 'string')
}

/** The def from a get_aoi result. */
export function aoiDefFrom(data: unknown): LadderAoiDefs[string] | undefined {
  if (!isObj(data) || !Array.isArray(data.parameters)) return undefined
  const params = data.parameters.filter(isObj).map(p => ({
    name: String(p.name),
    data_type: String(p.data_type ?? ''),
    usage: (p.usage === 'Output' || p.usage === 'InOut' ? p.usage : 'Input') as 'Input' | 'Output' | 'InOut',
    required: p.required === true,
    visible: p.visible === true,
    description: typeof p.description === 'string' ? p.description : undefined,
  }))
  return { params }
}

/** The warning line(s) for instructions that are neither built-in nor defined; `names` are the project's AOIs when known. */
export function unknownWarning(unknown: string[], names?: string[]): string {
  if (unknown.length === 0) return ''
  if (!names) {
    return `Unknown instructions (not built-in and not in aoiDefs): ${unknown.join(', ')}. If these are AOIs, pass their definitions in aoiDefs (from get_aoi); otherwise fix the rung.`
  }
  const lower = names.map(n => n.toLowerCase())
  const isAoi = (m: string) => lower.includes(m.toLowerCase())
  const notAoi = unknown.filter(m => !isAoi(m))
  const noDef = unknown.filter(isAoi)
  const lines: string[] = []
  if (notAoi.length > 0) lines.push(`Unknown instructions (not built-in and not an AOI in the project): ${notAoi.join(', ')}. Fix the rung.`)
  if (noDef.length > 0) lines.push(`AOIs without a definition in aoiDefs: ${noDef.join(', ')}. Pass their definitions in aoiDefs (from get_aoi).`)
  return lines.join('\n')
}
