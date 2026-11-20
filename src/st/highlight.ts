// Tokenizer for Logix structured text, for syntax colouring.

export type StKind = 'keyword' | 'operator' | 'comment' | 'string' | 'number' | 'call' | 'plain'
export type StToken = { text: string; kind: StKind }

const KEYWORDS = new Set(
  ('IF THEN ELSIF ELSE END_IF CASE OF END_CASE FOR TO BY DO END_FOR WHILE END_WHILE ' +
    'REPEAT UNTIL END_REPEAT EXIT RETURN').split(' '),
)
const WORD_OPS = new Set(['AND', 'OR', 'XOR', 'NOT', 'MOD'])

type Open = '' | '(*' | '/*'

const NUMBER_RE = /^(?:\d+#[0-9A-Fa-f_]+|\d+(?:\.\d+)?(?:[eE][-+]?\d+)?)/
const IDENT_RE = /^[A-Za-z_][A-Za-z0-9_]*/
const SYM_OP_RE = /^(?::=|<>|<=|>=|\*\*|[+\-*/<>=&])/

function push(out: StToken[], text: string, kind: StKind) {
  if (text === '') return
  const last = out[out.length - 1]
  if (kind === 'comment' && last && last.kind === 'comment') last.text += text
  else out.push({ text, kind })
}

/** Tokenize one line. `open` is the block comment still open from earlier lines. */
export function tokenizeLine(line: string, open: Open = ''): { tokens: StToken[]; open: Open } {
  const out: StToken[] = []
  let i = 0
  let state: Open = open
  while (i < line.length) {
    if (state !== '') {
      const close = state === '(*' ? '*)' : '*/'
      const end = line.indexOf(close, i)
      if (end < 0) {
        push(out, line.slice(i), 'comment')
        i = line.length
      } else {
        push(out, line.slice(i, end + 2), 'comment')
        i = end + 2
        state = ''
      }
      continue
    }
    const rest = line.slice(i)
    if (rest.startsWith('//')) {
      push(out, rest, 'comment')
      break
    }
    if (rest.startsWith('(*') || rest.startsWith('/*')) {
      state = rest.slice(0, 2) as Open
      push(out, rest.slice(0, 2), 'comment')
      i += 2
      continue
    }
    const c = rest[0] as string
    if (c === "'") {
      let j = 1
      while (j < rest.length && rest[j] !== "'") j += rest[j] === '$' ? 2 : 1
      const text = rest.slice(0, Math.min(j + 1, rest.length))
      push(out, text, 'string')
      i += text.length
      continue
    }
    const num = NUMBER_RE.exec(rest)
    if (num) {
      push(out, num[0], 'number')
      i += num[0].length
      continue
    }
    const id = IDENT_RE.exec(rest)
    if (id) {
      const word = id[0]
      const up = word.toUpperCase()
      const after = rest.slice(word.length).trimStart()
      const prev = out[out.length - 1]
      const isMember = prev !== undefined && prev.kind === 'plain' && prev.text.endsWith('.')
      let kind: StKind = 'plain'
      if (!isMember && KEYWORDS.has(up)) kind = 'keyword'
      else if (!isMember && WORD_OPS.has(up)) kind = 'operator'
      else if (after.startsWith('(')) kind = 'call'
      push(out, word, kind)
      i += word.length
      continue
    }
    const op = SYM_OP_RE.exec(rest)
    if (op) {
      push(out, op[0], 'operator')
      i += op[0].length
      continue
    }
    push(out, c, 'plain')
    i += 1
  }
  return { tokens: out, open: state }
}

/** Tokenize many lines, carrying block-comment state across them. */
export function highlightLines(lines: string[]): StToken[][] {
  let open: Open = ''
  return lines.map(l => {
    const r = tokenizeLine(l, open)
    open = r.open
    return r.tokens
  })
}
