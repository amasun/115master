import type {
  CollectionCustomMeta,
  IndexedVideo,
  IndexedVideoLabel,
  LibraryEntry,
  LibraryFileItem,
  UnifiedMediaMeta,
} from './types'
import type { MarkerDoc } from '@/utils/markers/types'
import { getAvNumber } from '@/utils/getNumber'
import { normalizeAvNumber } from '@/utils/jav/avNumber'
import { isEpisodicSeriesFilename, parseCinemaTitle } from './cinemaTitleParser'
import { normalizeManualAvNumber } from './manualMatchStore'
import { PROTECTED_FOLDER_NAMES } from './protectedFolders'
import { detectEntryUncensoredKind, isLtxFileName } from './uncensoredDetector'

export interface AggregateLibraryOptions {
  /** 用户配置的扫描根目录 CID，避免将整颗扫描根文件夹聚合为单一合集 */
  excludedRootCids?: ReadonlySet<string>
  /** 用户手动拆分为独立视频的目录 CID */
  ungroupedCids?: ReadonlySet<string>
  /** 用户自定义的合集元数据（按 cid 索引） */
  customCollections?: Readonly<Record<string, CollectionCustomMeta>>
  /** 用户手动指定的番号绑定映射（mediaKey -> avNumber） */
  manualAvBindings?: Readonly<Record<string, string>>
  /** 目录名称反查函数（优先从本地目录路径缓存读取） */
  folderNameLookup?: (cid: string) => string | undefined
}

function countDocMarkers(doc?: MarkerDoc): number {
  if (!doc?.markers?.length)
    return 0
  return doc.markers.filter(marker => !marker.deleted).length
}

interface SeriesCollectionInfo {
  scopedKey: string
  title: string
  season: number
  episode: number
}

function resolveSeriesCollectionInfo(
  video: IndexedVideo,
  options?: AggregateLibraryOptions,
): SeriesCollectionInfo | null {
  if (video.libraryCategory === 'cinema' || video.customScrapeMode === 'cinema' || video.customScrapeMode === 'none')
    return null
  if (!isEpisodicSeriesFilename(video.name))
    return null

  const folderName = video.cid && video.cid !== '0' ? options?.folderNameLookup?.(video.cid) : undefined
  const parsed = parseCinemaTitle(video.name, folderName)
  if (parsed.mediaType !== 'tv' || !parsed.normalizedKey)
    return null

  const sectionPrefix = video.sectionId ? `sec:${video.sectionId}:` : ''
  return {
    scopedKey: `${sectionPrefix}collection:series:${parsed.normalizedKey}`,
    title: parsed.title,
    season: parsed.season ?? 0,
    episode: parsed.episode ?? 0,
  }
}

function resolveVideoAvNumber(video: IndexedVideo, folderName?: string): string | null {
  if (
    video.libraryCategory === 'cinema'
    || video.customScrapeMode === 'cinema'
    || video.customScrapeMode === 'none'
    || video.customScrapeMode === 'folder_collection'
  ) {
    return null
  }
  if (isEpisodicSeriesFilename(video.name))
    return null
  const existing = video.avNumber?.trim()
  if (existing)
    return existing
  const fromName = getAvNumber(video.name)
  if (fromName)
    return fromName
  const trimmedFolder = folderName?.trim()
  if (trimmedFolder && !PROTECTED_FOLDER_NAMES.has(trimmedFolder.toLowerCase()))
    return getAvNumber(trimmedFolder)
  return null
}

