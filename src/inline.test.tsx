import { expect, mock, test } from 'claude-code/testing'

const RUNGS = [
  { number: 0, comment: 'First rung', text: 'XIC(a)[XIO(b) ,XIC(c) ]OTE(d);' },
  { number: 1, text: 'XIC(x)MOVE(1,y);' },
  { number: 2, text: 'XIC(' },
]

const SHOW = 'mcp__l5x-tools__show_ladder'

function engine(on: any) {
  on('tool.register', () => ({ value: {} }))
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
}

// Call show_ladder with a known tool_use_id and mount its inline ToolResult.
async function drawShow($: any, input: Record<string, unknown>, surface: 'terminal' | 'desktop' | 'vscode', id = 'toolu_show') {
  await $.tool.call({ tool: SHOW, tool_use_id: id, ...input } as any)
  return $.ui.mount({ ...RESULT(id, SHOW), surface })
}

test('show_ladder reports parse errors and draws the rungs as Text (terminal, and desktop in text mode)', { options: { ladder_render_desktop: 'text' } }, async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const r = await $.tool.call({ tool: SHOW, tool_use_id: 'toolu_show', title: 'Prog / Main', rungs: RUNGS } as any)
  console.log('show_ladder result:', JSON.stringify(r))
  const text = JSON.stringify(r)
  expect(text.includes('3 rungs')).toBe(true)
  expect(text.includes('rung 2')).toBe(true)
  expect(text.includes('/ladder')).toBe(false)

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...RESULT('toolu_show', SHOW), surface })
    expect(await ui.find({ type: 'Text', text: /Prog \/ Main/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /MOVE/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /unterminated/ })).toBeDefined()
    expect(await ui.find({ key: 'copy-all-toolu_show' })).toBeDefined()
    expect(await ui.find({ key: 'copy-toolu_show-1' })).toBeDefined()
    await ui.unmount()
  }
})

test('copy buttons call ui.copy with the rung text', async ($, on) => {
  engine(on)
  const copied: string[] = []
  on('ui.copy', (_: unknown, e: { text: string }) => {
    copied.push(e.text)
    return { value: { isCopied: true } }
  })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await drawShow($, { rungs: RUNGS }, 'desktop')
  await ui.press({ key: 'copy-toolu_show-1' })
  expect(copied[0]).toBe('XIC(x)MOVE(1,y);')
  await ui.press({ key: 'copy-all-toolu_show' })
  expect(copied[1]).toBe(RUNGS.map(r => r.text).join('\n'))
  await ui.unmount()
})

test('show_ladder with structured text draws highlighted lines', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: SHOW, tool_use_id: 'toolu_show', st: "IF a THEN\n  b := 1; // c\nEND_IF;" } as any)
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...RESULT('toolu_show', SHOW), surface })
    expect(await ui.find({ type: 'Text', text: /END_IF/ })).toBeDefined()
    await ui.unmount()
  }
})

test('show_ladder needs exactly one of rungs or st', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const r = await $.tool.call({ tool: 'mcp__l5x-tools__show_ladder' } as any)
  console.log('no-input result:', JSON.stringify(r))
  expect(JSON.stringify(r).includes('exactly one')).toBe(true)
})

test('get_routine_logic result is left untouched and drawn inline when enabled', { options: { inline_routine_reads: true } }, async ($, on) => {
  engine(on)
  const payload = JSON.stringify({
    file: 'p.L5X', container: { kind: 'program', name: 'FanucRobot' }, routine: 'Logic', type: 'RLL', detail: 'logic',
    total_rungs: 25, rungs: [{ number: 2, text: 'XIC(a)OTE(b);' }, { number: 3, comment: 'c', text: 'NOP();' }],
    operands: { a: { desc: 'Start' } },
  })
  let id = ''
  on('tool.call', (_: unknown, e: { tool_use_id: string }) => {
    id = e.tool_use_id
    return { result: payload }
  })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const r = await $.tool.call({ tool: 'mcp__l5x__get_routine_logic' } as any)
  console.log('get_routine_logic result:', JSON.stringify(r).slice(0, 200))
  expect(JSON.stringify(r).includes('FanucRobot')).toBe(true)
  const ui = await $.ui.mount({ ...RESULT(id, 'mcp__l5x__get_routine_logic'), surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /FanucRobot \/ Logic/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /rungs 2–3 of 25/ })).toBeDefined()
  await ui.unmount()
})

