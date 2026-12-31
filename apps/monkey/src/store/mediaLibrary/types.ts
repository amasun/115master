export type BackgroundScrapeState = 'idle' | 'running' | 'paused' | 'circuit_open' | 'done'

export type MediaImagePickerTarget
  = | {
    mode: 'cover'
    mediaKey: string
    title: string
    externalId?: string
    pickCode?: string
    initialTab?: 'candidates' | 'upload' | 'capture'
  }
  | {
    mode: 'avatar'
    actorKey: string
    name: string
    aliases?: string[]
    avatarUrl?: string
    actorScope?: 'jav' | 'cinema'
  }