function resolveAutoCollectionCids(
  videos: IndexedVideo[],
  options?: AggregateLibraryOptions,
): Set<string> {
  const stats = new Map<string, { total: number, hasAvNumber: boolean, hasFolderCollectionSection: boolean }>()

  for (const video of videos) {
    if (video.libraryCategory === 'cinema' || video.customScrapeMode === 'none')
      continue
    if (video.sectionId && video.customScrapeMode !== 'folder_collection')
      continue
    const cid = video.cid?.trim()
    if (!cid || cid === '0')
      continue
    if (options?.excludedRootCids?.has(cid) || options?.ungroupedCids?.has(cid))
      continue

    const folderName = options?.folderNameLookup?.(cid)
    const resolvedAv = resolveVideoAvNumber(video, folderName)
    const hasAv = Boolean(resolvedAv && normalizeAvNumber(resolvedAv))
    const isSectionFolderCollection = video.customScrapeMode === 'folder_collection'
    const current = stats.get(cid)
    if (current) {
      current.total += 1
      if (hasAv && !isSectionFolderCollection)
        current.hasAvNumber = true
      if (isSectionFolderCollection)
        current.hasFolderCollectionSection = true
    }
    else {
      stats.set(cid, {
        total: 1,
        hasAvNumber: isSectionFolderCollection ? false : hasAv,
        hasFolderCollectionSection: isSectionFolderCollection,
      })
    }
  }

  const result = new Set<string>()
  stats.forEach((stat, cid) => {
    if (stat.total < 2 || stat.hasAvNumber)
      return
    if (!stat.hasFolderCollectionSection) {
      const folderName = options?.folderNameLookup?.(cid)?.trim().toLowerCase()
      if (folderName && PROTECTED_FOLDER_NAMES.has(folderName))
        return
    }
    result.add(cid)
  })
  return result
}

function resolveMediaKey(
  video: IndexedVideo,
  collectionCids: ReadonlySet<string>,
  seriesCounts: ReadonlyMap<string, number>,
  options?: AggregateLibraryOptions,
): string {
  const sectionPrefix = video.sectionId ? `sec:${video.sectionId}:` : ''
  const folderName = video.cid && video.cid !== '0' ? options?.folderNameLookup?.(video.cid) : undefined
  const isEpisodic = isEpisodicSeriesFilename(video.name)
  const seriesInfo = isEpisodic ? resolveSeriesCollectionInfo(video, options) : null

  if (video.sectionId) {
    if (video.customScrapeMode === 'folder_collection') {
      if (seriesInfo && (seriesCounts.get(seriesInfo.scopedKey) ?? 0) >= 2)
        return seriesInfo.scopedKey
      if (video.cid && collectionCids.has(video.cid))
        return `collection:${video.cid}`
      return `${sectionPrefix}file:${video.fid}`
    }
    if (video.customScrapeMode === 'none')
      return `${sectionPrefix}file:${video.fid}`
    if (video.customScrapeMode === 'cinema') {
      const parsed = parseCinemaTitle(video.name, folderName)
      return parsed.mediaType === 'movie' && parsed.year
        ? `${sectionPrefix}movie:${parsed.normalizedKey}:${parsed.year}`
        : `${sectionPrefix}${parsed.mediaType}:${parsed.normalizedKey}`
    }
    if (seriesInfo && (seriesCounts.get(seriesInfo.scopedKey) ?? 0) >= 2)
      return seriesInfo.scopedKey
    const resolvedSectionAv = resolveVideoAvNumber(video, folderName)
    if (resolvedSectionAv) {
      const normalized = normalizeAvNumber(resolvedSectionAv)
      if (normalized)
        return `${sectionPrefix}jav:${normalized}`
    }
    return `${sectionPrefix}file:${video.fid}`
  }

  if (video.libraryCategory === 'cinema') {
    const parsed = parseCinemaTitle(video.name, folderName)
    return parsed.mediaType === 'movie' && parsed.year
      ? `movie:${parsed.normalizedKey}:${parsed.year}`
      : `${parsed.mediaType}:${parsed.normalizedKey}`
  }
  if (seriesInfo && (seriesCounts.get(seriesInfo.scopedKey) ?? 0) >= 2)
    return seriesInfo.scopedKey
  const resolvedAv = resolveVideoAvNumber(video, folderName)
  if (resolvedAv) {
    const normalized = normalizeAvNumber(resolvedAv)
    if (normalized)
      return `jav:${normalized}`
  }
  if (video.cid && collectionCids.has(video.cid))
    return `collection:${video.cid}`
  return `file:${video.fid}`
}

