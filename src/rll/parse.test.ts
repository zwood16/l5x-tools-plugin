import { expect, test } from 'claude-code/testing'
import { parseRung, countInstrs } from './parse'

const ok = (t: string) => {
  const r = parseRung(t)
  if (!r.ok) throw new Error('expected ok: ' + r.errors.join('; '))
  return r.rung
}

test('simple series with and without semicolon', () => {
  expect(ok('XIC(a)OTE(b);')).toEqual(ok('XIC(a) OTE(b)'))
  expect(ok('XIC(a)OTE(b);')).toEqual([
    { kind: 'instr', mnemonic: 'XIC', operands: ['a'] },
    { kind: 'instr', mnemonic: 'OTE', operands: ['b'] },
  ])
})

test('empty rung and NOP', () => {
  expect(ok('')).toEqual([])
  expect(ok(';')).toEqual([])
  expect(ok('NOP();')).toEqual([{ kind: 'instr', mnemonic: 'NOP', operands: [] }])
})

test('branches, empty legs, nesting', () => {
  const r = ok('[,XIC(a)]')
  expect(r).toEqual([{ kind: 'branch', legs: [[], [{ kind: 'instr', mnemonic: 'XIC', operands: ['a'] }]] }])
  const n = ok('[[XIC(a) ,XIC(b) ] OTL(c) ,XIO(d) ];')
  expect(countInstrs(n)).toBe(4)
  const b = n[0]
  expect(b?.kind).toBe('branch')
  if (b?.kind === 'branch') {
    expect(b.legs.length).toBe(2)
    expect(b.legs[0]?.[0]?.kind).toBe('branch')
  }
})

test('operands with commas inside parens and brackets', () => {
  const r = ok('CPT(x,(a+b)*2)XIC(a[1].b)MOV(arr[i,j],c)')
  expect(r[0]).toEqual({ kind: 'instr', mnemonic: 'CPT', operands: ['x', '(a+b)*2'] })
  expect(r[1]).toEqual({ kind: 'instr', mnemonic: 'XIC', operands: ['a[1].b'] })
  expect(r[2]).toEqual({ kind: 'instr', mnemonic: 'MOV', operands: ['arr[i,j]', 'c'] })
})

test('AOI names and ? operands', () => {
  const r = ok('SeqCtrl(seq,mode,disableHmiStart)TON(t,?,?)')
  expect(r[0]).toEqual({ kind: 'instr', mnemonic: 'SeqCtrl', operands: ['seq', 'mode', 'disableHmiStart'] })
  expect(r[1]).toEqual({ kind: 'instr', mnemonic: 'TON', operands: ['t', '?', '?'] })
})

test('malformed input recovers with errors and never throws', () => {
  for (const bad of ['XIC(a', '[XIC(a)', 'XIC(a)]', 'XIC a', '123', 'XIC(a),', 'XIC(a];', 'XIC(a)) ;', 'OTE(a);XIC(b)x', '@#$']) {
    const r = parseRung(bad)
    expect(r.ok).toBe(false)
    expect(r.errors.length > 0).toBe(true)
    expect(Array.isArray(r.rung)).toBe(true)
  }
})

test('unterminated paren closes at the next instruction start', () => {
  const r = parseRung('XIC(startDelay.DN OTE(motor);')
  expect(r.ok).toBe(false)
  expect(r.errors.length).toBe(1)
  expect(r.rung).toEqual([
    { kind: 'instr', mnemonic: 'XIC', operands: ['startDelay.DN'] },
    { kind: 'instr', mnemonic: 'OTE', operands: ['motor'] },
  ])
})

test('stray closing bracket is skipped', () => {
  const r = parseRung('XIC(a)]OTE(b);')
  expect(r.ok).toBe(false)
  expect(countInstrs(r.rung)).toBe(2)
})

test('missing closing bracket closes at the end', () => {
  const r = parseRung('XIC(a)[OTE(b),OTE(c);')
  expect(r.ok).toBe(false)
  expect(r.rung.length).toBe(2)
  const b = r.rung[1]
  expect(b?.kind === 'branch' && b.legs.length).toBe(2)
})

test('expression operands survive strict parsing', () => {
  expect(parseRung('CPT(x,ABS(a)+b)').ok).toBe(true)
})
