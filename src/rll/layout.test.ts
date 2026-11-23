import { expect, test } from 'claude-code/testing'
import { parseRung, countInstrs } from './parse'
import { measureRung, renderRung, renderRungText } from './layout'
import type { Line } from './layout'

const RUNGS: { text: string; comment?: string }[] = [
  { text: 'NOP();' },
  { text: 'XIC(S:FS)MOVE(startupStep,currentStep)MOVE(startupStep,nextStep);', comment: 'On first scan, initialise the step numbers.' },
  { text: 'XIC(hmiCmdStart)ONS(internalOns.1)[XIO(hmiModeSel) XIO(disableHmiStart) OTL(cmdStart) OTL(autoModeOverride) ,OTU(hmiCmdStart) ];' },
  { text: 'XIO(hmiModeSel)XIO(disableHmiStart)[XIC(complete) ,XIC(paused) ,XIC(aborted) ]OTE(hmiStartVisible);' },
  { text: '[OTE(robotUI.IMSTP) ,OTE(robotUI.SFSPD) ,OTE(robotUI.enable) ];' },
  { text: 'XIC(resetRobotFault)[TON(faultResetTimer,?,?) ,ONS(ons.7) MOVE(0,seq.fault) ,XIC(faultResetTimer.TT) OTE(robotUI.faultReset) ,XIC(faultResetTimer.DN) OTU(resetRobotFault) ];' },
  { text: '[XIC(seq.running) XIO(enableRobotHold) XIO(robotUO.prgRunning) XIC(robotUO.prgPaused) ONS(ons.3) ,XIO(robotUO.prgRunning) XIO(robotUO.prgPaused) ONS(ons.6) XIO(seq.aborted) XIO(seq.aborting) XIO(seq.complete) NE(seq.currentStep,130) OTL(seq.fault.9) ]OTL(seq.cmdAbort);' },
  { text: 'XIC(seq.running)EQ(seq.currentStep,300)XIC(enableRobotHold)XIO(robotUO.prgRunning)XIC(robotUO.prgPaused)ONS(ons.4)OTL(seq.cmdPause);' },
  { text: 'SeqCtrl(seq,mode,disableHmiStart);' },
  { text: 'EQ(seq.currentStep,120)[XIC(robotUO.prgRunning) MOVE(300,seq.nextStep) ,XIO(robotUO.prgRunning) [XIO(robotUO.prgPaused) MOVE(200,seq.nextStep) ,XIC(robotUO.prgPaused) [OTL(robotUI.cstop) ,MOVE(130,seq.nextStep) ] ] ];' },
  { text: 'EQ(seq.currentStep,6000)[[XIC(robotUO.prgRunning) ,XIC(robotUO.prgPaused) ] OTL(robotUI.cstop) ,XIO(robotUO.prgRunning) XIO(robotUO.prgPaused) [OTU(robotUI.cstop) ,MOVE(7000,seq.nextStep) ] ];', comment: 'Pause the robot when the step reaches 6000.' },
  { text: 'XIO(stateUpdated)JMP(updateState);' },
]

const OPERANDS = {
  'seq.currentStep': { desc: 'Active Step Number' },
  'seq.nextStep': { desc: 'Next Step Number' },
  'robotUO.prgRunning': { tag_desc: 'Robot UI (User Input) Signals' },
  'robotUI.cstop': { tag_desc: 'Fanuc Robot UO (User Output) Signals' },
  'seq.running': { desc: 'Steps 0 - 1999' },
}

const WIDTHS = [120, 80]

const BAD = 'EQ(seq.currentStep,5110)BAD_INSTRUCTION(?,?)[ONS(ons.2)OTL(startRobot),XIC(robotUO.prgRunning)MOVE(300,seq.nextStep),TON(robotRestartTimeout,?,?),XIC(robotRestartTimeout.DN)OTL(seq.fault.8)MOVE(3000,seq.nextStep)];'

const SEQCTRL_DEF = {
  params: [
    { name: 'EnableIn', data_type: 'BOOL', usage: 'Input' as const, required: false, visible: false },
    { name: 'EnableOut', data_type: 'BOOL', usage: 'Output' as const, required: false, visible: false },
    { name: 'mode', data_type: 'BOOL', usage: 'Input' as const, required: true, visible: true },
    { name: 'autoModeOverride', data_type: 'BOOL', usage: 'Output' as const, required: false, visible: true },
    { name: 'disableHmiStart', data_type: 'BOOL', usage: 'Input' as const, required: true, visible: true },
    { name: 'faulted', data_type: 'BOOL', usage: 'Output' as const, required: false, visible: true },
    { name: 'running', data_type: 'BOOL', usage: 'Output' as const, required: false, visible: false },
    { name: 'autoStep', data_type: 'BOOL', usage: 'Input' as const, required: false, visible: true },
    { name: 'singleStep', data_type: 'BOOL', usage: 'Input' as const, required: false, visible: true },
    { name: 'currentStep', data_type: 'DINT', usage: 'Output' as const, required: false, visible: true },
    { name: 'nextStep', data_type: 'DINT', usage: 'Input' as const, required: false, visible: true },
  ],
}