test('a very long call stops at the size budget and says so', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const rungs = Array.from({ length: 1000 }, (_, i) => ({ number: i, text: 'XIC(a)OTE(b);' }))
  const ui = await drawShow($, { rungs }, 'terminal')
  expect(await ui.find({ key: 'copy-toolu_show-0' })).toBeDefined()
  expect(await ui.find({ key: 'copy-toolu_show-999' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /more rungs not drawn/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /\/ladder/ })).toBeUndefined()
  await ui.unmount()
})

test('AOI definitions are fetched after the routine result and drawn', { options: { inline_routine_reads: true } }, async ($, on) => {
  engine(on)
  const clock = mock.clock(on)
  mock.store(on)
  const routine = JSON.stringify({
    file: 'p.L5X', container: { kind: 'program', name: 'Main' }, routine: 'Logic', type: 'RLL', detail: 'logic',
    total_rungs: 1, rungs: [{ number: 0, text: 'SeqCtrl(seq,mode);' }],
  })
  const aoi = JSON.stringify({ name: 'SeqCtrl', parameters: [
    { name: 'mode', data_type: 'BOOL', usage: 'Input', required: true, visible: true },
    { name: 'faulted', data_type: 'BOOL', usage: 'Output', required: false, visible: true },
    { name: 'autoStep', data_type: 'BOOL', usage: 'Input', required: false, visible: true },
  ] })
  const calls: string[] = []
  let id = ''
  on('tool.call', (_: unknown, e: { tool: string; tool_use_id: string }) => {
    calls.push(e.tool)
    if (e.tool === 'mcp__l5x__get_routine_logic') id = e.tool_use_id
    if (e.tool === 'mcp__l5x__list_aois') return { result: JSON.stringify({ aois: [{ name: 'SeqCtrl' }] }) }
    if (e.tool === 'mcp__l5x__get_aoi') return { result: aoi }
    return { result: routine }
  })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'mcp__l5x__get_routine_logic' } as any)
  await clock.advance(50)
  console.log('aoi calls:', JSON.stringify(calls))
  const ui = await $.ui.mount({ ...RESULT(id, 'mcp__l5x__get_routine_logic'), surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /\(faulted\)/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /autoStep/ })).toBeDefined()
  await ui.unmount()
})

const TON_RUNG = [{ number: 0, text: 'XIC(go)TON(t,?,?);' }]

test('rungs draw at normal density by default', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await drawShow($, { rungs: TON_RUNG }, 'terminal')
  expect(await ui.find({ type: 'Text', text: /Preset/ })).toBeDefined()
  await ui.unmount()
})

test('ladder_density=compact draws rungs with short operand labels', { options: { ladder_density: 'compact' } }, async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await drawShow($, { rungs: TON_RUNG }, 'terminal')
  expect(await ui.find({ type: 'Text', text: /Preset/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /Pre\b/ })).toBeDefined()
  await ui.unmount()
})

test('an unknown ladder_density falls back to normal', { options: { ladder_density: 'huge' } }, async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await drawShow($, { rungs: TON_RUNG }, 'terminal')
  expect(await ui.find({ type: 'Text', text: /Preset/ })).toBeDefined()
  await ui.unmount()
})

const RESULT = (id: string, tool: string) =>
  ({
    plugin: 'l5x-tools',
    component: 'ToolResult',
    requestId: id,
    props: { tool_use_id: id, tool, output: 'raw json', isErrored: false },
    viewport: { columns: 120, rows: 40 },
  }) as const

test('a stored call draws inline in the transcript, with copy buttons, on terminal and desktop', { options: { inline_routine_reads: true, ladder_render_desktop: 'text' } }, async ($, on) => {
  engine(on)
  const copied: string[] = []
  on('ui.copy', (_: unknown, e: { text: string }) => {
    copied.push(e.text)
    return { value: { isCopied: true } }
  })
  let id = ''
  const payload = JSON.stringify({
    file: 'p.L5X', container: { kind: 'program', name: 'Main' }, routine: 'Logic', type: 'RLL', detail: 'logic',
    total_rungs: 2, rungs: [{ number: 7, text: 'XIC(startBtn)OTE(motorRun);' }, { number: 8, text: 'XIO(a)OTL(b);' }],
  })
  on('tool.call', (_: unknown, e: { tool_use_id: string }) => {
    id = e.tool_use_id
    return { result: payload }
  })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'mcp__l5x__get_routine_logic' } as any)
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...RESULT(id, 'mcp__l5x__get_routine_logic'), surface })
    expect(await ui.find({ type: 'Text', text: /startBtn/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /Main \/ Logic/ })).toBeDefined()
    expect(await ui.find({ key: `copy-all-${id}` })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /raw json/ })).toBeUndefined()
    if (surface === 'desktop') {
      await ui.press({ key: `copy-${id}-1` })
      expect(copied[0]).toBe('XIO(a)OTL(b);')
    }
    await ui.unmount()
  }
})

