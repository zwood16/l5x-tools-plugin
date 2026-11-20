// Tolerant parser for L5X neutral-text ladder rungs. It always returns a
// best-effort tree plus the errors it recovered from; it never throws.

export type Instr = { kind: 'instr'; mnemonic: string; operands: string[] }
export type Branch = { kind: 'branch'; legs: Seq[] }
export type Elem = Instr | Branch
export type Seq = Elem[]
export type ParseResult = { ok: boolean; rung: Seq; errors: string[] }

const isSpace = (c: string | undefined) => c === ' ' || c === '\t' || c === '\n' || c === '\r'
const isIdStart = (c: string | undefined) => c !== undefined && /[A-Za-z_]/.test(c)
const isIdChar = (c: string | undefined) => c !== undefined && /[A-Za-z0-9_]/.test(c)
const IDENT_CALL_RE = /^[A-Za-z_][A-Za-z0-9_]*\s*\(/

export function parseRung(text: string): ParseResult {
  const errors: string[] = []
  let rung: Seq = []
  try {
    rung = parseTop(text, errors)
  } catch (e) {
    errors.push('parse failed: ' + String(e))
  }
  return { ok: errors.length === 0, rung, errors }
}

function parseTop(s: string, errors: string[]): Seq {
  let i = 0
  const skipWs = () => {
    while (i < s.length && isSpace(s[i])) i++
  }

  const parseSeq = (): Seq => {
    const seq: Seq = []
    for (;;) {
      skipWs()
      const c = s[i]
      if (c === undefined || c === ',' || c === ']' || c === ';') return seq
      if (c === '[') {
        const start = i
        i++
        const legs: Seq[] = []
        for (;;) {
          legs.push(parseSeq())
          const d = s[i]
          if (d === ',') {
            i++
            continue
          }
          if (d === ']') {
            i++
          } else {
            errors.push(`missing ']' for the branch opened at position ${start}`)
          }
          break
        }
        seq.push({ kind: 'branch', legs })
      } else if (isIdStart(c)) {
        const start = i
        while (isIdChar(s[i])) i++
        const mnemonic = s.slice(start, i)
        skipWs()
        if (s[i] !== '(') {
          errors.push(`expected '(' after ${mnemonic} at position ${i}`)
          seq.push({ kind: 'instr', mnemonic, operands: [] })
        } else {
          seq.push({ kind: 'instr', mnemonic, operands: parseArgs(mnemonic) })
        }
      } else {
        errors.push(`unexpected '${c}' at position ${i} (skipped)`)
        i++
      }
    }
  }

  // Strict scan from the '(' at s[from]: returns the operands and the index
  // past the matching ')', or null when it never closes.
  const strictArgs = (from: number): { args: string[]; end: number } | null => {
    const stack: string[] = []
    const args: string[] = []
    let cur = ''
    let inStr = false
    for (let k = from + 1; k < s.length; k++) {
      const c = s[k] as string
      if (inStr) {
        cur += c
        if (c === '$' && k + 1 < s.length) {
          k++
          cur += s[k]
        } else if (c === "'") inStr = false
        continue
      }
      if (c === "'") {
        inStr = true
        cur += c
      } else if (c === '(' || c === '[') {
        stack.push(c === '(' ? ')' : ']')
        cur += c
      } else if (c === ')' || c === ']') {
        if (stack.length === 0) {
          if (c === ')') {
            args.push(cur.trim())
            return { args: args.length === 1 && args[0] === '' ? [] : args, end: k + 1 }
          }
          return null
        }
        if (stack.pop() !== c) return null
        cur += c
      } else if (c === ',' && stack.length === 0) {
        args.push(cur.trim())
        cur = ''
      } else cur += c
    }
    return null
  }

  // Recovery for an unterminated '(' at s[from]: close before the next thing
  // that looks like an instruction start, a branch bracket, ';' or the end.
  const recoverArgs = (from: number): { args: string[]; end: number } => {
    const stack: string[] = []
    const args: string[] = []
    let cur = ''
    let k = from + 1
    for (; k < s.length; k++) {
      const c = s[k] as string
      if (c === ';') break
      const atTop = stack.length === 0
      if (atTop) {
        if (c === '[' && cur.trim() !== '' && isSpace(s[k - 1])) break
        if (c === ']') break
        const before = cur.trimEnd()
        const afterSpace = isSpace(s[k - 1]) && /[A-Za-z0-9_.\])]$/.test(before)
        const afterComma = s[k - 1] === ',' || (isSpace(s[k - 1]) && before.endsWith(','))
        if ((afterSpace || afterComma) && isIdStart(c) && IDENT_CALL_RE.test(s.slice(k)) && !isIdChar(s[k - 1])) break
      }
      if (c === '(' || c === '[') {
        stack.push(c === '(' ? ')' : ']')
        cur += c
      } else if (c === ')' || c === ']') {
        if (stack.length > 0) stack.pop()
        cur += c
      } else if (c === ',' && atTop) {
        args.push(cur.trim())
        cur = ''
      } else cur += c
    }
    args.push(cur.trim())
    return { args: args.length === 1 && args[0] === '' ? [] : args, end: k }
  }

  const parseArgs = (name: string): string[] => {
    const open = i
    const strict = strictArgs(open)
    if (strict) {
      i = strict.end
      return strict.args
    }
    const rec = recoverArgs(open)
    errors.push(`unterminated '(' of ${name} at position ${open} (closed at position ${rec.end})`)
    i = rec.end
    return rec.args
  }

  const top: Seq = []
  for (;;) {
    top.push(...parseSeq())
    const c = s[i]
    if (c === undefined) break
    if (c === ';') {
      i++
      continue
    }
    errors.push(`unexpected '${c}' at position ${i} (skipped)`)
    i++
  }
  return top
}

/** Count instructions anywhere in a Seq (including inside branches). */
export function countInstrs(seq: Seq): number {
  let n = 0
  for (const e of seq) n += e.kind === 'instr' ? 1 : e.legs.reduce((a, l) => a + countInstrs(l), 0)
  return n
}
