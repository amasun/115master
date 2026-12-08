import type { LibraryEntry, LibraryFileItem } from '@/utils/mediaIndex/types'
import type { CustomScrapeMode } from '@/utils/userSettings'
import { string } from '@115master/utils'
import { parseCinemaTitle } from '@/utils/mediaIndex/cinemaTitleParser'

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

/** 将待移动作品拆分为「单文件直接移入」与「多文件自动建子目录移入」计划 */
export function planEntriesMove(entries: readonly LibraryEntry[]): EntriesMovePlan {
  const directFiles: LibraryFileItem[] = []
  const subfolderGroups: EntryMoveSubfolderGroup[] = []
  const usedNames = new Set<string>()
  let totalFiles = 0
  let totalEntries = 0

  for (const entry of entries) {
    if (entry.files.length === 0)
      continue
    totalEntries += 1
    totalFiles += entry.files.length

    if (entry.files.length === 1) {
      directFiles.push(entry.files[0]!)
      continue
    }

    const baseName = buildEntrySubfolderName(entry)
    let folderName = baseName
    let suffix = 2
    while (usedNames.has(folderName.toLowerCase())) {
      folderName = sanitizeFolderName(`${baseName} (${suffix})`) || `${baseName}_${suffix}`
      suffix += 1
    }
    usedNames.add(folderName.toLowerCase())

    subfolderGroups.push({
      entry,
      folderName,
      files: [...entry.files],
    })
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