test('an unknown tool_use_id and an expanded view fall through to the engine', async ($, on) => {
  engine(on)
  on('ui.render', ($: any, e: any) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine drew it</Text>
  })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'mcp__l5x-tools__show_ladder', rungs: RUNGS.slice(0, 1) } as any)
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...RESULT('nope', 'mcp__l5x-tools__show_ladder'), surface })
    expect(await ui.find({ type: 'Text', text: /engine drew it/ })).toBeDefined()
    await ui.unmount()
  }
})

const GROUP = (id: string, isExpanded: boolean) =>
  ({
    plugin: 'l5x-tools',
    component: 'ToolGroup',
    requestId: `group-${id}`,
    props: {
      calls: [{ tool_use_id: id, tool: 'mcp__l5x__get_routine_logic', input: {}, isRunning: false, isErrored: false, isInterrupted: false }],
      isActive: false,
      isExpanded,
    },
    viewport: { columns: 120, rows: 40 },
  }) as const

test('a collapsed ToolGroup keeps the engine line and draws our ladder after it', { options: { inline_routine_reads: true, ladder_render_desktop: 'text' } }, async ($, on) => {
  engine(on)
  on('ui.render', ($: any, e: any) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine group line</Text>
  })
  let id = ''
  const payload = JSON.stringify({
    file: 'p.L5X', container: { kind: 'program', name: 'Main' }, routine: 'Logic', type: 'RLL', detail: 'logic',
    total_rungs: 1, rungs: [{ number: 7, text: 'XIC(startBtn)OTE(motorRun);' }],
  })
  on('tool.call', (_: unknown, e: { tool_use_id: string }) => {
    id = e.tool_use_id
    return { result: payload }
  })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'mcp__l5x__get_routine_logic' } as any)
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...GROUP(id, false), surface })
    expect(await ui.find({ type: 'Text', text: /engine group line/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /startBtn/ })).toBeDefined()
    expect(await ui.find({ key: `copy-${id}-0` })).toBeDefined()
    await ui.unmount()
    // expanded: the engine's node alone
    const open = await $.ui.mount({ ...GROUP(id, true), surface })
    expect(await open.find({ type: 'Text', text: /engine group line/ })).toBeDefined()
    expect(await open.find({ type: 'Text', text: /startBtn/ })).toBeUndefined()
    await open.unmount()
    // no stored entry: falls through
    const none = await $.ui.mount({ ...GROUP('missing', false), surface })
    expect(await none.find({ type: 'Text', text: /engine group line/ })).toBeDefined()
    expect(await none.find({ type: 'Text', text: /startBtn/ })).toBeUndefined()
    await none.unmount()
  }
})

test('show_ladder warns about unknown instructions, and uses path to tell AOIs apart', async ($, on) => {
  engine(on)
  on('tool.call', (_: unknown, e: { tool: string }) =>
    e.tool === 'mcp__l5x__list_aois' ? { result: JSON.stringify({ aois: [{ name: 'SeqCtrl' }] }) } : { result: '{}' },
  )
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const rungs = [{ number: 0, text: 'BAD_INSTRUCTION(?,?)SeqCtrl(a,b);' }]
  const plain = await $.tool.call({ tool: 'mcp__l5x-tools__show_ladder', rungs } as any)
  const t1 = JSON.stringify(plain)
  expect(t1.includes('Drew 1 rung inline in the transcript')).toBe(true)
  expect(t1.includes('Unknown instructions (not built-in and not in aoiDefs): BAD_INSTRUCTION, SeqCtrl.')).toBe(true)
  const withPath = await $.tool.call({ tool: 'mcp__l5x-tools__show_ladder', rungs, path: '/p.L5X' } as any)
  const t2 = JSON.stringify(withPath)
  expect(t2.includes('not an AOI in the project): BAD_INSTRUCTION')).toBe(true)
  expect(t2.includes('AOIs without a definition in aoiDefs: SeqCtrl')).toBe(true)
  const defd = await $.tool.call({ tool: 'mcp__l5x-tools__show_ladder', rungs, aoiDefs: { SeqCtrl: { params: [] } } } as any)
  expect(JSON.stringify(defd).includes('(not built-in and not in aoiDefs): BAD_INSTRUCTION.')).toBe(true)
})

