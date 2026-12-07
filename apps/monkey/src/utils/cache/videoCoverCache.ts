import type { VideoCoverRaw } from '@/hooks/useVideoCover'
import { CacheCore } from '@115master/shared'
import { shallowRef } from 'vue'
import { appLogger } from '@/utils/logger'
import { STORE_NAME } from './const'

type VideoCoverCacheValue = VideoCoverRaw

export interface VideoCoverCacheStats {
  count: number
  totalBytes: number
}

const VIDEO_COVER_CACHE_KEY = 'video_cover_cache_v1'
class VideoCoverCache extends CacheCore<VideoCoverCacheValue> {
  constructor() {
    super({
      name: STORE_NAME,
      storeName: VIDEO_COVER_CACHE_KEY,
      logger: appLogger.sub('VideoCoverCache'),
    })
  }
}

export const videoCoverCache = new VideoCoverCache()
export const videoCoverCacheVersion = shallowRef(0)

/**
 * 统计本地视频分段截图缓存数量与占用体积
 */
export async function inspectVideoCoverCache(): Promise<VideoCoverCacheStats> {
  let count = 0
  let totalBytes = 0

  await videoCoverCache.storage.iterate((entry: { value?: { blob?: Blob }, size?: number } | undefined) => {
    if (!entry)
      return
    count += 1
    if (entry.value?.blob instanceof Blob)
      totalBytes += entry.value.blob.size
    else if (typeof entry.size === 'number' && Number.isFinite(entry.size) && entry.size > 0)
      totalBytes += entry.size
  })

  return { count, totalBytes }
}

/**
 * 一键清空本地视频分段截图历史缓存并通知视图刷新
 */
export async function clearVideoCoverHistory(): Promise<VideoCoverCacheStats> {
  let stats: VideoCoverCacheStats
  try {
    stats = await inspectVideoCoverCache()
  }
  catch {
    const count = await videoCoverCache.storage.length().catch(() => 0)
    stats = { count, totalBytes: 0 }
  }

  await videoCoverCache.clear()
  videoCoverCacheVersion.value += 1
  return stats
}
