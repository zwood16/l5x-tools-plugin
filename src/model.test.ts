import { expect, test } from 'claude-code/testing'
import { aoiDefFrom, aoiNamesFrom } from './model'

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
