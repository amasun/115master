import type { LibraryEntry } from './types'

export const WATCH_HISTORY_STORAGE_KEY = '115Master_library_watch_history_v1'
export const WATCH_HISTORY_UPDATED_EVENT = '115master:watch-history-updated'
export const MAX_WATCH_HISTORY_ITEMS = 300

export interface WatchHistoryRecord {
  pickCode: string
  fid?: string
  name?: string
  watchedAt: number
  lastTime?: number
  duration?: number
}

export interface RecordWatchHistoryInput {
  pickCode: string
  fid?: string
  name?: string
  watchedAt?: number
  lastTime?: number
  duration?: number
}

export interface WatchHistoryIndex {
  entryKeys: Set<string>
  orderMap: Map<string, number>
  latestRecordByMediaKey: Map<string, WatchHistoryRecord>
}

function normalizePositiveNumber(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0)
    return undefined
  return value
}

function normalizeNonNegativeNumber(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0)
    return undefined
  return value
}

function normalizeOptionalString(value: unknown): string | undefined {
  if (typeof value !== 'string')
    return undefined
  const trimmed = value.trim()
  return trimmed || undefined
}

/** 校验并规范化观看历史列表（按 pickCode 去重，按 watchedAt 倒序，截断上限） */
export function sanitizeWatchHistory(raw: unknown): WatchHistoryRecord[] {
  if (!Array.isArray(raw))
    return []

  const byPickCode = new Map<string, WatchHistoryRecord>()
  for (const item of raw) {
    if (!item || typeof item !== 'object')
      continue
    const candidate = item as Partial<WatchHistoryRecord>
    const pickCode = normalizeOptionalString(candidate.pickCode)
    if (!pickCode)
      continue
    const watchedAt = normalizePositiveNumber(candidate.watchedAt) ?? 0
    const fid = normalizeOptionalString(candidate.fid)
    const name = normalizeOptionalString(candidate.name)
    const lastTime = normalizeNonNegativeNumber(candidate.lastTime)
    const duration = normalizePositiveNumber(candidate.duration)

    const existing = byPickCode.get(pickCode)
    if (existing) {
      if (watchedAt >= existing.watchedAt) {
        byPickCode.set(pickCode, {
          pickCode,
          ...(fid ?? existing.fid ? { fid: fid ?? existing.fid } : {}),
          ...(name ?? existing.name ? { name: name ?? existing.name } : {}),
          watchedAt,
          ...(lastTime !== undefined ? { lastTime } : existing.lastTime !== undefined ? { lastTime: existing.lastTime } : {}),
          ...(duration !== undefined ? { duration } : existing.duration !== undefined ? { duration: existing.duration } : {}),
        })
      }
      continue
    }

    byPickCode.set(pickCode, {
      pickCode,
      ...(fid ? { fid } : {}),
      ...(name ? { name } : {}),
      watchedAt,
      ...(lastTime !== undefined ? { lastTime } : {}),
      ...(duration !== undefined ? { duration } : {}),
    })
  }

  return Array.from(byPickCode.values())
    .sort((a, b) => b.watchedAt - a.watchedAt)
    .slice(0, MAX_WATCH_HISTORY_ITEMS)
}

/** 新增或更新单条观看历史并置顶 */
export function upsertWatchHistoryRecord(
  records: readonly WatchHistoryRecord[],
  input: RecordWatchHistoryInput,
): WatchHistoryRecord[] {
  const pickCode = normalizeOptionalString(input.pickCode)
  if (!pickCode)
    return sanitizeWatchHistory(records)

  const sanitized = sanitizeWatchHistory(records)
  const existingIndex = sanitized.findIndex(item => item.pickCode === pickCode)
  const existing = existingIndex >= 0 ? sanitized[existingIndex] : undefined

  const fid = normalizeOptionalString(input.fid) ?? existing?.fid
  const name = normalizeOptionalString(input.name) ?? existing?.name
  const watchedAt = normalizePositiveNumber(input.watchedAt) ?? Date.now()
  const lastTime = normalizeNonNegativeNumber(input.lastTime) ?? existing?.lastTime
  const duration = normalizePositiveNumber(input.duration) ?? existing?.duration

  const nextRecord: WatchHistoryRecord = {
    pickCode,
    ...(fid ? { fid } : {}),
    ...(name ? { name } : {}),
    watchedAt,
    ...(lastTime !== undefined ? { lastTime } : {}),
    ...(duration !== undefined ? { duration } : {}),
  }

  const rest = existingIndex >= 0
    ? sanitized.filter((_, idx) => idx !== existingIndex)
    : sanitized

  return [nextRecord, ...rest]
    .sort((a, b) => b.watchedAt - a.watchedAt)
    .slice(0, MAX_WATCH_HISTORY_ITEMS)
}

