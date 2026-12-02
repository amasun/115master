import type { ShallowRef } from 'vue'
import type { DuplicateGroup, IndexedVideo, IndexedVideoLabel } from '@/utils/mediaIndex'
import { getAvNumber } from '@/utils/getNumber'
import { pruneDuplicateGroupsByFids, saveVideoIndexSnapshot } from '@/utils/mediaIndex'

export interface LibraryMutationsContext {
  videos: ShallowRef<IndexedVideo[]>
  snapshotMeta: ShallowRef<{
    rootCids: string[]
    lastFullSyncAt: number
    lastSyncAt: number
  }>
  duplicateGroups: ShallowRef<DuplicateGroup[]>
  duplicateAnalyzedAt: ShallowRef<number>
  duplicateStale: ShallowRef<boolean>
  duplicateAnalyzing: ShallowRef<boolean>
  rebuildEntries: (options?: { preserveDuplicates?: boolean }) => void
  logger: { warn: (...args: unknown[]) => void }
}

export function createLibraryMutations(ctx: LibraryMutationsContext) {
  async function persistVideosSnapshot() {
    if (ctx.videos.value.length === 0 && ctx.snapshotMeta.value.lastFullSyncAt === 0)
      return
    try {
      await saveVideoIndexSnapshot({
        schemaVersion: 1,
        rootCids: ctx.snapshotMeta.value.rootCids,
        lastFullSyncAt: ctx.snapshotMeta.value.lastFullSyncAt || Date.now(),
        lastSyncAt: ctx.snapshotMeta.value.lastSyncAt || Date.now(),
        items: ctx.videos.value,
      })
    }
    catch (error) {
      ctx.logger.warn('回写视频索引快照失败', error)
    }
  }

  async function applyFileStar(fid: string, starred: boolean) {
    let changed = false
    const next = ctx.videos.value.map((video) => {
      if (video.fid !== fid)
        return video
      changed = true
      if (starred)
        return { ...video, starred: true }
      const { starred: _removed, ...rest } = video
      return rest
    })
    if (!changed)
      return
    ctx.videos.value = next
    ctx.rebuildEntries()
    await persistVideosSnapshot()
  }

  async function applyFileLabels(fid: string, labels: IndexedVideoLabel[]) {
    let changed = false
    const next = ctx.videos.value.map((video) => {
      if (video.fid !== fid)
        return video
      changed = true
      if (labels.length > 0)
        return { ...video, labels }
      const { labels: _removed, ...rest } = video
      return rest
    })
    if (!changed)
      return
    ctx.videos.value = next
    ctx.rebuildEntries()
    await persistVideosSnapshot()
  }

  async function applyFileRename(fid: string, nextName: string) {
    let changed = false
    const next = ctx.videos.value.map((video) => {
      if (video.fid !== fid)
        return video
      changed = true
      return {
        ...video,
        name: nextName,
        avNumber: getAvNumber(nextName) || null,
      }
    })
    if (!changed)
      return
    ctx.videos.value = next
    ctx.rebuildEntries()
    await persistVideosSnapshot()
  }

  async function applyFileMove(fid: string, nextCid: string) {
    let changed = false
    const next = ctx.videos.value.map((video) => {
      if (video.fid !== fid)
        return video
      changed = true
      return { ...video, cid: nextCid }
    })
    if (!changed)
      return
    ctx.videos.value = next
    ctx.rebuildEntries()
    await persistVideosSnapshot()
  }

  async function applyMovedFiles(moves: Array<{ fid: string, targetCid: string }>) {
    if (moves.length === 0)
      return
    const moveMap = new Map(moves.map(item => [item.fid, item.targetCid]))
    let changed = false
    const next = ctx.videos.value.map((video) => {
      const targetCid = moveMap.get(video.fid)
      if (!targetCid || video.cid === targetCid)
        return video
      changed = true
      return { ...video, cid: targetCid }
    })
    if (!changed)
      return
    ctx.videos.value = next
    ctx.rebuildEntries()
    await persistVideosSnapshot()
  }

  async function applyFilesDelete(fids: string[]) {
    if (fids.length === 0)
      return
    const fidSet = new Set(fids)
    const next = ctx.videos.value.filter(video => !fidSet.has(video.fid))
    if (next.length === ctx.videos.value.length)
      return
    const canPruneInPlace = ctx.duplicateAnalyzedAt.value > 0
      && !ctx.duplicateStale.value
      && !ctx.duplicateAnalyzing.value
    ctx.videos.value = next
    ctx.rebuildEntries({ preserveDuplicates: canPruneInPlace })
    ctx.duplicateGroups.value = pruneDuplicateGroupsByFids(ctx.duplicateGroups.value, fidSet)
    await persistVideosSnapshot()
  }

  async function applyFileDelete(fid: string) {
    await applyFilesDelete([fid])
  }

  return {
    persistVideosSnapshot,
    applyFileStar,
    applyFileLabels,
    applyFileRename,
    applyFileMove,
    applyMovedFiles,
    applyFilesDelete,
    applyFileDelete,
  }
}