test('show_ladder tool row is one compact line, expanded falls through', async ($, on) => {
  engine(on)
  on('ui.render', ($: any, e: any) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine tool row</Text>
  })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const row = (isExpanded: boolean, tool = 'mcp__l5x-tools__show_ladder') =>
    ({
      plugin: 'l5x-tools',
      component: 'ToolUse',
      requestId: 'toolu_x',
      props: {
        tool_use_id: 'toolu_x', tool, isRunning: false, isErrored: false, isInterrupted: false, isExpanded,
        input: { title: 'Prog / Main', path: '/x/y/proj.L5X', rungs: [{ number: 0, text: 'XIC(veryLongSecretTag)OTE(o);' }, { text: 'NOP();' }] },
      },
      viewport: { columns: 120, rows: 40 },
    }) as const
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...row(false), surface })
    expect(await ui.find({ type: 'Text', text: /show_ladder/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /Prog \/ Main · 2 rungs · checked against proj\.L5X/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /veryLongSecretTag/ })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /engine tool row/ })).toBeUndefined()
    await ui.unmount()
    const open = await $.ui.mount({ ...row(true), surface })
    expect(await open.find({ type: 'Text', text: /engine tool row/ })).toBeDefined()
    await open.unmount()
    const other = await $.ui.mount({ ...row(false, 'Bash'), surface })
    expect(await other.find({ type: 'Text', text: /engine tool row/ })).toBeDefined()
    await other.unmount()
  }
})

const L5X_PAYLOAD = JSON.stringify({
  file: 'p.L5X', container: { kind: 'program', name: 'Main' }, routine: 'Logic', type: 'RLL', detail: 'logic',
  total_rungs: 1, rungs: [{ number: 7, text: 'XIC(startBtn)OTE(motorRun);' }],
})

async function drawsFor($: any, on: any, tool: string): Promise<boolean> {
  engine(on)
  let id = ''
  on('tool.call', (_: unknown, e: { tool_use_id: string }) => {
    id = e.tool_use_id
    return { result: L5X_PAYLOAD }
  })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool } as any)
  const ui = await $.ui.mount({ ...RESULT(id, tool), surface: 'terminal' })
  const found = (await ui.find({ type: 'Text', text: /startBtn/ })) !== undefined
  await ui.unmount()
  return found
}

test('the l5xServer option renames the tools the mod watches', { options: { l5xServer: 'l5x-mcp', inline_routine_reads: true } }, async ($, on) => {
  expect(await drawsFor($, on, 'mcp__l5x-mcp__get_routine_logic')).toBe(true)
})

test('with a custom l5xServer the default name is ignored', { options: { l5xServer: 'l5x-mcp', inline_routine_reads: true } }, async ($, on) => {
  expect(await drawsFor($, on, 'mcp__l5x__get_routine_logic')).toBe(false)
})

test('the default server name still works', { options: { inline_routine_reads: true } }, async ($, on) => {
  expect(await drawsFor($, on, 'mcp__l5x__get_routine_logic')).toBe(true)
})

const BUNDLED = 'mcp__plugin_l5x-tools_l5x'

test('the bundled server family is recognised, whatever l5xServer says', { options: { l5xServer: 'l5x-mcp', inline_routine_reads: true } }, async ($, on) => {
  expect(await drawsFor($, on, `${BUNDLED}__get_routine_logic`)).toBe(true)
})

test('AOI lookups use the same family as the routine call', { options: { inline_routine_reads: true } }, async ($, on) => {
  engine(on)
  const clock = mock.clock(on)
  mock.store(on)
  const routine = JSON.stringify({
    file: 'p.L5X', container: { kind: 'program', name: 'Main' }, routine: 'Logic', type: 'RLL', detail: 'logic',
    total_rungs: 1, rungs: [{ number: 0, text: 'SeqCtrl(seq,mode);' }],
  })
  const calls: string[] = []
  on('tool.call', (_: unknown, e: { tool: string }) => {
    calls.push(e.tool)
    if (e.tool.endsWith('__list_aois')) return { result: JSON.stringify({ aois: [{ name: 'SeqCtrl' }] }) }
    if (e.tool.endsWith('__get_aoi')) return { result: JSON.stringify({ parameters: [{ name: 'mode', data_type: 'BOOL', usage: 'Input', required: true, visible: true }] }) }
    return { result: routine }
  })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: `${BUNDLED}__get_routine_logic` } as any)
  await clock.advance(50)
  expect(calls.includes(`${BUNDLED}__list_aois`)).toBe(true)
  expect(calls.includes('mcp__l5x__list_aois')).toBe(false)
})

