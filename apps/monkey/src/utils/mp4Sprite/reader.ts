import type { IRequest } from '@115master/shared'
import type { Mp4EmbeddedSpriteMeta } from './protocol'
import type { ThumbnailFrame } from '@/components/XPlayer/types'
import { appLogger } from '@/utils/logger'
import { GMRequest } from '@/utils/request/gmRequest'
import {
  MP4_SPRITE_FOOTER_SIZE,
  parseContentRangeTotal,
  parseMp4SpriteBox,
  parseMp4SpriteFooter,
  resolveSpriteTile,
} from './protocol'

const logger = appLogger.sub('Mp4SpriteReader')

export interface Mp4EmbeddedSpriteSession {
  meta: Mp4EmbeddedSpriteMeta
  getFrame: (seekTime: number) => ThumbnailFrame
  destroy: () => void
}

export interface LoadMp4EmbeddedSpriteOptions {
  url: string
  authCookie?: string
  fileSize?: number
  request?: IRequest
  signal?: AbortSignal
}

/**
 * 通过 2 次极小 HTTP Range 请求探测并加载 MP4 末尾内嵌的雪碧图 Box：
 * 1. 读取文件末尾 32 字节 Footer 验证魔数与 Box 长度；
 * 2. 一次性拉取完整 `uuid` Box 并解码为内存 `ImageBitmap`。
 *
 * 任意一步不命中、服务器不支持 206 或发生错误时，静默返回 `null` 以便平滑回退到 HLS 抽帧。
 */
export async function loadMp4EmbeddedSprite(
  options: LoadMp4EmbeddedSpriteOptions,
): Promise<Mp4EmbeddedSpriteSession | null> {
  const { url, authCookie, fileSize, signal } = options
  if (!url || signal?.aborted)
    return null

  const request = options.request ?? new GMRequest()

  try {
    /** 1. 探测文件末尾 32 字节 Footer */
    const tailRange = fileSize && fileSize >= 64
      ? `bytes=${fileSize - MP4_SPRITE_FOOTER_SIZE}-${fileSize - 1}`
      : `bytes=-${MP4_SPRITE_FOOTER_SIZE}`

    const tailRes = await request.get(url, {
      cache: 'no-cache',
      cookie: authCookie,
      headers: {
        'Range': tailRange,
        'User-Agent': navigator.userAgent,
      },
      maxResponseBytes: 64,
      redirect: 'follow',
      responseType: 'arraybuffer',
      signal,
      timeout: 8_000,
      validateResponse: ({ status }) => {
        if (status !== 206)
          throw new Error(`MP4 雪碧图尾部探测返回非 206 状态码: ${status}`)
      },
    })

    if (signal?.aborted)
      return null

    const tailBuf = await tailRes.arrayBuffer()
    const footer = parseMp4SpriteFooter(new Uint8Array(tailBuf))
    if (!footer)
      return null

    const totalSize = parseContentRangeTotal(tailRes.headers.get('content-range')) ?? fileSize
    if (!totalSize || footer.boxSize > totalSize)
      return null

    /** 2. 整块拉取自定义 uuid Box */
    const boxStart = totalSize - footer.boxSize
    const boxEnd = totalSize - 1
    const boxRes = await request.get(url, {
      cache: 'no-cache',
      cookie: authCookie,
      headers: {
        'Range': `bytes=${boxStart}-${boxEnd}`,
        'User-Agent': navigator.userAgent,
      },
      maxResponseBytes: footer.boxSize,
      redirect: 'follow',
      responseType: 'arraybuffer',
      signal,
      timeout: 20_000,
      validateResponse: ({ status }) => {
        if (status !== 206)
          throw new Error(`MP4 雪碧图主体拉取返回非 206 状态码: ${status}`)
      },
    })

    if (signal?.aborted)
      return null

    const boxBuf = await boxRes.arrayBuffer()
    const parsed = parseMp4SpriteBox(new Uint8Array(boxBuf))
    if (!parsed)
      return null

    /** 3. 一次性解码整张雪碧图到 GPU/内存 ImageBitmap */
    const blob = new Blob([parsed.imageBytes], { type: parsed.meta.mime })
    const bitmap = await createImageBitmap(blob)

    if (signal?.aborted) {
      bitmap.close()
      return null
    }

    let destroyed = false
    const { meta } = parsed

    return {
      meta,
      getFrame: (seekTime: number): ThumbnailFrame => {
        if (destroyed)
          return undefined
        const { frameTime, crop } = resolveSpriteTile(meta, seekTime)
        return {
          img: bitmap,
          crop,
          seekTime,
          seekBlurTime: frameTime,
          frameTime,
          consumedTime: 0,
        }
      },
      destroy: () => {
        if (destroyed)
          return
        destroyed = true
        bitmap.close()
      },
    }
  }
  catch (error) {
    if (!signal?.aborted) {
      logger.debug('MP4 内嵌雪碧图探测未命中或已跳过，将回退默认缩略图管线', error)
    }
    return null
  }
}
