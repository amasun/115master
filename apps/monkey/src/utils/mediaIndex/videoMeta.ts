export const VIDEO_META_START = '[115M:VIDEO:v1]'
export const VIDEO_META_END = '[/115M]'
export const VIDEO_META_STORAGE_KEY = '115Master_video_meta_v1'
export const VIDEO_META_UPDATED_EVENT = '115master:video-meta-updated'
export const MAX_VIDEO_DESC_LENGTH = 2000

const VIDEO_META_BLOCK_REGEX = /\[115M:VIDEO:v1\][\s\S]*?\[\/115M\]/g
const MAX_SKIP_SECONDS = 7200

export interface VideoMetaRecord {
  rot?: number
  flipX?: boolean
  flipY?: boolean
  skipIntro?: number
  skipOutro?: number
  rate?: number
  keep?: boolean
  codec?: string
  res?: string
  br?: number
  vmaf?: number
  origGB?: number
  enc?: string
  encAt?: string
  /** 无参考画质评分（0–100 整数，由帧抽样 NR-IQA 离线打分写入；缺省表示未评分） */
  q?: number
  /** 画质评分时间（ISO 日期字符串） */
  qAt?: string
  updatedAt?: number
}

export type VideoMetaMap = Record<string, VideoMetaRecord>

function sanitizeSingleLineText(raw: unknown): string | undefined {
  if (typeof raw !== 'string')
    return undefined
  const cleaned = raw.replace(/[\r\n]+/g, ' ').trim()
  return cleaned || undefined
}

function sanitizeRotateAngle(raw: unknown): number | undefined {
  const num = typeof raw === 'number' ? raw : Number(raw)
  if (!Number.isFinite(num))
    return undefined
  const snapped = Math.round(num / 90) * 90
  if (snapped === 0 || snapped < -270 || snapped > 270)
    return undefined
  return snapped
}

function sanitizePositiveIntSeconds(raw: unknown): number | undefined {
  const num = typeof raw === 'number' ? raw : Number(raw)
  if (!Number.isFinite(num))
    return undefined
  const rounded = Math.round(num)
  if (rounded <= 0)
    return undefined
  return Math.min(rounded, MAX_SKIP_SECONDS)
}

function sanitizeRating(raw: unknown): number | undefined {
  const num = typeof raw === 'number' ? raw : Number(raw)
  if (!Number.isFinite(num))
    return undefined
  const rounded = Math.round(num)
  if (rounded < 1 || rounded > 5)
    return undefined
  return rounded
}

function sanitizePositiveDecimals(raw: unknown, max?: number): number | undefined {
  const num = typeof raw === 'number' ? raw : Number(raw)
  if (!Number.isFinite(num) || num <= 0)
    return undefined
  const clamped = max !== undefined ? Math.min(num, max) : num
  return Math.round(clamped * 100) / 100
}

function sanitizeNonNegativeDecimals(raw: unknown, max?: number): number | undefined {
  const num = typeof raw === 'number' ? raw : Number(raw)
  if (!Number.isFinite(num) || num < 0)
    return undefined
  const clamped = max !== undefined ? Math.min(num, max) : num
  return Math.round(clamped * 100) / 100
}

function sanitizeQualityScore(raw: unknown): number | undefined {
  const num = typeof raw === 'number' ? raw : Number(raw)
  if (!Number.isFinite(num))
    return undefined
  const rounded = Math.round(num)
  if (rounded < 1 || rounded > 100)
    return undefined
  return rounded
}

