import type { FrameData } from '@/utils/clipper/DecoderFlow'
import { M3U8ClipperNew } from '@/utils/clipper/m3u8Clipper'
import { drive115 } from '@/utils/drive115Instance'
import { appLogger } from '@/utils/logger'

const logger = appLogger.sub('VideoFrameCover')

export const COVER_FRAME_SECONDS_STORAGE_KEY = '115Master_library_cover_frame_seconds_v1'
export const DEFAULT_COVER_FRAME_SECONDS = 300

export interface VideoFrameCaptureResult {
  blob: Blob
  actualSeconds: number
  durationSeconds: number
  clamped: boolean
  fallbackThumb?: boolean
}

export interface VideoFrameBurstItem {
  time: number
  blob: Blob
}

/** 读取用户自定义的默认截图时间（秒），默认 300 秒（5 分钟） */
export function loadDefaultCoverFrameSeconds(): number {
  try {
    const raw = localStorage.getItem(COVER_FRAME_SECONDS_STORAGE_KEY)
    const parsed = raw ? Number(raw) : Number.NaN
    if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 86400)
      return Math.floor(parsed)
  }
  catch {
    // 忽略读取异常
  }
  return DEFAULT_COVER_FRAME_SECONDS
}

/** 保存默认截图时间（秒） */
export function saveDefaultCoverFrameSeconds(seconds: number): void {
  if (!Number.isFinite(seconds) || seconds < 1)
    return
  try {
    localStorage.setItem(COVER_FRAME_SECONDS_STORAGE_KEY, String(Math.floor(seconds)))
  }
  catch {
    // 忽略写入异常
  }
}

/** 解析时间输入（支持 HH:MM:SS、MM:SS、5m30s、纯秒数） */
export function parseTimestampInput(raw: string): number | null {
  const trimmed = raw.trim().toLowerCase()
  if (!trimmed)
    return null

  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const sec = Math.floor(Number(trimmed))
    return sec >= 0 ? sec : null
  }

  const colonParts = trimmed.split(':').map(part => part.trim())
  if (colonParts.length === 2 || colonParts.length === 3) {
    const nums = colonParts.map(Number)
    if (nums.every(n => Number.isFinite(n) && n >= 0)) {
      if (nums.length === 2)
        return Math.floor(nums[0]! * 60 + nums[1]!)
      return Math.floor(nums[0]! * 3600 + nums[1]! * 60 + nums[2]!)
    }
  }

  const unitMatch = trimmed.match(/^(?:(\d+)h)?\s*(?:(\d+)m\s*)?(?:(\d+)s?)?$/)
  if (unitMatch && (unitMatch[1] || unitMatch[2] || unitMatch[3])) {
    const hours = Number(unitMatch[1] ?? 0)
    const minutes = Number(unitMatch[2] ?? 0)
    const seconds = Number(unitMatch[3] ?? 0)
    return hours * 3600 + minutes * 60 + seconds
  }

  return null
}

/** 格式化秒数为 MM:SS 或 HH:MM:SS */
export function formatTimestampSeconds(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds))
  const h = Math.floor(safe / 3600)
  const m = Math.floor((safe % 3600) / 60)
  const s = safe % 60
  if (h > 0)
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

/** 校验并钳制目标时间，短片超出总时长时自动回退至 25% 进度 */
export function resolveSafeFrameTimestamp(
  requestedSeconds: number,
  durationSeconds?: number,
): { time: number, clamped: boolean } {
  const base = Math.max(1, Math.floor(requestedSeconds))
  if (!durationSeconds || !Number.isFinite(durationSeconds) || durationSeconds <= 0)
    return { time: base, clamped: false }

  const maxSafe = Math.max(1, Math.floor(durationSeconds - 2))
  if (base >= durationSeconds) {
    const fallback = Math.min(maxSafe, Math.max(1, Math.floor(durationSeconds * 0.25)))
    return { time: fallback, clamped: true }
  }
  return { time: base, clamped: false }
}

function selectPreferredM3u8Url(items: Array<{ quality: number, url: string }>): string | null {
  if (items.length === 0)
    return null
  const preferred = items.find(item => item.quality === 1080)
    ?? items.find(item => item.quality === 720)
    ?? items[0]
  return preferred?.url ?? null
}

async function encodeFrameToBlob(frame: FrameData): Promise<Blob> {
  const vf = frame.videoFrame
  const width = vf.displayWidth || vf.codedWidth || 1280
  const height = vf.displayHeight || vf.codedHeight || 720

  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, width)
  canvas.height = Math.max(1, height)
  const ctx = canvas.getContext('2d')
  if (!ctx)
    throw new Error('无法创建画布上下文以导出视频帧')

  ctx.drawImage(vf, 0, 0, canvas.width, canvas.height)

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob)
          resolve(blob)
        else
          reject(new Error('导出视频截图失败'))
      },
      'image/jpeg',
      0.92,
    )
  })
}