test('a user-named server family still gets its own lookups', { options: { inline_routine_reads: true } }, async ($, on) => {
  engine(on)
  const clock = mock.clock(on)
  mock.store(on)
  const routine = JSON.stringify({
    file: 'q.L5X', container: { kind: 'program', name: 'Main' }, routine: 'Logic', type: 'RLL', detail: 'logic',
    total_rungs: 1, rungs: [{ number: 0, text: 'SeqCtrl(seq,mode);' }],
  })
  const calls: string[] = []
  on('tool.call', (_: unknown, e: { tool: string }) => {
    calls.push(e.tool)
    if (e.tool.endsWith('__list_aois')) return { result: JSON.stringify({ aois: [{ name: 'SeqCtrl' }] }) }
    if (e.tool.endsWith('__get_aoi')) return { result: JSON.stringify({ parameters: [] }) }
    return { result: routine }
  })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'mcp__l5x__get_routine_logic' } as any)
  await clock.advance(50)
  expect(calls.includes('mcp__l5x__list_aois')).toBe(true)
  expect(calls.some(c => c.startsWith(BUNDLED))).toBe(false)
})

test('vscode draws a rung as Code between its comment and error Text', { options: { ladder_render_vscode: 'code' } }, async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await drawShow($, { rungs: RUNGS }, 'vscode')
  expect(await ui.find({ type: 'Code', source: /│/ })).toBeDefined()
  expect(await ui.find({ type: 'Code', source: /startBtn|XIC|\ba\b/ })).toBeDefined()
  expect(await ui.find({ type: 'Svg' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /First rung/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /unterminated/ })).toBeDefined()
  expect(await ui.find({ key: 'copy-all-toolu_show' })).toBeDefined()
  expect(await ui.find({ key: 'copy-toolu_show-1' })).toBeDefined()
  await ui.unmount()
  const term = await $.ui.mount({ ...RESULT('toolu_show', SHOW), surface: 'terminal' })
  expect(await term.find({ type: 'Code' })).toBeUndefined()
  await term.unmount()
})

test('vscode draws a rung as Svg by default, between its comment and error Text, with no Code', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await drawShow($, { rungs: RUNGS }, 'vscode')
  expect(await ui.find({ type: 'Svg', alt: /Rung 0: XIC\(a\)/ })).toBeDefined()
  expect(await ui.find({ type: 'Code' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /First rung/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /unterminated/ })).toBeDefined()
  await ui.unmount()
})

test('ladder_render_vscode=text draws vscode rungs as Text, with no Code or Svg', { options: { ladder_render_vscode: 'text' } }, async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await drawShow($, { rungs: RUNGS }, 'vscode')
  expect(await ui.find({ type: 'Code' })).toBeUndefined()
  expect(await ui.find({ type: 'Svg' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /First rung/ })).toBeDefined()
  await ui.unmount()
})

test('vscode: an unparseable rung has no Code or Svg, only the error text', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await drawShow($, { rungs: [{ number: 0, text: '@@' }] }, 'vscode')
  expect(await ui.find({ type: 'Code' })).toBeUndefined()
  expect(await ui.find({ type: 'Svg' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /@@/ })).toBeDefined()
  await ui.unmount()
})

test('vscode draws structured text as one Code, in svg and code modes', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await drawShow($, { st: 'IF a THEN\n  b := 1;\nEND_IF;' }, 'vscode')
  expect(await ui.find({ type: 'Code', source: /END_IF/ })).toBeDefined()
  expect(await ui.find({ type: 'Svg' })).toBeUndefined()
  await ui.unmount()
  const term = await $.ui.mount({ ...RESULT('toolu_show', SHOW), surface: 'terminal' })
  expect(await term.find({ type: 'Code' })).toBeUndefined()
  await term.unmount()
})

test('desktop draws a rung as Svg by default, with comment and error Text but no rung lines', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await drawShow($, { rungs: RUNGS }, 'desktop')
  expect(await ui.find({ type: 'Svg', alt: /Rung 0: XIC\(a\)/ })).toBeDefined()
  expect(await ui.find({ type: 'Code' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /MOVE/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /First rung/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /unterminated/ })).toBeDefined()
  expect(await ui.find({ key: 'copy-toolu_show-1' })).toBeDefined()
  await ui.unmount()
})