/** 清洗并校验单个视频备注元数据，全空时返回 null */
export function sanitizeVideoMeta(raw: unknown): VideoMetaRecord | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    return null
  const record = raw as Record<string, unknown>

  const rot = sanitizeRotateAngle(record.rot)
  const flipX = record.flipX === true ? true : undefined
  const flipY = record.flipY === true ? true : undefined
  const skipIntro = sanitizePositiveIntSeconds(record.skipIntro)
  const skipOutro = sanitizePositiveIntSeconds(record.skipOutro)
  const rate = sanitizeRating(record.rate)
  const keep = record.keep === true ? true : undefined
  const codec = sanitizeSingleLineText(record.codec)
  const res = sanitizeSingleLineText(record.res)
  const br = sanitizePositiveDecimals(record.br)
  const vmaf = sanitizeNonNegativeDecimals(record.vmaf, 100)
  const origGB = sanitizePositiveDecimals(record.origGB)
  const enc = sanitizeSingleLineText(record.enc)
  const encAt = sanitizeSingleLineText(record.encAt)
  const q = sanitizeQualityScore(record.q)
  const qAt = q !== undefined ? sanitizeSingleLineText(record.qAt) : undefined
  const updatedAt = typeof record.updatedAt === 'number' && Number.isFinite(record.updatedAt) && record.updatedAt > 0
    ? Math.floor(record.updatedAt)
    : undefined

  if (
    rot === undefined
    && !flipX
    && !flipY
    && skipIntro === undefined
    && skipOutro === undefined
    && rate === undefined
    && !keep
    && !codec
    && !res
    && br === undefined
    && vmaf === undefined
    && origGB === undefined
    && !enc
    && !encAt
    && q === undefined
  ) {
    return null
  }

  return {
    ...(rot !== undefined ? { rot } : {}),
    ...(flipX ? { flipX } : {}),
    ...(flipY ? { flipY } : {}),
    ...(skipIntro !== undefined ? { skipIntro } : {}),
    ...(skipOutro !== undefined ? { skipOutro } : {}),
    ...(rate !== undefined ? { rate } : {}),
    ...(keep ? { keep } : {}),
    ...(codec ? { codec } : {}),
    ...(res ? { res } : {}),
    ...(br !== undefined ? { br } : {}),
    ...(vmaf !== undefined ? { vmaf } : {}),
    ...(origGB !== undefined ? { origGB } : {}),
    ...(enc ? { enc } : {}),
    ...(encAt ? { encAt } : {}),
    ...(q !== undefined ? { q } : {}),
    ...(qAt ? { qAt } : {}),
    ...(updatedAt ? { updatedAt } : {}),
  }
}

/** 清洗视频备注映射（key 为 fid） */
export function sanitizeVideoMetaMap(raw: unknown): VideoMetaMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    return {}
  const result: VideoMetaMap = {}
  for (const [rawFid, value] of Object.entries(raw as Record<string, unknown>)) {
    const fid = rawFid.trim()
    if (!fid || fid === '0')
      continue
    const sanitized = sanitizeVideoMeta(value)
    if (sanitized)
      result[fid] = sanitized
  }
  return result
}

/** 已知键（长键在前，避免 `encAt` 被 `enc`、`qAt` 被 `q` 抢先匹配） */
const KNOWN_VIDEO_META_KEY_REGEX = /(skipIntro|skipOutro|updatedAt|origGB|encAt|flipX|flipY|codec|rate|keep|vmaf|rot|res|enc|qAt|br|q)=/g

/**
 * 解析块体键值对：同时兼容换行分隔、`;` 分隔，以及 115 `setFileDesc` 吞掉换行后的粘连格式
 * （如 `q=85qAt=2026-12-23updatedAt=1798040879335`）。
 */
export function parseVideoMetaPairs(body: string): Array<[string, string]> {
  const matches = Array.from(body.matchAll(KNOWN_VIDEO_META_KEY_REGEX), m => ({
    key: m[1],
    start: m.index ?? 0,
    valueStart: (m.index ?? 0) + m[0].length,
  }))
  return matches.map((item, i) => {
    const end = i + 1 < matches.length ? matches[i + 1].start : body.length
    const value = body.slice(item.valueStart, end).replace(/^[\s;]+|[\s;]+$/g, '')
    return [item.key, value] as [string, string]
  })
}

