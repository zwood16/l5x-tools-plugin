import { expect, test } from 'claude-code/testing'
import { aoiDefFrom, aoiNamesFrom, proposeView, viewFromRoutineLogic } from './model'

test('aoiNamesFrom includes source-protected AOIs', () => {
  const names = aoiNamesFrom({
    aois: [{ name: 'SeqCtrl' }, { name: 'SeqCtrl_Protected', protected: true, revision: '1.0', parameter_count: 3 }],
  })
  expect(names).toEqual(['SeqCtrl', 'SeqCtrl_Protected'])
})

test('aoiDefFrom reads parameters of a protected AOI', () => {
  const def = aoiDefFrom({
    name: 'SeqCtrl_Protected',
    protected: true,
    parameters: [{ name: 'Mode', data_type: 'DINT', usage: 'Input', required: true, visible: true }],
    dependencies: [],
    note: 'source-protected',
  })
  expect(def?.params.length).toBe(1)
  expect(def?.params[0]?.name).toBe('Mode')
})

test('proposeView numbers ST lines as Studio does: start_line is the 0-based L5X number, drawn +1', () => {
  const def = proposeView({ st: 'a;\nb;' })
  expect(def.ok && def.view.kind === 'st' ? def.view.lines.map(l => l.number) : []).toEqual([1, 2])
  const at = proposeView({ st: 'a;\nb;\nc;', start_line: 97 })
  expect(at.ok && at.view.kind === 'st' ? at.view.lines.map(l => l.number) : []).toEqual([98, 99, 100])
  const zero = proposeView({ st: 'a;\nb;', start_line: 0 })
  expect(zero.ok && zero.view.kind === 'st' ? zero.view.lines.map(l => l.number) : []).toEqual([1, 2])
})

test('proposeView rejects a negative or non-integer start_line, and ignores it with rungs', () => {
  for (const bad of [-1, 1.5, '98', null]) {
    const r = proposeView({ st: 'a;', start_line: bad })
    expect(r.ok).toBe(false)
    expect(r.ok ? '' : r.message).toMatch(/start_line/)
  }
  expect(proposeView({ rungs: [{ text: 'XIC(a)OTE(b);' }], start_line: -5 }).ok).toBe(true)
})

test('viewFromRoutineLogic draws ST line numbers +1 (Studio counts from 1) and leaves rung numbers alone', () => {
  const st = viewFromRoutineLogic({ routine: 'R', type: 'ST', total_lines: 60, lines: [{ number: 50, text: 'a;' }, { number: 51, text: 'b;' }] })
  expect(st?.kind === 'st' ? st.lines.map(l => l.number) : []).toEqual([51, 52])
  expect(st?.note).toBe('lines 51–52 of 60')
  const rll = viewFromRoutineLogic({ routine: 'R', rungs: [{ number: 0, text: 'NOP();' }] })
  expect(rll?.kind === 'rll' ? rll.rungs[0]?.number : undefined).toBe(0)
})
