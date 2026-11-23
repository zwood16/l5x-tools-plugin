export type LadderRung = { number?: number; comment?: string; text: string }
export type LadderAoiDefs = Record<
  string,
  {
    params: {
      name: string
      data_type: string
      usage: 'Input' | 'Output' | 'InOut'
      required: boolean
      visible: boolean
      description?: string
    }[]
  }
>
export type LadderDensity = 'normal' | 'compact'
export type LadderOperands = Record<string, { desc?: string; tag_desc?: string; type_desc?: string; value?: string | number | boolean }>

export type LadderView =
  | {
      kind: 'rll'
      title: string
      source: string
      rungs: LadderRung[]
      operands?: LadderOperands
      aoiDefs?: LadderAoiDefs
      knownAois?: string[]
      note?: string
    }
  | {
      kind: 'st'
      title: string
      source: string
      lines: { number: number; text: string }[]
      note?: string
    }

declare module 'claude-code' {
  interface PluginState {
    'l5x-tools': {
      view: Shaped<LadderView | null>
      page: Shaped<number>
      calls: Shaped<{ id: string; view: LadderView }[]>
      density: Shaped<LadderDensity>
    }
  }
}