const EXTRA: { label: string; input: { number?: number; text: string }; opts: Record<string, unknown> }[] = [
  { label: 'BAD_INSTRUCTION, knownAois given', input: { number: 22, comment: 'Restart the robot program.', text: BAD }, opts: { knownAois: ['SeqCtrl', 'Debounce'] } },
  { label: 'BAD_INSTRUCTION, knownAois absent', input: { number: 22, text: BAD }, opts: {} },
  { label: 'unterminated paren', input: { number: 1, text: 'XIC(startDelay.DN OTE(motor);' }, opts: {} },
  { label: 'stray ]', input: { number: 2, text: 'XIC(a)]OTE(b);' }, opts: {} },
  { label: 'missing ]', input: { number: 3, text: 'XIC(a)[OTE(b),OTE(c);' }, opts: {} },
  { label: 'SeqCtrl with def', input: { number: 4, text: 'SeqCtrl(seq,mode,disableHmiStart);' }, opts: { aoiDefs: { SeqCtrl: SEQCTRL_DEF }, knownAois: ['SeqCtrl'] } },
  { label: 'rung 6 compact', input: { number: 6, text: RUNGS[6]?.text ?? '' }, opts: { density: 'compact', operands: OPERANDS } },
]

function renderAll(): string {
  const out: string[] = []
  for (const w of WIDTHS) {
    out.push(`===== width ${w} =====`)
    RUNGS.forEach((r, i) => {
      out.push(`--- rung ${i} ---`)
      out.push(renderRungText({ number: i, comment: r.comment, text: r.text }, { width: w, operands: OPERANDS }))
    })
  }
  out.push('===== extras (width 120) =====')
  for (const x of EXTRA) {
    out.push(`--- ${x.label} ---`)
    out.push(renderRungText(x.input, { width: 120, ...x.opts }))
  }
  out.push('===== catalog extras (width 120) =====')
  for (const text of ['JSR(Sub,2,a,b,c);', 'FAL(ctl,10,pos,0,dst,src+1);', 'SQO(arr,mask,dst,ctl,8,pos);', 'GSV(Module,Slot2,EntryStatus,stat);', 'XIC(a)OSR(sb,ob);', 'SBR();RET();', 'SBR(p)RET(r);']) {
    out.push(`--- ${text} ---`)
    out.push(renderRungText({ text }, { width: 120 }))
  }
  out.push('===== natural width of rung 6 =====')
  const nat = (density: 'normal' | 'compact') => measureRung({ text: RUNGS[6]?.text ?? '' }, { width: 120, operands: OPERANDS, density })
  out.push(`normal ${nat('normal')}, compact ${nat('compact')}`)
  return out.join('\n')
}

const plain = (l: Line) => l.map(s => s.text).join('')

