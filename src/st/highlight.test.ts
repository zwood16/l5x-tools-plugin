import { expect, test } from 'claude-code/testing'
import { highlightLines, tokenizeLine } from './highlight'

const kinds = (line: string) => tokenizeLine(line).tokens.filter(t => t.text.trim() !== '').map(t => `${t.kind}:${t.text}`)

test('keywords are case-insensitive, operators distinct', () => {
  expect(kinds('if a and not b then')).toEqual([
    'keyword:if', 'plain:a', 'operator:and', 'operator:not', 'plain:b', 'keyword:then',
  ])
  expect(kinds('END_IF;')).toEqual(['keyword:END_IF', 'plain:;'])
  expect(kinds('x MOD 2')).toEqual(['plain:x', 'operator:MOD', 'number:2'])
})

test('assignment, numbers and strings', () => {
  expect(kinds("x := 16#FF + 2#1010 * 1.5e3;")).toEqual([
    'plain:x', 'operator::=', 'number:16#FF', 'operator:+', 'number:2#1010', 'operator:*', 'number:1.5e3', 'plain:;',
  ])
  expect(kinds("msg := 'it$'s ok';")).toEqual(['plain:msg', "operator::=", "string:'it$'s ok'", 'plain:;'])
})

test('calls get their own kind, keywords before parens do not', () => {
  expect(kinds('CPT(a, b);')[0]).toBe('call:CPT')
  expect(kinds('IF (a) THEN')[0]).toBe('keyword:IF')
  expect(kinds('tag.IF')[2]).toBe('plain:IF')
})

test('line comments', () => {
  const t = tokenizeLine('a := 1; // note and (* not nested')
  expect(t.open).toBe('')
  expect(t.tokens[t.tokens.length - 1]).toEqual({ kind: 'comment', text: '// note and (* not nested' })
})

test('block comments span lines and carry state', () => {
  const lines = highlightLines(['a := 1; (* start', 'still IF comment', 'end *) b := 2; /* x */ c;', 'IF d THEN'])
  expect(lines[0]?.[lines[0].length - 1]).toEqual({ kind: 'comment', text: '(* start' })
  expect(lines[1]).toEqual([{ kind: 'comment', text: 'still IF comment' }])
  expect(lines[2]?.[0]).toEqual({ kind: 'comment', text: 'end *)' })
  expect(lines[2]?.some(t => t.kind === 'comment' && t.text === '/* x */')).toBe(true)
  expect(lines[3]?.[0]).toEqual({ kind: 'keyword', text: 'IF' })
  const c = highlightLines(['/* a', 'b */ x'])
  expect(c[1]?.[0]?.kind).toBe('comment')
})

test('text is preserved exactly', () => {
  const src = "IF a[1].b >= 2 THEN  x := y; // c"
  expect(tokenizeLine(src).tokens.map(t => t.text).join('')).toBe(src)
})