function toLibraryFile(video: IndexedVideo): LibraryFileItem {
  return {
    fid: video.fid,
    cid: video.cid,
    pickCode: video.pickCode,
    ...(video.sha1 ? { sha1: video.sha1 } : {}),
    name: video.name,
    size: video.size,
    duration: video.duration,
    mtime: video.mtime,
    ...(video.starred ? { starred: true } : {}),
    ...(video.labels?.length ? { labels: video.labels } : {}),
  }
}

function collectDriveLabels(files: LibraryFileItem[]): IndexedVideoLabel[] {
  const labels: IndexedVideoLabel[] = []
  const seen = new Set<string>()
  files.forEach((file) => {
    file.labels?.forEach((label) => {
      const key = label.id || label.name
      if (!key || seen.has(key))
        return
      seen.add(key)
      labels.push(label)
    })
  })
  return labels
}

function buildCollectionMeta(
  collectionId: string,
  latestMtime: number,
  options?: AggregateLibraryOptions,
  fallbackTitle?: string,
): UnifiedMediaMeta {
  const custom = options?.customCollections?.[collectionId]
  const folderName = !collectionId.startsWith('series:') ? options?.folderNameLookup?.(collectionId)?.trim() : undefined
  const title = custom?.title?.trim() || fallbackTitle?.trim() || folderName || `合集 #${collectionId}`
  const overview = custom?.overview?.trim() || undefined
  const genres = custom?.genres ?? []
  const actors = (custom?.actors ?? []).map(name => ({ name }))

  return {
    mediaKey: `collection:${collectionId}`,
    kind: 'collection',
    externalId: collectionId,
    title,
    ...(overview ? { overview } : {}),
    directors: [],
    actors,
    genres,
    source: 'collection',
    updatedAt: custom?.updatedAt ?? latestMtime,
  }
}