test('desktop ladder_render_desktop=code draws rungs as Code', { options: { ladder_render_desktop: 'code' } }, async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await drawShow($, { rungs: RUNGS }, 'desktop')
  expect(await ui.find({ type: 'Code', source: /│/ })).toBeDefined()
  expect(await ui.find({ type: 'Svg' })).toBeUndefined()
  await ui.unmount()
})

test('desktop draws ST as styled Text, not Code or Svg, in every mode', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await drawShow($, { st: 'IF a THEN\n  b := 1;\nEND_IF;' }, 'desktop')
  expect(await ui.find({ type: 'Text', text: /END_IF/ })).toBeDefined()
  expect(await ui.find({ type: 'Code' })).toBeUndefined()
  expect(await ui.find({ type: 'Svg' })).toBeUndefined()
  await ui.unmount()
})

test('the two surfaces choose independently: vscode svg + desktop text', { options: { ladder_render_vscode: 'svg', ladder_render_desktop: 'text' } }, async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const vs = await drawShow($, { rungs: RUNGS }, 'vscode')
  expect(await vs.find({ type: 'Svg' })).toBeDefined()
  expect(await vs.find({ type: 'Text', text: /MOVE/ })).toBeUndefined()
  await vs.unmount()
  const ds = await $.ui.mount({ ...RESULT('toolu_show', SHOW), surface: 'desktop' })
  expect(await ds.find({ type: 'Text', text: /MOVE/ })).toBeDefined()
  expect(await ds.find({ type: 'Svg' })).toBeUndefined()
  await ds.unmount()
})

test('an invalid render value falls back to svg on both surfaces', { options: { ladder_render_vscode: 'bogus', ladder_render_desktop: 'huge' } }, async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const vs = await drawShow($, { rungs: RUNGS }, 'vscode')
  expect(await vs.find({ type: 'Svg' })).toBeDefined()
  await vs.unmount()
  const ds = await $.ui.mount({ ...RESULT('toolu_show', SHOW), surface: 'desktop' })
  expect(await ds.find({ type: 'Svg' })).toBeDefined()
  await ds.unmount()
})

test('the terminal always draws rungs as Text, whatever the render options say', { options: { ladder_render_vscode: 'svg', ladder_render_desktop: 'svg' } }, async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await drawShow($, { rungs: RUNGS }, 'terminal')
  expect(await ui.find({ type: 'Text', text: /MOVE/ })).toBeDefined()
  expect(await ui.find({ type: 'Svg' })).toBeUndefined()
  expect(await ui.find({ type: 'Code' })).toBeUndefined()
  await ui.unmount()
})

test('start_line (0-based, as get_routine_logic) draws ST with Studio numbers: terminal gutter and vscode Code', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const st = 'IF a THEN\n  b := 1;\nEND_IF;'
  const dflt = await drawShow($, { st }, 'terminal', 'toolu_dflt')
  expect(await dflt.find({ type: 'Text', text: /^1 IF/ })).toBeDefined()
  await dflt.unmount()
  const term = await drawShow($, { st, start_line: 97 }, 'terminal')
  expect(await term.find({ type: 'Text', text: /^100 END_IF/ })).toBeDefined()
  expect(await term.find({ type: 'Text', text: /^ 98 IF/ })).toBeDefined()
  await term.unmount()
  const vs = await $.ui.mount({ ...RESULT('toolu_show', SHOW), surface: 'vscode' })
  expect(await vs.find({ type: 'Code', startLine: 98 })).toBeDefined()
  await vs.unmount()
})

test('vscode draws an inline rung as Svg by default, with no Code', { options: { inline_routine_reads: true } }, async ($, on) => {
  engine(on)
  let id = ''
  const payload = JSON.stringify({
    file: 'p.L5X', container: { kind: 'program', name: 'Main' }, routine: 'Logic', type: 'RLL', detail: 'logic',
    total_rungs: 1, rungs: [{ number: 7, text: 'XIC(startBtn)OTE(motorRun);' }],
  })
  on('tool.call', (_: unknown, e: { tool_use_id: string }) => {
    id = e.tool_use_id
    return { result: payload }
  })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'mcp__l5x__get_routine_logic' } as any)
  const ui = await $.ui.mount({ ...RESULT(id, 'mcp__l5x__get_routine_logic'), surface: 'vscode' })
  expect(await ui.find({ type: 'Svg', alt: /Rung 7: XIC\(startBtn\)/ })).toBeDefined()
  expect(await ui.find({ type: 'Code' })).toBeUndefined()
  await ui.unmount()
})

