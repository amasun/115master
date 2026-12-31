import type { Drive115Response } from '../../core/response.ts'
import type { Req, Res } from './index.ts'
import type { DownloadResult, M3u8Item } from './model.ts'
import { Drive115Error, Drive115ErrorCode } from '../../core/error.ts'
import { URL_115 } from '../../share/constant.ts'
import { BaseApiClient } from '../base.ts'
import { QUALITY_CODE_MAP } from './constant.ts'
import { DownloadResultSchema } from './schema.ts'
import { getXUrl } from './url.ts'

function resolveManifestUrl(rawUrl: string, baseUrl: string): string {
  const trimmed = rawUrl.trim()
  if (!trimmed)
    return ''
  try {
    return getXUrl(new URL(trimmed, baseUrl).href)
  }
  catch {
    return getXUrl(trimmed)
  }
}

/** 解析 115 m3u8 主清单，保留清晰度及关联的 #EXT-X-MEDIA 多音轨/字幕轨定义 */
export function parseM3u8MasterManifest(htmlText: string, baseUrl: string): M3u8Item[] {
  const lines = htmlText.split(/\r?\n/)
  const versionLine = lines.find(line => line.trim().startsWith('#EXT-X-VERSION:'))?.trim()

  const mediaLines: Array<{ groupId: string, line: string }> = []
  for (const rawLine of lines) {
    const trimmed = rawLine.trim()
    if (!trimmed.startsWith('#EXT-X-MEDIA:'))
      continue
    const groupId = trimmed.match(/GROUP-ID="([^"]*)"/)?.[1] ?? ''
    if (!groupId)
      continue
    const rewritten = trimmed.replace(/URI="([^"]+)"/, (_full, uri: string) => {
      return `URI="${resolveManifestUrl(uri, baseUrl)}"`
    })
    mediaLines.push({ groupId, line: rewritten })
  }

  const m3u8List: M3u8Item[] = []
  lines.forEach((rawLine, index) => {
    const line = rawLine.trim()
    if (!line.startsWith('#EXT-X-STREAM-INF') || !line.includes('NAME="'))
      return

    const name = line.match(/NAME="([^"]*)"/)?.[1] ?? ''
    const nextLine = lines[index + 1]?.trim() ?? ''
    const streamUrl = resolveManifestUrl(nextLine, baseUrl)
    if (!streamUrl)
      return

    const audioGroupId = line.match(/AUDIO="([^"]*)"/)?.[1]
    const subtitleGroupId = line.match(/SUBTITLES="([^"]*)"/)?.[1]
    const matchedMedia = mediaLines
      .filter(item => item.groupId === audioGroupId || item.groupId === subtitleGroupId)
      .map(item => item.line)

    const masterManifest = matchedMedia.length > 0
      ? [
          '#EXTM3U',
          ...(versionLine ? [versionLine] : []),
          ...matchedMedia,
          line,
          streamUrl,
        ].join('\n')
      : undefined

    m3u8List.push({
      name,
      quality: QUALITY_CODE_MAP[name as unknown as keyof typeof QUALITY_CODE_MAP],
      url: streamUrl,
      ...(masterManifest ? { masterManifest } : {}),
    })
  })

  // 按照 UD HD BD 排序
  m3u8List.sort((a, b) => b.quality - a.quality)
  return m3u8List
}

/**
 * 视频相关 API
 */
export class VideoApiClient extends BaseApiClient {
  /** 获取原文件地址 (普通下载，有限制下载大小) */
  async webApiFilesDownload(pickcode: string): Promise<DownloadResult> {
    const res = await this.handle<Res.FilesDownload>(
      this.fetchRequest.get(
        new URL(`/files/download?pickcode=${pickcode}`, URL_115.WEB_API).href,
      ).then(r => r.json()),
    )

    if (!res.state || !res.file_url) {
      throw new Drive115Error(
        `服务器返回数据格式错误: ${JSON.stringify(res)}`,
        Drive115ErrorCode.DecodeError,
      )
    }

    return {
      url: {
        url: res.file_url,
      },
    }
  }

  /** 获取原文件地址 (Pro 下载，无限制下载大小) */
  async proPostAppChromeDownurl(
    pickcode: string,
  ): Promise<DownloadResult> {
    const { tm, encoded, encodedData: data } = this.proApiEncodeData({ pickcode })

    const res = await this.handle<Res.FilesAppChromeDownurl>(
      this.proApiRequest.post(
        new URL(`/app/chrome/downurl?t=${tm}&c=9999`, URL_115.PRO_API).href,
        {
          body: data,
        },
      ).then(r => r.json()),
    )

    if (!res.state) {
      throw new Drive115Error(`获取下载地址失败: ${JSON.stringify(res)}`, Drive115ErrorCode.Unknown)
    }

    let entries: unknown[]
    try {
      const result = JSON.parse(
        this.crypto115.m115_decode(res.data, encoded.key),
      ) as Record<string, unknown> | null
      if (!result || typeof result !== 'object') {
        throw new Error('Decoded payload is not an object')
      }
      entries = Object.values(result)
    }
    catch (error) {
      const err = new Drive115Error(
        `解码下载地址响应失败: ${error instanceof Error ? error.message : String(error)}`,
        Drive115ErrorCode.DecodeError,
        { cause: error },
      )
      this.deps.onError?.(err)
      throw err
    }
    const parsed = DownloadResultSchema.safeParse(entries[0])
    if (!parsed.success) {
      throw new Drive115Error(
        'Invalid download response',
        Drive115ErrorCode.DecodeError,
        { cause: parsed.error },
      )
    }

    return parsed.data
  }

  /** 获取视频文件信息 */
  async getFilesVideo(params: Req.GetFilesVideo): Promise<Drive115Response<Res.FilesVideo>> {
    return this.handle<Res.FilesVideo>(
      this.fetchRequest.get(
        new URL('/files/video', URL_115.WEB_API).href,
        { params },
      ).then(r => r.json()),
    )
  }

  /** 获取 m3u8 根 url */
  getM3u8Url(pickcode: string): string {
    return new URL(`/api/video/m3u8/${pickcode}.m3u8`, URL_115.NORMAL).href
  }

  /** 解析 m3u8 列表 */
  async getM3u8Info(url: string): Promise<M3u8Item[]> {
    const response = await this.fetchRequest.get(url, {
      headers: {
        'Content-Type': 'application/json',
      },
    })

    const htmlText = await response.text()
    if (!htmlText.startsWith('#')) {
      let res: Res.VideoM3u8 | undefined
      try {
        res = JSON.parse(htmlText) as Res.VideoM3u8
      }
      catch {
        throw new Drive115Error('Not found m3u8 file', Drive115ErrorCode.NotFoundM3u8File)
      }

      await this.handle<Res.VideoM3u8>(Promise.resolve(res))
      if (res && !res.state) {
        throw new Drive115Error(
          res.message || 'Not found m3u8 file',
          Drive115ErrorCode.NotFoundM3u8File,
        )
      }
    }
    return parseM3u8MasterManifest(htmlText, url)
  }

  /** 获取 m3u8 列表 */
  async getM3u8(pickcode: string): Promise<M3u8Item[]> {
    const url = this.getM3u8Url(pickcode)
    return this.getM3u8Info(url)
  }

  /** 获取下载地址 */
  async getFileDownloadUrl(pickcode: string): Promise<DownloadResult> {
    try {
      return await this.proPostAppChromeDownurl(pickcode)
    }
    catch (error) {
      this.deps.logger?.warn('第一种获取下载链接失败', error)
      return await this.webApiFilesDownload(pickcode)
    }
  }
}