/** 从 115 文件备注中解析 `[115M:VIDEO:v1]...[/115M]` 块 */
export function decodeVideoMetaFromDesc(desc: string): VideoMetaRecord | null {
  if (!desc)
    return null
  const startIdx = desc.indexOf(VIDEO_META_START)
  if (startIdx < 0)
    return null
  const endIdx = desc.indexOf(VIDEO_META_END, startIdx + VIDEO_META_START.length)
  if (endIdx < 0)
    return null

  const body = desc.slice(startIdx + VIDEO_META_START.length, endIdx).trim()
  if (!body)
    return null

  const draft: Record<string, unknown> = {}
  for (const [key, value] of parseVideoMetaPairs(body)) {
    if (!value)
      continue

    if (key === 'rot')
      draft.rot = Number(value)
    else if (key === 'flipX')
      draft.flipX = value === '1' || value.toLowerCase() === 'true'
    else if (key === 'flipY')
      draft.flipY = value === '1' || value.toLowerCase() === 'true'
    else if (key === 'skipIntro')
      draft.skipIntro = Number(value)
    else if (key === 'skipOutro')
      draft.skipOutro = Number(value)
    else if (key === 'rate')
      draft.rate = Number(value)
    else if (key === 'keep')
      draft.keep = value === '1' || value.toLowerCase() === 'true'
    else if (key === 'codec')
      draft.codec = value
    else if (key === 'res')
      draft.res = value
    else if (key === 'br')
      draft.br = Number(value)
    else if (key === 'vmaf')
      draft.vmaf = Number(value)
    else if (key === 'origGB')
      draft.origGB = Number(value)
    else if (key === 'enc')
      draft.enc = value
    else if (key === 'encAt')
      draft.encAt = value
    else if (key === 'q')
      draft.q = Number(value)
    else if (key === 'qAt')
      draft.qAt = value
    else if (key === 'updatedAt')
      draft.updatedAt = Number(value)
  }

  return sanitizeVideoMeta(draft)
}

/** 仅剥离 `[115M:VIDEO:v1]...[/115M]` 块，保留打点块与用户手写备注 */
export function stripVideoMetaBlock(desc: string): string {
  if (!desc)
    return ''
  return desc.replace(VIDEO_META_BLOCK_REGEX, '').replace(/\n{3,}/g, '\n\n').trim()
}

function serializeVideoMetaBlock(meta: VideoMetaRecord): string {
  const lines: string[] = []
  if (meta.rot !== undefined)
    lines.push(`rot=${meta.rot}`)
  if (meta.flipX)
    lines.push('flipX=1')
  if (meta.flipY)
    lines.push('flipY=1')
  if (meta.skipIntro !== undefined)
    lines.push(`skipIntro=${meta.skipIntro}`)
  if (meta.skipOutro !== undefined)
    lines.push(`skipOutro=${meta.skipOutro}`)
  if (meta.rate !== undefined)
    lines.push(`rate=${meta.rate}`)
  if (meta.keep)
    lines.push('keep=1')
  if (meta.codec)
    lines.push(`codec=${meta.codec}`)
  if (meta.res)
    lines.push(`res=${meta.res}`)
  if (meta.br !== undefined)
    lines.push(`br=${meta.br}`)
  if (meta.vmaf !== undefined)
    lines.push(`vmaf=${meta.vmaf}`)
  if (meta.origGB !== undefined)
    lines.push(`origGB=${meta.origGB}`)
  if (meta.enc)
    lines.push(`enc=${meta.enc}`)
  if (meta.encAt)
    lines.push(`encAt=${meta.encAt}`)
  if (meta.q !== undefined)
    lines.push(`q=${meta.q}`)
  if (meta.q !== undefined && meta.qAt)
    lines.push(`qAt=${meta.qAt}`)
  if (meta.updatedAt !== undefined)
    lines.push(`updatedAt=${meta.updatedAt}`)
  // 115 会吞掉备注中的换行，统一用 `;` 分隔，避免键值粘连
  return `${VIDEO_META_START}${lines.join(';')}${VIDEO_META_END}`
}

/**
 * 批量导入画质评分（0 次网络请求）：
 * - `cli.mjs export` 生成的 JSON 映射：`{ "<fid>": { "q": 85, "qAt": "2026-12-23" } }` 或 `{ "<fid>": 85 }`
 * - `cli.mjs scan` 生成的 JSONL 账本：每行 `{ fid, q, qAt, status }`
 * 只合并 q / qAt，保留同一 fid 的其它本地字段。
 */