test('every rung renders within width, between rails, with all instructions', () => {
  for (const w of WIDTHS) {
    RUNGS.forEach((r, i) => {
      const lines = renderRung({ number: i, comment: r.comment, text: r.text }, { width: w, operands: OPERANDS })
      const rungLines = lines.slice(r.comment ? 1 : 0)
      expect(rungLines.length > 0).toBe(true)
      for (const l of lines) {
        expect(plain(l).length <= w).toBe(true)
        expect(plain(l) === plain(l).trimEnd()).toBe(true)
      }
      // every ladder row starts with the gutter then the left rail, ends with the right rail
      for (const l of rungLines) {
        const t = plain(l)
        expect(t.charAt(4)).toBe('│')
        expect(t.endsWith('│')).toBe(true)
      }
      // the number sits on a row of the rung
      expect(rungLines.some(l => plain(l).startsWith(String(i).padStart(4)) && plain(l).charAt(4) === '│')).toBe(true)
      const parsed = parseRung(r.text)
      expect(parsed.ok).toBe(true)
      if (parsed.ok) {
        const n = countInstrs(parsed.rung)
        // each mnemonic appears in the render
        const text = lines.map(plain).join('\n')
        const names = (r.text.match(/[A-Za-z_][A-Za-z0-9_]*\(/g) ?? []).map(s => s.slice(0, -1))
        expect(names.length).toBe(n)
        for (const nm of new Set(names)) {
          if (nm === 'XIC' || nm === 'XIO' || nm === 'OTE' || nm === 'OTL' || nm === 'OTU') continue
          expect(text.includes(nm)).toBe(true)
        }
      }
    })
  }
})

test('outputs land against the right rail', () => {
  const t = renderRungText({ number: 1, text: 'XIC(a)OTE(b);' }, { width: 60 }).split('\n')
  const wire = t[t.length - 1] as string
  expect(wire.endsWith('( )─│')).toBe(true)
  expect(plain([{ text: wire, style: 'plain' }]).length).toBe(60)
})

test('descriptions and block layout', () => {
  const t = renderRungText({ text: 'EQ(seq.currentStep,0)' }, { width: 80, operands: OPERANDS })
  expect(t.includes('Active Step Number')).toBe(true)
  expect(t.includes('┤ Source A seq.currentStep ├')).toBe(true)
  expect(t.includes('Source B               0 │')).toBe(true)
})

test('long rungs wrap with continuation connectors', () => {
  const lines = renderRungText({ number: 7, text: RUNGS[7]?.text ?? '' }, { width: 80, operands: OPERANDS })
  expect(lines.includes('┄')).toBe(true)
  expect(lines.includes('┆')).toBe(true)
})

test('parse failure still draws the rung, red, with error lines', () => {
  const lines = renderRung({ number: 3, comment: 'c', text: 'XIC(a' }, { width: 80 })
  const text = lines.map(plain).join('\n')
  expect(text.includes('┤ ├')).toBe(true)
  expect(text.includes('3 ✗')).toBe(true)
  expect(text.includes('✗ unterminated')).toBe(true)
  expect(lines.some(l => l.some(s => s.style === 'error' && s.text.includes('─')))).toBe(true)
})

test('only an empty tree falls back to raw text', () => {
  const lines = renderRung({ text: '@@' }, { width: 80 })
  expect(lines.some(l => l.some(s => s.style === 'error' && s.text.includes('@@')))).toBe(true)
})

test('empty rung and oversized element do not crash', () => {
  expect(renderRungText({ number: 0, text: '' }, { width: 40 }).includes('│')).toBe(true)
  const t = renderRungText({ text: 'XIC(aVeryLongTagNameThatCannotFitInHere.member.member2.member3)' }, { width: 30 })
  expect(t.length > 0).toBe(true)
})

test('print every render (also written to scratchpad when allowed)', async $ => {
  const all = renderAll()
  console.log(all)
  try {
    await $.fs.write('/tmp/claude-1000/-home-zac-Documents-programming-tools-ladder-viewer-plugin/33b07efc-55c8-4f70-8892-961d75069f25/scratchpad/renders.txt', all)
  } catch (_e) {
    // no fs access: console output only
  }
  expect(all.length > 0).toBe(true)
})

test('unknown instruction is an error only when knownAois is given', () => {
  const known = renderRungText({ number: 22, text: BAD }, { width: 120, knownAois: ['SeqCtrl'] })
  expect(known.includes('22 ✗')).toBe(true)
  expect(known.includes('✗ unknown instruction BAD_INSTRUCTION')).toBe(true)
  expect(known.includes('Unknown')).toBe(true)
  const open = renderRungText({ number: 22, text: BAD }, { width: 120 })
  expect(open.includes('✗')).toBe(false)
  expect(open.includes('Unknown')).toBe(true)
  const lines = renderRung({ number: 22, text: BAD }, { width: 120, knownAois: [] })
  expect(lines.some(l => l.some(s => s.style === 'error' && s.text.includes('┬')))).toBe(true)
})

test('AOI renders its real parameters', () => {
  const t = renderRungText({ text: 'SeqCtrl(seq,mode,disableHmiStart);' }, { width: 120, aoiDefs: { SeqCtrl: SEQCTRL_DEF } })
  for (const n of ['SeqCtrl', 'mode', 'disableHmiStart', 'autoStep', 'singleStep', 'currentStep', 'nextStep', '(autoModeOverride)', '(faulted)']) {
    expect(t.includes(n)).toBe(true)
  }
  expect(t.includes('EnableIn')).toBe(false)
  expect(t.includes('(running)')).toBe(false)
})

test('compact density is narrower', () => {
  const rung = { text: RUNGS[6]?.text ?? '' }
  const n = measureRung(rung, { width: 120, operands: OPERANDS })
  const c = measureRung(rung, { width: 120, operands: OPERANDS, density: 'compact' })
  expect(c < n).toBe(true)
  const t = renderRungText({ text: 'EQ(a,1)TON(t,?,?);' }, { width: 80, density: 'compact' })
  expect(t.includes('SrcA')).toBe(true)
  expect(t.includes('Tmr')).toBe(true)
})

const norm = (s: string, legacy: string, modern: string) => (legacy.length > modern.length ? s.split(legacy).join('#').split(modern).join('#') : s.split(modern).join('#').split(legacy).join('#')).replace(/[ ─]+/g, '')

test('v36 names and legacy names render identically', () => {
  const pairs: [string, string, string][] = [
    ['MOV', 'MOVE', '(a,b)'], ['EQU', 'EQ', '(a,b)'], ['NEQ', 'NE', '(a,b)'], ['LES', 'LT', '(a,b)'],
    ['GRT', 'GT', '(a,b)'], ['LEQ', 'LE', '(a,b)'], ['GEQ', 'GE', '(a,b)'], ['LIM', 'LIMIT', '(1,a,9)'], ['SQR', 'SQRT', '(a,b)'],
  ]
  for (const [legacy, modern, args] of pairs) {
    const a = renderRungText({ text: `${legacy}${args};` }, { width: 100 })
    const b = renderRungText({ text: `${modern}${args};` }, { width: 100 })
    expect(norm(a, legacy, modern)).toBe(norm(b, legacy, modern))
  }
})

test('JSR splits inputs and returns by InputCount', () => {
  const t = renderRungText({ text: 'JSR(Sub,2,a,b,c);' }, { width: 120 })
  expect(t.includes('Routine Name')).toBe(true)
  expect((t.match(/Input Par/g) ?? []).length).toBe(2)
  expect((t.match(/Return Par/g) ?? []).length).toBe(1)
  expect(t.includes('Operand')).toBe(false)
  const bad = renderRungText({ text: 'JSR(Sub,x,a,b);' }, { width: 120 })
  expect((bad.match(/Input Par/g) ?? []).length).toBe(2)
  expect(bad.includes('Return Par')).toBe(false)
  const over = renderRungText({ text: 'JSR(Sub,9,a);' }, { width: 120 })
  expect((over.match(/Input Par/g) ?? []).length).toBe(1)
})

test('SBR and RET are boxes with parameters and tags without', () => {
  expect(renderRungText({ text: 'SBR(p);' }, { width: 100 }).includes('Input Par')).toBe(true)
  expect(renderRungText({ text: 'RET(r);' }, { width: 100 }).includes('Return Par')).toBe(true)
  expect(renderRungText({ text: 'SBR();RET();TND();' }, { width: 100 }).includes('[SBR]')).toBe(true)
  expect(renderRungText({ text: 'RET();' }, { width: 100 }).includes('(RET)')).toBe(true)
  expect(renderRungText({ text: 'TND();' }, { width: 100 }).includes('(TND)')).toBe(true)
})

test('FAL, SQO and OSR draw with their labels and pins', () => {
  const fal = renderRungText({ text: 'FAL(ctl,10,pos,0,dst,src);' }, { width: 120 })
  for (const n of ['Control', 'Length', 'Position', 'Mode', 'Dest', 'Expression', '(EN)', '(DN)', '(ER)']) expect(fal.includes(n)).toBe(true)
  const sqo = renderRungText({ text: 'SQO(arr,mask,dst,ctl,8,pos);' }, { width: 120 })
  for (const n of ['Array', 'Mask', 'Dest', 'Control', 'Position', '(EN)', '(DN)']) expect(sqo.includes(n)).toBe(true)
  const osr = renderRungText({ text: 'OSR(sb,ob);' }, { width: 120 })
  expect(osr.includes('(SB)') && osr.includes('(OB)')).toBe(true)
})

test('compact mode abbreviates the new labels', () => {
  const t = renderRungText({ text: 'SQO(arr,mask,dst,ctl,8,pos);' }, { width: 120, density: 'compact' })
  expect(t.includes('Ctl') && t.includes('Pos')).toBe(true)
})

test('type_desc is the last description fallback', () => {
  const t = renderRungText({ text: 'XIC(a);' }, { width: 80, operands: { a: { type_desc: 'Motor Starter Type' } } })
  expect(t.includes('Motor Starter Type')).toBe(true)
})

test('timer ? Preset/Accum show snapshot values when present', () => {
  const ops = { 'T1.PRE': { value: 5000 }, 'T1.ACC': { value: 0 } }
  const t = renderRungText({ text: 'TON(T1,?,?);' }, { width: 120, operands: ops })
  expect(t.includes('5000') && t.includes('0') && !t.includes('??')).toBe(true)
  const none = renderRungText({ text: 'TON(T1,?,?);' }, { width: 120 })
  expect(none.includes('??')).toBe(true)
})
