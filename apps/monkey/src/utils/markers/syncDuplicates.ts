import type { Marker, MarkerDoc } from './types'
import { markerStore } from '@/utils/cache/markerStore'
import { appLogger } from '@/utils/logger'
import { decodeMarkersFromDesc, encodeMarkersIntoDesc, pushMarkersToFileDesc } from './descCodec'

const logger = appLogger.sub('MarkerSyncDuplicates')

export interface SyncMarkerTargetFile {
  fid: string
  pickCode: string
  name?: string
  duration?: number
}

export interface SyncMarkersAcrossFilesResult {
  totalFiles: number
  mergedCount: number
  syncedFiles: number
  skippedFiles: number
  failedFiles: number
  truncatedFiles: number
  docs: Record<string, MarkerDoc>
}

interface PulledFileState {
  file: SyncMarkerTargetFile
  rawDesc: string | null
  hasRemoteDesc: boolean
}

function cloneCleanMarker(marker: Marker): Marker {
  const { deleted: _deleted, ...rest } = marker
  return {
    ...rest,
    ...(marker.endTime !== undefined && marker.endTime > marker.time ? { endTime: marker.endTime } : {}),
  }
}

function pickPreferredMarker(existing: Marker, incoming: Marker): Marker {
  const existingLabel = existing.label.trim()
  const incomingLabel = incoming.label.trim()

  let winner = existing
  let loser = incoming

  if (!existingLabel && incomingLabel) {
    winner = incoming
    loser = existing
  }
  else if (Boolean(existingLabel) === Boolean(incomingLabel)) {
    if (
      incoming.updatedAt > existing.updatedAt
      || (incoming.updatedAt === existing.updatedAt && incomingLabel.length > existingLabel.length)
    ) {
      winner = incoming
      loser = existing
    }
  }

  const merged = cloneCleanMarker(winner)
  if (merged.endTime === undefined && loser.endTime !== undefined && loser.endTime > merged.time)
    merged.endTime = loser.endTime
  return merged
}

/**
 * 合并多个文件（本地缓存或云端备注）中的有效打点
 * @description 过滤已删除墓碑，按 0.1 秒粒度去重并优先保留带描述与较新的打点
 */
export function mergeMarkersAcrossFiles(docs: Array<MarkerDoc | null | undefined>): Marker[] {
  const buckets = new Map<number, Marker>()

  for (const doc of docs) {
    if (!doc?.markers?.length)
      continue
    for (const marker of doc.markers) {
      if (marker.deleted || !Number.isFinite(marker.time) || marker.time < 0)
        continue
      const bucketKey = Math.round(marker.time * 10)
      const existing = buckets.get(bucketKey)
      if (!existing)
        buckets.set(bucketKey, cloneCleanMarker(marker))
      else
        buckets.set(bucketKey, pickPreferredMarker(existing, marker))
    }
  }

  return Array.from(buckets.values()).sort((a, b) => {
    if (a.time !== b.time)
      return a.time - b.time
    if (a.createdAt !== b.createdAt)
      return a.createdAt - b.createdAt
    return a.id.localeCompare(b.id)
  })
}

/**
 * 将一组重复视频文件的打点汇总合并后，一键无损同步写入全部文件的本地缓存与 115 文件备注
 */
export async function syncMarkersAcrossFiles(
  files: SyncMarkerTargetFile[],
): Promise<SyncMarkersAcrossFilesResult> {
  const uniqueFiles: SyncMarkerTargetFile[] = []
  const seenFids = new Set<string>()
  for (const file of files) {
    const fid = file.fid?.trim()
    const pickCode = file.pickCode?.trim()
    if (!fid || !pickCode || seenFids.has(fid))
      continue
    seenFids.add(fid)
    uniqueFiles.push({ ...file, fid, pickCode })
  }

  if (uniqueFiles.length < 2) {
    return {
      totalFiles: uniqueFiles.length,
      mergedCount: 0,
      syncedFiles: 0,
      skippedFiles: uniqueFiles.length,
      failedFiles: 0,
      truncatedFiles: 0,
      docs: {},
    }
  }

  const { drive115 } = await import('@/utils/drive115Instance')
  const allDocs: Array<MarkerDoc | null> = []
  const pulledStates: PulledFileState[] = []

  /** 阶段一：拉取每个文件的本地缓存与 115 远端备注中的打点 */
  for (const file of uniqueFiles) {
    const localDoc = await markerStore.getDoc(file.pickCode)
    if (localDoc)
      allDocs.push(localDoc)

    let rawDesc: string | null = null
    let hasRemoteDesc = false
    try {
      const res = await drive115.file.getFileDesc({ file_id: file.fid })
      if (res.state) {
        hasRemoteDesc = true
        rawDesc = String(res.desc ?? res.file_desc ?? '')
        const remoteDoc = decodeMarkersFromDesc(rawDesc, {
          pickCode: file.pickCode,
          fileId: file.fid,
          fileName: file.name,
          duration: file.duration,
        })
        if (remoteDoc)
          allDocs.push(remoteDoc)
      }
    }
    catch (error) {
      logger.warn('读取文件备注失败，跳过远端拉取', file.fid, error)
    }

    pulledStates.push({
      file,
      rawDesc,
      hasRemoteDesc,
    })
  }

  /** 阶段二：合并全部有效打点 */
  const mergedMarkers = mergeMarkersAcrossFiles(allDocs)
  if (mergedMarkers.length === 0) {
    return {
      totalFiles: uniqueFiles.length,
      mergedCount: 0,
      syncedFiles: 0,
      skippedFiles: uniqueFiles.length,
      failedFiles: 0,
      truncatedFiles: 0,
      docs: {},
    }
  }

  /** 阶段三：写回每个文件的本地缓存与 115 原生文件备注 */
  const now = Date.now()
  let syncedFiles = 0
  let skippedFiles = 0
  let failedFiles = 0
  let truncatedFiles = 0
  const docs: Record<string, MarkerDoc> = {}

  for (const state of pulledStates) {
    const { file } = state
    const targetDoc: MarkerDoc = {
      v: 1,
      pickCode: file.pickCode,
      fileId: file.fid,
      ...(file.name !== undefined ? { fileName: file.name } : {}),
      ...(file.duration !== undefined ? { duration: file.duration } : {}),
      markers: mergedMarkers.map(m => ({ ...m })),
      updatedAt: now,
    }

    await markerStore.saveDoc(targetDoc)
    docs[file.pickCode] = targetDoc

    if (state.hasRemoteDesc && state.rawDesc !== null) {
      const encoded = encodeMarkersIntoDesc(state.rawDesc, targetDoc)
      if (encoded.truncated) {
        truncatedFiles += 1
        continue
      }
      if (encoded.desc === state.rawDesc) {
        skippedFiles += 1
        continue
      }
      try {
        const saveRes = await drive115.file.setFileDesc({
          file_id: file.fid,
          file_desc: encoded.desc,
        })
        if (saveRes.state)
          syncedFiles += 1
        else
          failedFiles += 1
      }
      catch (error) {
        logger.warn('写回文件备注失败', file.fid, error)
        failedFiles += 1
      }
    }
    else {
      const pushRes = await pushMarkersToFileDesc(file.fid, targetDoc)
      if (pushRes.ok)
        syncedFiles += 1
      else if (pushRes.truncated)
        truncatedFiles += 1
      else
        failedFiles += 1
    }
  }

  return {
    totalFiles: uniqueFiles.length,
    mergedCount: mergedMarkers.length,
    syncedFiles,
    skippedFiles,
    failedFiles,
    truncatedFiles,
    docs,
  }
}
