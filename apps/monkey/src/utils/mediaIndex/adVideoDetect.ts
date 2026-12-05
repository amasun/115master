import type { IndexedVideo, LibraryEntry } from './types'

export type JunkCategory = 'web' | 'textMagnet' | 'executable' | 'adVideo' | 'emptyFolder'
export type AdVideoMatchMode = 'and' | 'or'

export interface AdVideoDetectOptions {
  maxDurationSec?: number
  maxSizeMB?: number
  matchMode?: AdVideoMatchMode
  excludeStarred?: boolean
}

export type AdVideoCandidate = Pick<IndexedVideo, 'name' | 'size' | 'duration' | 'starred'>

export interface JunkFileItem {
  fid: string
  cid: string
  pickCode?: string
  name: string
  size: number
  duration?: number
  mtime: number
  suffix: string
  category: JunkCategory
  reason: string
  isVideo: boolean
  isFolder?: boolean
}

export const JUNK_EXTENSION_GROUPS = {
  web: ['html', 'htm', 'mht', 'mhtml', 'url', 'lnk'],
  textMagnet: ['txt', 'magnet', 'torrent', 'chm'],
  executable: ['apk', 'exe', 'bat', 'cmd'],
} as const

export const DEFAULT_LIBRARY_AD_MAX_DURATION_SEC = 90
export const DEFAULT_LIBRARY_AD_MAX_SIZE_MB = 50
export const DEFAULT_LIBRARY_AD_MATCH_MODE: AdVideoMatchMode = 'and'
export const AD_DURATION_MIN_SEC = 10
export const AD_DURATION_MAX_SEC = 600
export const AD_SIZE_MIN_MB = 1
export const AD_SIZE_MAX_MB = 500
export const AD_SAFE_MAX_SIZE_MB = AD_SIZE_MAX_MB

const DEFAULT_MAX_AD_DURATION_SEC = 60
const DEFAULT_MAX_AD_SIZE_MB = 50
const AD_KEYWORD_RE = /宣传|广告|推广|澳门|赌场|葡京|最新地址|永久地址|防走丢|app下载|扫码|网址|导航/i
const DISC_IMAGE_EXT_RE = /\.iso$/i

function clampThreshold(value: unknown, min: number, max: number, fallback: number): number {
  if (value === null || value === undefined || typeof value === 'boolean')
    return fallback
  if (typeof value === 'string' && value.trim() === '')
    return fallback

  const num = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(num))
    return fallback

  return Math.min(max, Math.max(min, Math.round(num)))
}

/** 规范化广告短视频时长上限（秒） */
export function clampAdMaxDurationSec(
  value: unknown,
  fallback = DEFAULT_LIBRARY_AD_MAX_DURATION_SEC,
): number {
  return clampThreshold(value, AD_DURATION_MIN_SEC, AD_DURATION_MAX_SEC, fallback)
}

/** 规范化广告短视频体积上限（MB） */
export function clampAdMaxSizeMB(
  value: unknown,
  fallback = DEFAULT_LIBRARY_AD_MAX_SIZE_MB,
): number {
  return clampThreshold(value, AD_SIZE_MIN_MB, AD_SIZE_MAX_MB, fallback)
}

/** 规范化广告短视频时长与体积的匹配逻辑（and / or） */
export function normalizeAdMatchMode(
  value: unknown,
  fallback: AdVideoMatchMode = DEFAULT_LIBRARY_AD_MATCH_MODE,
): AdVideoMatchMode {
  if (value === 'or' || value === 'and')
    return value
  return fallback
}

/** 判断单个视频是否为疑似广告/推广短视频 */
export function isAdVideo(
  video: AdVideoCandidate,
  options?: AdVideoDetectOptions,
): boolean {
  const maxDurationSec = typeof options?.maxDurationSec === 'number' && Number.isFinite(options.maxDurationSec) && options.maxDurationSec > 0
    ? options.maxDurationSec
    : DEFAULT_MAX_AD_DURATION_SEC
  const maxSizeMB = typeof options?.maxSizeMB === 'number' && Number.isFinite(options.maxSizeMB) && options.maxSizeMB > 0
    ? options.maxSizeMB
    : DEFAULT_MAX_AD_SIZE_MB
  const matchMode = normalizeAdMatchMode(options?.matchMode, 'and')
  const maxSizeBytes = maxSizeMB * 1024 * 1024
  const excludeStarred = options?.excludeStarred ?? true

  if (excludeStarred && video.starred)
    return false

  if (DISC_IMAGE_EXT_RE.test(video.name.trim()))
    return false

  const hardMaxSizeBytes = Math.max(AD_SAFE_MAX_SIZE_MB, maxSizeMB) * 1024 * 1024
  if (video.size > hardMaxSizeBytes)
    return false

  const isShort = video.duration > 0 && video.duration <= maxDurationSec
  const isSmall = video.size > 0 && video.size <= maxSizeBytes
  const matchedThreshold = matchMode === 'or' ? (isShort || isSmall) : (isShort && isSmall)

  if (matchedThreshold)
    return true

  return AD_KEYWORD_RE.test(video.name) && video.size <= maxSizeBytes
}

/** 判断整条影视库条目是否全部由疑似广告视频构成 */
export function isAdLibraryEntry(
  entry: Pick<LibraryEntry, 'files'>,
  options?: AdVideoDetectOptions,
): boolean {
  return entry.files.length > 0 && entry.files.every(file => isAdVideo(file, options))
}

function extractExtension(name: string): string {
  const dot = name.lastIndexOf('.')
  if (dot <= 0 || dot === name.length - 1)
    return ''
  return name.slice(dot + 1).toLowerCase()
}

/**
 * 从本地视频索引中识别疑似广告/推广短视频
 */
export function detectAdVideos(
  videos: IndexedVideo[],
  options?: AdVideoDetectOptions,
): JunkFileItem[] {
  return videos
    .filter(video => isAdVideo(video, options))
    .map((video): JunkFileItem => {
      const hasAdKeyword = AD_KEYWORD_RE.test(video.name)
      const sizeMB = (video.size / (1024 * 1024)).toFixed(1)
      const reason = hasAdKeyword
        ? '文件名含推广/广告关键词'
        : `疑似广告短视频 (${video.duration}s, ${sizeMB}MB)`

      return {
        fid: video.fid,
        cid: video.cid,
        pickCode: video.pickCode,
        name: video.name,
        size: video.size,
        duration: video.duration,
        mtime: video.mtime,
        suffix: extractExtension(video.name),
        category: 'adVideo',
        reason,
        isVideo: true,
      }
    })
}