async function fetchFallbackThumbBlob(pickCode: string, signal?: AbortSignal): Promise<Blob | null> {
  try {
    const res = await drive115.video.getFilesVideo({ pickcode: pickCode, share_id: '0', local: '1' })
    const thumbUrl = res.thumb_url?.trim()
    if (!thumbUrl)
      return null
    const resp = await fetch(thumbUrl, { signal, credentials: 'include' })
    if (!resp.ok)
      return null
    const blob = await resp.blob()
    return blob.size > 0 ? blob : null
  }
  catch {
    return null
  }
}

/** 抓取影片指定时间点的高清帧作为封面（优先走 HLS 分片零全量下载） */
export async function captureVideoFrameCover(
  pickCode: string,
  targetSeconds: number,
  options: { signal?: AbortSignal } = {},
): Promise<VideoFrameCaptureResult> {
  if (!pickCode)
    throw new Error('缺少影片 pickCode，无法截取封面')
  if (options.signal?.aborted)
    throw options.signal.reason ?? new DOMException('已取消', 'AbortError')

  let clipper: M3U8ClipperNew | undefined
  try {
    const m3u8List = await drive115.video.getM3u8(pickCode)
    const m3u8Url = selectPreferredM3u8Url(m3u8List)
    if (!m3u8Url)
      throw new Error('NO_M3U8')

    clipper = new M3U8ClipperNew({
      url: m3u8Url,
      fetchOptions: { credentials: 'include' },
    })
    await clipper.open()
    if (options.signal?.aborted)
      throw options.signal.reason ?? new DOMException('已取消', 'AbortError')

    const durationSeconds = Number(clipper.hlsIo.duration || 0)
    const { time: safeSeconds, clamped } = resolveSafeFrameTimestamp(targetSeconds, durationSeconds)
    const frame = await clipper.seek(safeSeconds, true)
    if (!frame)
      throw new Error('未能解码到目标时间点画面，请尝试调整时间')

    try {
      const blob = await encodeFrameToBlob(frame)
      return {
        blob,
        actualSeconds: safeSeconds,
        durationSeconds,
        clamped,
      }
    }
    finally {
      frame.videoFrame.close()
    }
  }
  catch (error) {
    if (options.signal?.aborted)
      throw error

    const thumbBlob = await fetchFallbackThumbBlob(pickCode, options.signal)
    if (thumbBlob) {
      return {
        blob: thumbBlob,
        actualSeconds: Math.max(0, Math.floor(targetSeconds)),
        durationSeconds: 0,
        clamped: false,
        fallbackThumb: true,
      }
    }
    logger.warn('抓取影片封面帧失败', pickCode, error)
    throw new Error('该影片尚未完成 115 云端转码，暂无法直接抽帧，请改用本地上传')
  }
  finally {
    clipper?.destroy()
  }
}

/** 单次打开 M3U8 连续抽取多个时间点候选帧 */
export async function captureVideoFrameBurst(
  pickCode: string,
  timestamps: number[] = [60, 180, 300, 600, 900],
  options: { signal?: AbortSignal } = {},
): Promise<{ items: VideoFrameBurstItem[], durationSeconds: number }> {
  if (!pickCode)
    throw new Error('缺少影片 pickCode，无法截取封面')

  const m3u8List = await drive115.video.getM3u8(pickCode)
  const m3u8Url = selectPreferredM3u8Url(m3u8List)
  if (!m3u8Url)
    throw new Error('该影片尚未完成 115 云端转码，暂无法批量抽帧')

  const clipper = new M3U8ClipperNew({
    url: m3u8Url,
    fetchOptions: { credentials: 'include' },
  })

  try {
    await clipper.open()
    const durationSeconds = Number(clipper.hlsIo.duration || 0)
    const effectiveTimes = durationSeconds > 0 && durationSeconds < 900
      ? [0.1, 0.25, 0.45, 0.65, 0.8].map(ratio => Math.max(1, Math.floor(durationSeconds * ratio)))
      : timestamps
    const uniqueTimes = Array.from(new Set(
      effectiveTimes.map(t => resolveSafeFrameTimestamp(t, durationSeconds).time),
    ))

    const items: VideoFrameBurstItem[] = []
    for (const time of uniqueTimes) {
      if (options.signal?.aborted)
        break
      try {
        const frame = await clipper.seek(time, true)
        if (!frame)
          continue
        try {
          const blob = await encodeFrameToBlob(frame)
          items.push({ time, blob })
        }
        finally {
          frame.videoFrame.close()
        }
      }
      catch {
        // 单点失败忽略，继续下一个时间点
      }
    }

    if (items.length === 0)
      throw new Error('未成功抽取到任何可用视频帧，请尝试其他时间点')

    return { items, durationSeconds }
  }
  finally {
    clipper.destroy()
  }
}