export function importQualityScoresText(rawText: string): { imported: number, skipped: number } {
  const entries: Array<{ fid: string, q: unknown, qAt?: unknown }> = []
  const text = rawText.trim()
  let parsedAsJson = false
  if (text.startsWith('{')) {
    try {
      const obj = JSON.parse(text) as Record<string, unknown>
      parsedAsJson = true
      if (typeof obj.fid === 'string') {
        entries.push({ fid: obj.fid, q: obj.q, qAt: obj.qAt })
      }
      else {
        for (const [fid, value] of Object.entries(obj)) {
          if (typeof value === 'number')
            entries.push({ fid, q: value })
          else if (value && typeof value === 'object')
            entries.push({ fid, q: (value as any).q, qAt: (value as any).qAt })
        }
      }
    }
    catch {
      parsedAsJson = false
    }
  }
  if (!parsedAsJson) {
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim()
      if (!trimmed)
        continue
      try {
        const row = JSON.parse(trimmed) as Record<string, unknown>
        if (typeof row.fid === 'string' && (row.status === undefined || row.status === 'ok'))
          entries.push({ fid: row.fid, q: row.q, qAt: row.qAt })
      }
      catch {
        // 忽略损坏行
      }
    }
  }

  const current = readStoredVideoMetaMap()
  let imported = 0
  let skipped = 0
  const now = Date.now()
  for (const entry of entries) {
    const fid = entry.fid.trim()
    const q = sanitizeQualityScore(entry.q)
    if (!fid || fid === '0' || q === undefined) {
      skipped += 1
      continue
    }
    const merged = sanitizeVideoMeta({
      ...(current[fid] ?? {}),
      q,
      qAt: typeof entry.qAt === 'string' ? entry.qAt : current[fid]?.qAt,
      updatedAt: Math.max(current[fid]?.updatedAt ?? 0, now),
    })
    if (merged) {
      current[fid] = merged
      imported += 1
    }
    else {
      skipped += 1
    }
  }
  if (imported > 0) {
    writeStoredVideoMetaMap(current)
    dispatchVideoMetaUpdatedEvent('*', null)
  }
  return { imported, skipped }
}

/** 无损将 `[115M:VIDEO:v1]` 写入既有备注，完整保留 `[115M:MARKERS:v1]` 与用户手写文字 */
export function encodeVideoMetaIntoDesc(
  existingDesc: string,
  rawMeta: VideoMetaRecord | null,
  maxLength = MAX_VIDEO_DESC_LENGTH,
): { desc: string, truncated: boolean } {
  const stripped = stripVideoMetaBlock(existingDesc)
  const sanitized = sanitizeVideoMeta(rawMeta)
  if (!sanitized)
    return { desc: stripped, truncated: false }

  const block = serializeVideoMetaBlock(sanitized)
  const combined = stripped ? `${stripped}\n\n${block}` : block
  if (combined.length > maxLength)
    return { desc: existingDesc, truncated: true }

  return { desc: combined, truncated: false }
}

export function readStoredVideoMetaMap(): VideoMetaMap {
  if (typeof localStorage === 'undefined')
    return {}
  try {
    const raw = localStorage.getItem(VIDEO_META_STORAGE_KEY)
    return raw ? sanitizeVideoMetaMap(JSON.parse(raw)) : {}
  }
  catch {
    return {}
  }
}

export function writeStoredVideoMetaMap(map: VideoMetaMap): void {
  if (typeof localStorage === 'undefined')
    return
  try {
    localStorage.setItem(VIDEO_META_STORAGE_KEY, JSON.stringify(sanitizeVideoMetaMap(map)))
  }
  catch {
    // 忽略 storage 配额异常
  }
}

function dispatchVideoMetaUpdatedEvent(fid: string, meta: VideoMetaRecord | null): void {
  if (typeof window === 'undefined' || typeof CustomEvent === 'undefined')
    return
  try {
    window.dispatchEvent(new CustomEvent(VIDEO_META_UPDATED_EVENT, { detail: { fid, meta } }))
  }
  catch {
    // 忽略非 DOM 环境
  }
}

export function upsertStoredVideoMeta(fid: string, meta: VideoMetaRecord | null): VideoMetaMap {
  const key = fid.trim()
  const current = readStoredVideoMetaMap()
  if (!key || key === '0')
    return current
  const sanitized = sanitizeVideoMeta(meta)
  if (sanitized)
    current[key] = sanitized
  else
    delete current[key]
  writeStoredVideoMetaMap(current)
  dispatchVideoMetaUpdatedEvent(key, sanitized)
  return current
}