test('by default routine reads fall through to the engine', async ($, on) => {
  engine(on)
  on('ui.render', ($: any, e: any) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine drew it</Text>
  })
  let id = ''
  on('tool.call', (_: unknown, e: { tool_use_id: string }) => {
    id = e.tool_use_id
    return { result: L5X_PAYLOAD }
  })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'mcp__l5x__get_routine_logic' } as any)
  const res = await $.ui.mount({ ...RESULT(id, 'mcp__l5x__get_routine_logic'), surface: 'terminal' })
  expect(await res.find({ type: 'Text', text: /engine drew it/ })).toBeDefined()
  expect(await res.find({ type: 'Text', text: /startBtn/ })).toBeUndefined()
  await res.unmount()
  const group = await $.ui.mount({ ...GROUP(id, false), surface: 'terminal' })
  expect(await group.find({ type: 'Text', text: /engine drew it/ })).toBeDefined()
  expect(await group.find({ type: 'Text', text: /startBtn/ })).toBeUndefined()
  await group.unmount()
})

// Mock get_routine_logic with `payload` (or an error); returns the calls the mock saw.
function mockRoutine(on: any, payload: string, isError = false) {
  const spyShow = { reads: [] as any[] }
  on('tool.call', (_: unknown, e: any) => {
    spyShow.reads.push(e)
    return isError ? { isError: true, result: payload } : { result: payload }
  })
  return spyShow
}

test('show_ladder with routine reads it, draws it, and does not echo the rungs', async ($, on) => {
  engine(on)
  const s = mockRoutine(on, L5X_PAYLOAD)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const r = await $.tool.call({ tool: SHOW, tool_use_id: 'toolu_show', routine: 'Logic', program: 'Main', start_rung: 3, path: '/p.L5X' } as any)
  const text = JSON.stringify(r)
  console.log('show routine result:', text)
  const read = s.reads.find(c => c.tool.endsWith('__get_routine_logic'))
  expect(read.routine).toBe('Logic')
  expect(read.program).toBe('Main')
  expect(read.start_rung).toBe(3)
  expect(read.include_values).toBe(true)
  expect('aoi' in read).toBe(false)
  expect('end_rung' in read).toBe(false)
  expect(text.includes('Drew 1 rung of Main / Logic inline in the transcript')).toBe(true)
  expect(text.includes('startBtn')).toBe(false)
  expect(text.includes('Truncated')).toBe(false)
  expect(text.includes('/ladder')).toBe(false)
  const ui = await $.ui.mount({ ...RESULT('toolu_show', SHOW), surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /Main \/ Logic/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /startBtn/ })).toBeDefined()
  await ui.unmount()
})

