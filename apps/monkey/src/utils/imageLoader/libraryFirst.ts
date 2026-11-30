import type { ImageLoader, ImageResource } from '@115master/ui'
import type { GMImageCandidate } from './gm'
import { normalizeAvNumber } from '@/utils/jav/jav'
import { appLogger } from '@/utils/logger'
import { loadPosterThumbUrl, persistPosterThumb } from '@/utils/mediaIndex/scraperRegistry'

const logger = appLogger.sub('LibraryFirstLoader')

export interface LibraryFirstLoaderOptions {
  /** 番号（用于定位影视库缓存 mediaKey） */
  avNumber: string
  /** 远程封面候选（含防盗链 Referer），未命中库缓存时按序抓取并回写库缓存 */
  fallbacks: GMImageCandidate[]
  /** 兜底加载器（影视库路径全部失败时使用，如 FANZA GraphQL 大图） */
  fallbackLoader?: ImageLoader
}

function toImageResource(resource: { url: string, dispose?: () => void }): ImageResource {
  return { src: resource.url, dispose: resource.dispose }
}

/** 兜底加载成功后，尽力将图片回写影视库永久缓存（失败静默，不影响本次展示） */
async function persistFallbackResource(
  mediaKey: string,
  resource: ImageResource,
  signal: AbortSignal,
): Promise<void> {
  try {
    const response = await fetch(resource.src, { signal })
    const blob = await response.blob()
    await persistPosterThumb(mediaKey, blob)
  }
  catch (error) {
    if (!signal.aborted)
      logger.warn('兜底封面回写影视库缓存失败', mediaKey, error)
  }
}

/**
 * 创建「影视库缓存优先」的封面加载器。
 *
 * 优先级：
 * 1. 影视库自定义封面 / 永久海报缩略图缓存（posterThumbCache，key = jav:<normalized>）
 * 2. 按候选列表抓取远程封面 → 压缩后永久回写影视库缓存（115 界面与影视库共享）
 * 3. 原有兜底加载器（FANZA GraphQL 等）
 */
export function createLibraryCoverFirstLoader(
  options: LibraryFirstLoaderOptions,
): ImageLoader {
  const mediaKey = `jav:${normalizeAvNumber(options.avNumber)}`
  const candidates = options.fallbacks.map(item => ({
    url: item.url,
    referer: item.referer,
  }))

  return {
    key: `library-first:${mediaKey}:${options.fallbackLoader?.key ?? 'none'}`,
    async load(url, signal) {
      if (!mediaKey || mediaKey === 'jav:') {
        return options.fallbackLoader
          ? options.fallbackLoader.load(url, signal)
          : Promise.reject(new Error('缺少可用番号与兜底加载器'))
      }

      try {
        const resource = await loadPosterThumbUrl(mediaKey, candidates, signal)
        if (resource) {
          return toImageResource(resource)
        }
        logger.warn('影视库缓存与候选均未取到封面，回退兜底加载器', mediaKey)
      }
      catch (error) {
        // 取消语义必须向上传播
        if (signal.aborted)
          throw error
        logger.warn('影视库封面加载失败，回退兜底加载器', mediaKey, error)
      }

      if (!options.fallbackLoader)
        throw new Error('影视库封面加载失败且无兜底加载器')

      const resource = await options.fallbackLoader.load(url, signal)

      // 兜底成功后同样回写影视库永久缓存，保证下次影视库/原生界面直接命中
      void persistFallbackResource(mediaKey, resource, signal)

      return resource
    },
  }
}