function mergeVideoMetaPatch(base: VideoMetaRecord | null, patch: Partial<VideoMetaRecord>): VideoMetaRecord | null {
  const merged: Record<string, unknown> = { ...(base ?? {}) }
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined)
      delete merged[key]
    else
      merged[key] = value
  }
  merged.updatedAt = Date.now()
  return sanitizeVideoMeta(merged)
}

/** 从已拉取的 115 备注文本中同步视频备注到本地缓存（0 额外网络请求） */
export function syncVideoMetaFromRawDesc(fid: string, rawDesc: string): VideoMetaRecord | null {
  const key = fid.trim()
  if (!key || key === '0')
    return null
  const remote = decodeVideoMetaFromDesc(rawDesc)
  if (!remote)
    return null

  const local = readStoredVideoMetaMap()[key] ?? null
  if (local && (local.updatedAt ?? 0) > (remote.updatedAt ?? 0)) {
    const merged = sanitizeVideoMeta({ ...remote, ...local })
    upsertStoredVideoMeta(key, merged)
    return merged
  }

  const merged = sanitizeVideoMeta({ ...(local ?? {}), ...remote })
  upsertStoredVideoMeta(key, merged)
  return merged
}

/** 按需从 115 文件备注拉取单条视频备注并写入本地缓存 */
export async function pullVideoMetaFromFileDesc(fileId: string): Promise<VideoMetaRecord | null> {
  const key = fileId.trim()
  if (!key || key === '0')
    return null
  try {
    const { drive115 } = await import('@/utils/drive115Instance')
    const res = await drive115.file.getFileDesc({ file_id: key })
    if (!res.state)
      return null
    const rawDesc = String(res.desc ?? res.file_desc ?? '')
    return syncVideoMetaFromRawDesc(key, rawDesc)
  }
  catch {
    return null
  }
}

const pushQueueByFid = new Map<string, Promise<unknown>>()

async function executePushVideoMetaToFileDesc(
  key: string,
  patch: Partial<VideoMetaRecord>,
): Promise<{ ok: boolean, meta: VideoMetaRecord | null, truncated?: boolean }> {
  const local = readStoredVideoMetaMap()[key] ?? null
  const optimistic = mergeVideoMetaPatch(local, patch)
  upsertStoredVideoMeta(key, optimistic)

  try {
    const { drive115 } = await import('@/utils/drive115Instance')
    const current = await drive115.file.getFileDesc({ file_id: key })
    if (!current.state)
      return { ok: false, meta: optimistic }

    const rawDesc = String(current.desc ?? current.file_desc ?? '')
    const remote = decodeVideoMetaFromDesc(rawDesc)
    const base = remote ? sanitizeVideoMeta({ ...(local ?? {}), ...remote }) : local
    const nextMeta = mergeVideoMetaPatch(base, patch)
    const encoded = encodeVideoMetaIntoDesc(rawDesc, nextMeta)
    if (encoded.truncated)
      return { ok: false, meta: nextMeta, truncated: true }

    if (encoded.desc !== rawDesc) {
      const saveRes = await drive115.file.setFileDesc({
        file_id: key,
        file_desc: encoded.desc,
      })
      if (!saveRes.state)
        return { ok: false, meta: nextMeta }
    }

    upsertStoredVideoMeta(key, nextMeta)
    return { ok: true, meta: nextMeta }
  }
  catch {
    return { ok: false, meta: optimistic }
  }
}

/** 将视频备注增量合并并无损写回 115 文件备注（保留打点块与用户手写文字），按 fid 串行化读-改-写 */
export function pushVideoMetaToFileDesc(
  fileId: string,
  patch: Partial<VideoMetaRecord>,
): Promise<{ ok: boolean, meta: VideoMetaRecord | null, truncated?: boolean }> {
  const key = fileId.trim()
  if (!key || key === '0')
    return Promise.resolve({ ok: false, meta: null })

  const prev = pushQueueByFid.get(key) ?? Promise.resolve()
  const task = prev.then(
    () => executePushVideoMetaToFileDesc(key, patch),
    () => executePushVideoMetaToFileDesc(key, patch),
  )
  pushQueueByFid.set(key, task)
  void task.finally(() => {
    if (pushQueueByFid.get(key) === task)
      pushQueueByFid.delete(key)
  })
  return task
}