/** 聚合网盘视频文件、统一元数据与本地打点计数 */
export function aggregateLibraryEntries(
  videos: IndexedVideo[],
  metaMap: Map<string, UnifiedMediaMeta>,
  markerDocs: Record<string, MarkerDoc>,
  options?: AggregateLibraryOptions,
): LibraryEntry[] {
  const collectionCids = resolveAutoCollectionCids(videos, options)
  const seriesCounts = new Map<string, number>()
  const seriesTitleMap = new Map<string, string>()
  const seriesEpisodeMap = new Map<string, { season: number, episode: number }>()

  for (const video of videos) {
    const info = resolveSeriesCollectionInfo(video, options)
    if (!info)
      continue
    seriesCounts.set(info.scopedKey, (seriesCounts.get(info.scopedKey) ?? 0) + 1)
    if (!seriesTitleMap.has(info.scopedKey))
      seriesTitleMap.set(info.scopedKey, info.title)
    seriesEpisodeMap.set(video.fid, { season: info.season, episode: info.episode })
  }

  const groups = new Map<string, {
    videos: IndexedVideo[]
    externalId?: string
    sectionId?: string
    customScrapeMode?: IndexedVideo['customScrapeMode']
  }>()

  videos.forEach((video) => {
    const mediaKey = resolveMediaKey(video, collectionCids, seriesCounts, options)
    const folderName = video.cid && video.cid !== '0' ? options?.folderNameLookup?.(video.cid) : undefined
    const avId = resolveVideoAvNumber(video, folderName) ?? undefined
    const group = groups.get(mediaKey)
    if (group) {
      group.videos.push(video)
      if (!group.externalId && avId)
        group.externalId = avId
      if (!group.sectionId && video.sectionId) {
        group.sectionId = video.sectionId
        group.customScrapeMode = video.customScrapeMode
      }
      return
    }
    groups.set(mediaKey, {
      videos: [video],
      externalId: avId,
      ...(video.sectionId ? { sectionId: video.sectionId, customScrapeMode: video.customScrapeMode } : {}),
    })
  })

  return Array.from(groups.entries()).map(([mediaKey, group]) => {
    const unprefixedKey = mediaKey.startsWith('sec:')
      ? mediaKey.slice(mediaKey.indexOf(':', 4) + 1)
      : mediaKey
    const isCollection = unprefixedKey.startsWith('collection:')
    const isSeriesCollection = unprefixedKey.startsWith('collection:series:')
    const sortedVideos = [...group.videos].sort((a, b) => {
      if (isSeriesCollection) {
        const ea = seriesEpisodeMap.get(a.fid)
        const eb = seriesEpisodeMap.get(b.fid)
        if (ea && eb) {
          if (ea.season !== eb.season)
            return ea.season - eb.season
          if (ea.episode !== eb.episode)
            return ea.episode - eb.episode
        }
        return a.name.localeCompare(b.name, 'zh-CN')
      }
      return b.mtime - a.mtime || b.size - a.size
    })
    const files = sortedVideos.map(toLibraryFile)
    const latestMtime = files.reduce((max, file) => Math.max(max, file.mtime), 0)
    const isCinemaEntry = unprefixedKey.startsWith('movie:') || unprefixedKey.startsWith('tv:')
    const rawManualAv = !isCollection && !isCinemaEntry
      ? options?.manualAvBindings?.[mediaKey]
      : undefined
    const manualAv = rawManualAv ? normalizeManualAvNumber(rawManualAv) || undefined : undefined
    const manualAvKey = manualAv ? normalizeAvNumber(manualAv) : ''
    const rawMeta = isCollection
      ? buildCollectionMeta(
          unprefixedKey.slice('collection:'.length),
          latestMtime,
          options,
          seriesTitleMap.get(mediaKey),
        )
      : manualAv
        ? (manualAvKey ? (metaMap.get(`jav:${manualAvKey}`) ?? null) : null)
        : (metaMap.get(mediaKey) ?? metaMap.get(unprefixedKey) ?? null)
    const meta = !isCollection && manualAv && rawMeta && rawMeta.mediaKey !== mediaKey
      ? { ...rawMeta, mediaKey }
      : rawMeta
    const externalId = isCollection
      ? undefined
      : manualAv
        ? (meta?.externalId ?? manualAv)
        : (meta?.externalId ?? group.externalId)
    const kind = isCollection
      ? 'collection'
      : unprefixedKey.startsWith('movie:')
        ? 'movie'
        : unprefixedKey.startsWith('tv:')
          ? 'tv'
          : (meta?.kind ?? (externalId ? 'jav' : 'unknown'))
    const totalSize = files.reduce((sum, file) => sum + file.size, 0)
    const maxDuration = files.reduce((max, file) => Math.max(max, file.duration), 0)
    const markerCount = files.reduce((sum, file) => sum + countDocMarkers(markerDocs[file.pickCode]), 0)
    const starred = files.some(file => Boolean(file.starred))
    const driveLabels = collectDriveLabels(files)
    const uncensoredKind = detectEntryUncensoredKind({
      kind,
      externalId,
      files,
      meta,
      driveLabels,
    })
    const isLtx = uncensoredKind === 'ltx' || files.some(file => isLtxFileName(file.name))

    return {
      mediaKey,
      kind,
      externalId,
      ...(group.sectionId ? { sectionId: group.sectionId } : {}),
      ...(group.customScrapeMode ? { customScrapeMode: group.customScrapeMode } : {}),
      meta,
      files,
      latestMtime,
      markerCount,
      totalSize,
      maxDuration,
      starred,
      ...(isLtx ? { isLtx } : {}),
      ...(uncensoredKind ? { uncensoredKind } : {}),
      driveLabels,
    }
  })
}