test('show_ladder with routine draws ST at Studio line numbers (L5X line 50 as 51)', async ($, on) => {
  engine(on)
  mockRoutine(on, JSON.stringify({
    file: 'p.L5X', container: { kind: 'program', name: 'Main' }, routine: 'Logic', type: 'ST', detail: 'logic',
    total_lines: 60, lines: [{ number: 50, text: 'IF a THEN' }, { number: 51, text: 'END_IF;' }],
  }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await drawShow($, { routine: 'Logic', program: 'Main' }, 'terminal')
  expect(await ui.find({ type: 'Text', text: /^51 IF a THEN/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^52 END_IF/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /lines 51–52 of 60/ })).toBeDefined()
  await ui.unmount()
})

test('show_ladder with routine reports truncation and how to continue', async ($, on) => {
  engine(on)
  mockRoutine(on, JSON.stringify({
    file: 'p.L5X', container: { kind: 'program', name: 'Main' }, routine: 'Logic', type: 'RLL', detail: 'logic',
    total_rungs: 50, truncated: true, next_start_rung: 8, rungs: [{ number: 0, text: 'XIC(a)OTE(b);' }, { number: 7, text: 'XIC(c)OTE(d);' }],
  }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const text = JSON.stringify(await $.tool.call({ tool: SHOW, routine: 'Logic', program: 'Main' } as any))
  expect(text.includes('Truncated')).toBe(true)
  expect(text.includes('of 50')).toBe(true)
  expect(text.includes('start_rung=8')).toBe(true)
})

test('show_ladder with routine denies with a clear message when the L5X server is down', async ($, on) => {
  engine(on)
  on('tool.call', (_: unknown, e: any) => {
    if (String(e.tool).endsWith('__get_routine_logic')) throw new Error('No such tool available')
  })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const text = JSON.stringify(await $.tool.call({ tool: SHOW, routine: 'Logic', program: 'Main' } as any))
  console.log('server down result:', text)
  expect(text.includes('L5X MCP server is not connected')).toBe(true)
  expect(text.includes('no hook answered')).toBe(false)
})

test('show_ladder with routine denies when get_routine_logic fails', async ($, on) => {
  engine(on)
  mockRoutine(on, 'Routine not found: Nope', true)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const r = await $.tool.call({ tool: SHOW, routine: 'Nope', program: 'Main' } as any)
  console.log('routine error result:', JSON.stringify(r))
  expect(JSON.stringify(r).includes('Routine not found: Nope')).toBe(true)
  expect(JSON.stringify(r).includes('Drew')).toBe(false)
})

test('show_ladder denies rungs together with routine', async ($, on) => {
  engine(on)
  mockRoutine(on, L5X_PAYLOAD)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const r = await $.tool.call({ tool: SHOW, routine: 'Logic', rungs: RUNGS } as any)
  expect(JSON.stringify(r).includes('exactly one of')).toBe(true)
  expect(JSON.stringify(r).includes('Drew')).toBe(false)
})

test('the show_ladder tool row describes a routine reference', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const row = {
    plugin: 'l5x-tools',
    component: 'ToolUse',
    requestId: 'toolu_r',
    props: {
      tool_use_id: 'toolu_r', tool: SHOW, isRunning: false, isErrored: false, isInterrupted: false, isExpanded: false,
      input: { routine: 'MainRoutine', program: 'MainProgram', start_rung: 10, end_rung: 20 },
    },
    viewport: { columns: 120, rows: 40 },
    surface: 'terminal',
  } as const
  const ui = await $.ui.mount(row)
  expect(await ui.find({ type: 'Text', text: /MainProgram \/ MainRoutine · rungs 10-20/ })).toBeDefined()
  await ui.unmount()
})

test('color_operand changes the operand Text color on terminal and the Svg source on vscode', { options: { color_operand: '#00ff00' } }, async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const term = await drawShow($, { rungs: [{ number: 0, text: 'XIC(startBtn)OTE(motorRun);' }] }, 'terminal')
  const found = await term.find({ type: 'Text', text: /^startBtn$/ })
  expect(JSON.stringify(found)).toContain('"color":"#00ff00"')
  expect(JSON.stringify(found)).not.toContain('#ff8c1a')
  await term.unmount()
  const vs = await $.ui.mount({ ...RESULT('toolu_show', SHOW), surface: 'vscode' })
  expect(await vs.find({ type: 'Svg', source: /\.operand\{fill:#00ff00/ })).toBeDefined()
  await vs.unmount()
})

test('invalid color options are reported once, in the show_ladder result, and ignored', { options: { color_operand: 'not a color', color_error: '#12' } }, async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const r = JSON.stringify(await $.tool.call({ tool: SHOW, tool_use_id: 'toolu_show', rungs: [{ number: 0, text: 'XIC(a)OTE(b);' }] } as any))
  expect(r).toContain('Ignored invalid color options: color_operand, color_error')
  const vs = await $.ui.mount({ ...RESULT('toolu_show', SHOW), surface: 'vscode' })
  expect(await vs.find({ type: 'Svg', source: /\.operand\{fill:#ff8c1a/ })).toBeDefined()
  await vs.unmount()
})

test('with valid colors the show_ladder result has no color note', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const r = JSON.stringify(await $.tool.call({ tool: SHOW, rungs: [{ number: 0, text: 'XIC(a)OTE(b);' }] } as any))
  expect(r.includes('invalid color')).toBe(false)
})

test('invalid color options raise one toast at session start', { options: { color_operand: 'banana', color_error: '#12' } }, async ($, on) => {
  engine(on)
  const toasts: string[] = []
  on('ui.toast', (_: unknown, e: { text: string }) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  expect(toasts.filter(t => t.includes('invalid color options color_operand, color_error')).length).toBe(1)
})

test('valid color options raise no color toast', async ($, on) => {
  engine(on)
  const toasts: string[] = []
  on('ui.toast', (_: unknown, e: { text: string }) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  expect(toasts.some(t => t.includes('color'))).toBe(false)
})
