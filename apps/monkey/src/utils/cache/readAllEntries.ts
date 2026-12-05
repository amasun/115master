import type { CacheCore, CacheValue } from '@115master/shared'

/**
 * 批量读取 CacheCore 全部条目；若实例未实现 getAllEntries（如测试 mock），回退到 storage.iterate
 */
export async function readAllCacheEntries<T>(
  cache: Pick<CacheCore<T>, 'storage'> & Partial<Pick<CacheCore<T>, 'getAllEntries'>>,
): Promise<Array<[string, CacheValue<T>]>> {
  if (typeof cache.getAllEntries === 'function')
    return cache.getAllEntries()

  const entries: Array<[string, CacheValue<T>]> = []
  await cache.storage.iterate<CacheValue<T>, void>((entry: CacheValue<T> | null | undefined, key: string) => {
    if (entry !== undefined && entry !== null)
      entries.push([key, entry])
  })
  return entries
}
