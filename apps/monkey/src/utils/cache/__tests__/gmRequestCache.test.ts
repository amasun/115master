import type { GMRequestCacheItem } from '../gmRequestCache'
import { describe, expect, it } from 'vitest'
import { GMRequestCache } from '../gmRequestCache'

describe('gMRequestCache', () => {
  it('includes ArrayBuffer byteLength in quota size estimation', () => {
    const cache = new GMRequestCache('test-gm-request-cache')
    const core = cache.getCacheCore() as unknown as {
      estimateSize: (value: GMRequestCacheItem, key: string) => number | undefined
    }
    const payload = new Uint8Array(4096).buffer
    const item: GMRequestCacheItem = {
      url: 'https://example.com/image.jpg',
      timestamp: Date.now(),
      serializedResponse: {
        body: payload,
        status: 200,
        statusText: 'OK',
        headers: { 'content-type': 'image/jpeg' },
        url: 'https://example.com/image.jpg',
        type: 'basic',
        redirected: false,
        bodyUsed: false,
      },
    }

    const estimated = core.estimateSize(item, 'GET:https://example.com/image.jpg')
    expect(estimated).toBeGreaterThanOrEqual(4096)
  })
})
