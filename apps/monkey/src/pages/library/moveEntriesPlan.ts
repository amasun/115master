import type { DuplicateGroup } from '@/utils/mediaIndex/duplicateScoring'
import type { ManualMultiPartMap } from '@/utils/mediaIndex/multiPartStore'
import type { LibraryEntry, LibraryFileItem } from '@/utils/mediaIndex/types'
import type { CustomScrapeMode } from '@/utils/userSettings'
import { string } from '@115master/utils'
import { parseCinemaTitle } from '@/utils/mediaIndex/cinemaTitleParser'
import { resolveEditionWorkKey } from '@/utils/mediaIndex/duplicateScoring'

export interface PlanEntriesMoveOptions {
  manualMultiPartMap?: ManualMultiPartMap
  duplicateGroups?: ReadonlyArray<Pick<DuplicateGroup, 'id' | 'title' | 'files'>>
}

export interface EntryMoveSubfolderGroup {
  entry: LibraryEntry
  folderName: string
  files: LibraryFileItem[]
}

export interface EntriesMovePlan {
  directFiles: LibraryFileItem[]
  subfolderGroups: EntryMoveSubfolderGroup[]
  totalFiles: number
  totalEntries: number
}

const ILLEGAL_FOLDER_CHARS_RE = /[\\/:*?"<>|\r\n\t]+/g
const MAX_FOLDER_NAME_LENGTH = 80

/** 清洗并截断 115 文件夹名称，移除非法路径字符 */
export function sanitizeFolderName(raw: string): string {
  const cleaned = raw
    .replace(ILLEGAL_FOLDER_CHARS_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+|\.+$/g, '')
    .trim()
  if (!cleaned)
    return ''
  return cleaned.length > MAX_FOLDER_NAME_LENGTH
    ? cleaned.slice(0, MAX_FOLDER_NAME_LENGTH).trim()
    : cleaned
}

/** 为包含多个源文件的作品生成自动子文件夹名称 */
export function buildEntrySubfolderName(entry: LibraryEntry): string {
  const title = entry.meta?.title?.trim() ?? ''
  const externalId = entry.externalId?.trim() ?? ''
  let candidate = ''

  if (entry.kind === 'jav' && externalId) {
    if (title && title.toUpperCase() !== externalId.toUpperCase()) {
      candidate = title.toUpperCase().includes(externalId.toUpperCase())
        ? title
        : `${externalId} ${title}`
    }
    else {
      candidate = externalId
    }
  }
  else if (entry.kind === 'movie' || entry.kind === 'tv') {
    const baseTitle = title || parseCinemaTitle(entry.files[0]?.name ?? '').title
    const year = entry.meta?.year
    if (baseTitle && year && !baseTitle.includes(String(year)))
      candidate = `${baseTitle} (${year})`
    else
      candidate = baseTitle
  }
  else if (entry.kind === 'collection') {
    candidate = title
  }
  else {
    candidate = title
  }

  if (!candidate) {
    const primaryName = entry.files[0]?.name ?? ''
    candidate = primaryName ? string.removeFileExtension(primaryName) : ''
  }

  return sanitizeFolderName(candidate) || '未命名合集'
}

const PART_SUFFIX_STRIP_RE = /(?:\b(?:cd|part|disc|ep|e)[\s._-]*\d+|\bs\d{1,2}e\d{1,3}|第\s*\d{1,3}\s*[集话話期回]|[上下中][集部篇卷]|[(（[【]\s*[上下中]\s*[)）\]】]|[-_\s]+[上下中]|\(\d+\)|[-_\s][A-F])$/i
const HAS_PART_MARKER_RE = PART_SUFFIX_STRIP_RE

interface RelationGroupRef {
  groupId: string
  preferredTitle?: string
}

function buildRelationLookup(options?: PlanEntriesMoveOptions): Map<string, RelationGroupRef> {
  const byFid = new Map<string, RelationGroupRef>()
  if (!options)
    return byFid

  if (options.manualMultiPartMap) {
    for (const [key, fids] of Object.entries(options.manualMultiPartMap)) {
      if (!Array.isArray(fids) || fids.length < 2)
        continue
      const groupId = `mp:${key}`
      for (const fid of fids) {
        if (fid && !byFid.has(fid))
          byFid.set(fid, { groupId })
      }
    }
  }

  if (options.duplicateGroups) {
    for (const group of options.duplicateGroups) {
      if (!group.files || group.files.length < 2)
        continue
      const groupId = `dup:${group.id}`
      const preferredTitle = sanitizeFolderName(group.title) || undefined
      for (const file of group.files) {
        if (file.fid && !byFid.has(file.fid))
          byFid.set(file.fid, { groupId, preferredTitle })
      }
    }
  }

  return byFid
}

function extractLoosePartBaseStem(fileName: string): { baseRaw: string, normalized: string } | null {
  const stem = string.removeFileExtension(fileName).trim()
  if (!stem || !HAS_PART_MARKER_RE.test(stem))
    return null
  const stripped = stem.replace(PART_SUFFIX_STRIP_RE, '').replace(/[\s._-]+$/g, '').trim()
  if (!stripped)
    return null
  const normalized = stripped
    .toLowerCase()
    .replace(/[\s._\-()[\]【】（）]+/g, '')
  if (!normalized)
    return null
  return { baseRaw: stripped, normalized }
}

function resolveBatchSeriesKey(entry: LibraryEntry): { key: string, label: string, minStemLen: number } | null {
  const edition = resolveEditionWorkKey(entry.externalId)
  if (edition)
    return { key: `ed:${edition.workKey}`, label: sanitizeFolderName(edition.workKey) || edition.workKey, minStemLen: 0 }

  const primaryName = entry.files[0]?.name ?? ''
  const parsed = extractLoosePartBaseStem(primaryName)
  if (!parsed)
    return null
  return {
    key: `stem:${parsed.normalized}`,
    label: sanitizeFolderName(parsed.baseRaw) || parsed.baseRaw,
    minStemLen: parsed.normalized.length,
  }
}

function normalizeWorkIdentity(raw?: string | null): string {
  return (raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
}

/** 判断目标目录中已存在的同名子文件夹是否属于同一作品，避免不同作品混杂 */
export function canReuseExistingSubfolder(params: {
  folderName: string
  existingFileNames: readonly string[]
  group: EntryMoveSubfolderGroup
}): boolean {
  const { folderName, existingFileNames, group } = params
  if (existingFileNames.length === 0)
    return true
  if (folderName === '未命名合集')
    return false

  const extId = normalizeWorkIdentity(group.entry.externalId)
  if (extId.length >= 4) {
    return existingFileNames.every(name => normalizeWorkIdentity(name).includes(extId))
  }

  const groupStem = group.files[0]?.name ? extractLoosePartBaseStem(group.files[0].name)?.normalized : undefined
  if (groupStem) {
    return existingFileNames.every(name => extractLoosePartBaseStem(name)?.normalized === groupStem)
  }

  return false
}

/** 将待移动作品拆分为「单文件直接移入」与「多文件/多集/疑似重复自动归入子目录移入」计划 */
export function planEntriesMove(
  entries: readonly LibraryEntry[],
  options?: PlanEntriesMoveOptions,
): EntriesMovePlan {
  const relationByFid = buildRelationLookup(options)
  const directFiles: LibraryFileItem[] = []
  const subfolderGroups: EntryMoveSubfolderGroup[] = []
  const usedNames = new Set<string>()
  let totalFiles = 0
  let totalEntries = 0

  interface GroupBucket {
    entry: LibraryEntry
    preferredTitle?: string
    files: LibraryFileItem[]
    fidSet: Set<string>
  }

  const relationBuckets = new Map<string, GroupBucket>()
  const multiFileEntries: LibraryEntry[] = []
  const singleFileEntries: LibraryEntry[] = []

  for (const entry of entries) {
    if (entry.files.length === 0)
      continue
    totalEntries += 1
    totalFiles += entry.files.length

    let matchedRelation: RelationGroupRef | undefined
    for (const file of entry.files) {
      const hit = relationByFid.get(file.fid)
      if (hit) {
        matchedRelation = hit
        break
      }
    }

    if (matchedRelation) {
      let bucket = relationBuckets.get(matchedRelation.groupId)
      if (!bucket) {
        bucket = {
          entry,
          preferredTitle: matchedRelation.preferredTitle,
          files: [],
          fidSet: new Set<string>(),
        }
        relationBuckets.set(matchedRelation.groupId, bucket)
      }
      for (const file of entry.files) {
        if (!bucket.fidSet.has(file.fid)) {
          bucket.fidSet.add(file.fid)
          bucket.files.push(file)
        }
      }
      continue
    }

    if (entry.files.length > 1)
      multiFileEntries.push(entry)
    else
      singleFileEntries.push(entry)
  }

  const pushSubfolderGroup = (entry: LibraryEntry, baseName: string, files: LibraryFileItem[]) => {
    const cleanBase = sanitizeFolderName(baseName) || '未命名合集'
    let folderName = cleanBase
    let suffix = 2
    while (usedNames.has(folderName.toLowerCase())) {
      folderName = sanitizeFolderName(`${cleanBase} (${suffix})`) || `${cleanBase}_${suffix}`
      suffix += 1
    }
    usedNames.add(folderName.toLowerCase())
    subfolderGroups.push({
      entry,
      folderName,
      files,
    })
  }

  for (const bucket of relationBuckets.values()) {
    const baseName = bucket.preferredTitle || buildEntrySubfolderName(bucket.entry)
    pushSubfolderGroup(bucket.entry, baseName, bucket.files)
  }

  for (const entry of multiFileEntries) {
    pushSubfolderGroup(entry, buildEntrySubfolderName(entry), [...entry.files])
  }

  /** 对尚未命中已知关系组的零散单文件，按同批版本键 / 分段词干再聚拢一次 */
  const seriesBuckets = new Map<string, { entries: LibraryEntry[], label: string, minStemLen: number }>()
  const entrySeriesKey = new Map<LibraryEntry, string>()
  for (const entry of singleFileEntries) {
    const series = resolveBatchSeriesKey(entry)
    if (!series)
      continue
    entrySeriesKey.set(entry, series.key)
    const bucket = seriesBuckets.get(series.key)
    if (bucket)
      bucket.entries.push(entry)
    else
      seriesBuckets.set(series.key, { entries: [entry], label: series.label, minStemLen: series.minStemLen })
  }

  const handledSeriesKeys = new Set<string>()
  for (const entry of singleFileEntries) {
    const seriesKey = entrySeriesKey.get(entry)
    if (seriesKey) {
      if (handledSeriesKeys.has(seriesKey))
        continue
      const bucket = seriesBuckets.get(seriesKey)
      const sameCid = bucket && new Set(bucket.entries.map(e => e.files[0]?.cid).filter(Boolean)).size <= 1
      if (bucket && bucket.entries.length >= 2 && (seriesKey.startsWith('ed:') || bucket.minStemLen >= 4 || sameCid)) {
        handledSeriesKeys.add(seriesKey)
        const files = bucket.entries.flatMap(e => e.files)
        pushSubfolderGroup(bucket.entries[0]!, bucket.label, files)
        continue
      }
    }
    directFiles.push(entry.files[0]!)
  }

  return {
    directFiles,
    subfolderGroups,
    totalFiles,
    totalEntries,
  }
}

/** 根据作品列表的主导类型推断适合新建物理栏目的刮削模式 */
export function inferSectionScrapeMode(entries: readonly LibraryEntry[]): CustomScrapeMode {
  let javCount = 0
  let cinemaCount = 0
  let collectionCount = 0
  let otherCount = 0

  for (const entry of entries) {
    if (entry.kind === 'jav')
      javCount += 1
    else if (entry.kind === 'movie' || entry.kind === 'tv')
      cinemaCount += 1
    else if (entry.kind === 'collection')
      collectionCount += 1
    else
      otherCount += 1
  }

  if (cinemaCount > javCount && cinemaCount >= collectionCount && cinemaCount >= otherCount)
    return 'cinema'
  if (collectionCount > javCount && collectionCount >= otherCount)
    return 'folder_collection'
  if (otherCount > javCount)
    return 'none'
  return 'jav'
}
