import type { IndexedVideo } from '@/utils/mediaIndex'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { shallowRef } from 'vue'
import { createLibraryMutations } from '../createLibraryMutations'

const { mockSaveSnapshot } = vi.hoisted(() => ({
  mockSaveSnapshot: vi.fn(async () => {}),
}))

vi.mock('@/utils/mediaIndex', () => ({
  pruneDuplicateGroupsByFids: (groups: unknown[]) => groups,
  saveVideoIndexSnapshot: mockSaveSnapshot,
}))

function makeVideo(fid: string, cid = '10'): IndexedVideo {
  return {
    fid,
    cid,
    pickCode: `pc-${fid}`,
    name: `${fid}.mp4`,
    size: 1024,
    sha1: `sha-${fid}`,
    duration: 120,
    mtime: 1000,
    avNumber: null,
  }
}

describe('createLibraryMutations', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('批量星标与批量打标签仅触发一次 rebuildEntries 且保留去重状态', async () => {
    const videos = shallowRef([makeVideo('f1'), makeVideo('f2'), makeVideo('f3')])
    const rebuildEntries = vi.fn()
    const mutations = createLibraryMutations({
      videos,
      snapshotMeta: shallowRef({ rootCids: ['0'], lastFullSyncAt: 1000, lastSyncAt: 1000 }),
      duplicateGroups: shallowRef([]),
      duplicateAnalyzedAt: shallowRef(0),
      duplicateStale: shallowRef(false),
      duplicateAnalyzing: shallowRef(false),
      rebuildEntries,
      logger: { warn: vi.fn() },
    })

    await mutations.applyFilesStar(['f1', 'f2'], true)
    expect(rebuildEntries).toHaveBeenCalledTimes(1)
    expect(rebuildEntries).toHaveBeenCalledWith({ preserveDuplicates: true })
    expect(videos.value.filter(v => v.starred).map(v => v.fid)).toEqual(['f1', 'f2'])

    await mutations.applyFilesLabels([
      { fid: 'f1', labels: [{ id: 'l1', name: '经典' }] },
      { fid: 'f3', labels: [{ id: 'l2', name: '收藏' }] },
    ])
    expect(rebuildEntries).toHaveBeenCalledTimes(2)
    expect(rebuildEntries).toHaveBeenLastCalledWith({ preserveDuplicates: true })
    expect(videos.value.find(v => v.fid === 'f3')?.labels?.[0]?.name).toBe('收藏')
  })

  it('连续变更合并为一次后台防抖持久化，不阻塞 mutation 返回', async () => {
    const videos = shallowRef([makeVideo('f1'), makeVideo('f2')])
    const mutations = createLibraryMutations({
      videos,
      snapshotMeta: shallowRef({ rootCids: ['0'], lastFullSyncAt: 1000, lastSyncAt: 1000 }),
      duplicateGroups: shallowRef([]),
      duplicateAnalyzedAt: shallowRef(0),
      duplicateStale: shallowRef(false),
      duplicateAnalyzing: shallowRef(false),
      rebuildEntries: vi.fn(),
      logger: { warn: vi.fn() },
    })

    await mutations.applyFilesStar(['f1'], true)
    await mutations.applyMovedFiles([{ fid: 'f2', targetCid: '99' }])
    expect(mockSaveSnapshot).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(700)
    expect(mockSaveSnapshot).toHaveBeenCalledTimes(1)
  })
})