/** 按 pickCode 或 fid 批量移除观看历史记录 */
export function removeWatchHistoryRecords(
  records: readonly WatchHistoryRecord[],
  pickCodes: ReadonlySet<string>,
  fids?: ReadonlySet<string>,
): WatchHistoryRecord[] {
  if (pickCodes.size === 0 && (!fids || fids.size === 0))
    return sanitizeWatchHistory(records)

  return sanitizeWatchHistory(records).filter((item) => {
    if (pickCodes.has(item.pickCode))
      return false
    if (item.fid && fids?.has(item.fid))
      return false
    return true
  })
}

/** 将观看历史记录映射到当前影视库作品（保持最近观看顺序） */
export function buildWatchHistoryIndex(
  records: readonly WatchHistoryRecord[],
  entries: readonly LibraryEntry[],
): WatchHistoryIndex {
  const entryKeys = new Set<string>()
  const orderMap = new Map<string, number>()
  const latestRecordByMediaKey = new Map<string, WatchHistoryRecord>()

  if (records.length === 0 || entries.length === 0)
    return { entryKeys, orderMap, latestRecordByMediaKey }

  const entryByPickCode = new Map<string, LibraryEntry>()
  const entryByFid = new Map<string, LibraryEntry>()
  for (const entry of entries) {
    for (const file of entry.files) {
      if (file.pickCode && !entryByPickCode.has(file.pickCode))
        entryByPickCode.set(file.pickCode, entry)
      if (file.fid && !entryByFid.has(file.fid))
        entryByFid.set(file.fid, entry)
    }
  }

  let rank = 0
  for (const record of sanitizeWatchHistory(records)) {
    const matched = entryByPickCode.get(record.pickCode)
      ?? (record.fid ? entryByFid.get(record.fid) : undefined)
    if (!matched || entryKeys.has(matched.mediaKey))
      continue
    entryKeys.add(matched.mediaKey)
    orderMap.set(matched.mediaKey, rank++)
    latestRecordByMediaKey.set(matched.mediaKey, record)
  }

  return {
    entryKeys,
    orderMap,
    latestRecordByMediaKey,
  }
}

/** 格式化相对观看时间 */
export function formatRelativeWatchTime(watchedAt: number, now = Date.now()): string {
  if (!Number.isFinite(watchedAt) || watchedAt <= 0)
    return ''

  const diffMs = Math.max(0, now - watchedAt)
  const minuteMs = 60 * 1000
  const hourMs = 60 * minuteMs
  const dayMs = 24 * hourMs

  if (diffMs < minuteMs)
    return '刚刚'
  if (diffMs < hourMs)
    return `${Math.floor(diffMs / minuteMs)} 分钟前`
  if (diffMs < dayMs)
    return `${Math.floor(diffMs / hourMs)} 小时前`
  if (diffMs < 2 * dayMs)
    return '昨天'
  if (diffMs < 30 * dayMs)
    return `${Math.floor(diffMs / dayMs)} 天前`

  const date = new Date(watchedAt)
  const nowDate = new Date(now)
  if (date.getFullYear() === nowDate.getFullYear())
    return `${date.getMonth() + 1}月${date.getDate()}日`
  return `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()}`
}

/** 从 localStorage 读取观看历史（非 DOM/SSR 环境安全降级） */
export function readWatchHistoryFromStorage(): WatchHistoryRecord[] {
  if (typeof localStorage === 'undefined')
    return []
  try {
    const raw = localStorage.getItem(WATCH_HISTORY_STORAGE_KEY)
    if (!raw)
      return []
    return sanitizeWatchHistory(JSON.parse(raw))
  }
  catch {
    return []
  }
}

/** 写入观看历史到 localStorage 并派发同标签页同步事件 */
export function writeWatchHistoryToStorage(records: readonly WatchHistoryRecord[]): WatchHistoryRecord[] {
  const sanitized = sanitizeWatchHistory(records)
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(WATCH_HISTORY_STORAGE_KEY, JSON.stringify(sanitized))
    }
    catch {
      // ignore storage quota errors
    }
  }
  if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
    window.dispatchEvent(new CustomEvent(WATCH_HISTORY_UPDATED_EVENT, { detail: sanitized }))
  }
  return sanitized
}

/** 记录或更新一次观看历史并持久化 */
export function recordWatchHistoryToStorage(input: RecordWatchHistoryInput): WatchHistoryRecord[] {
  const current = readWatchHistoryFromStorage()
  const next = upsertWatchHistoryRecord(current, input)
  return writeWatchHistoryToStorage(next)
}
