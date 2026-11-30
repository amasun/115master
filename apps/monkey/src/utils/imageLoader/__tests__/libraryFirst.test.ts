// @vitest-environment jsdom

import type { ImageLoader } from '@115master/ui'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createLibraryCoverFirstLoader } from '../libraryFirst'

const mocks = vi.hoisted(() => ({
  loadPosterThumbUrl: vi.fn(),
  fetchAndPersistPosterThumb: vi.fn(),
  persistPosterThumb: vi.fn(),
}))

vi.mock('@/utils/mediaIndex/scraperRegistry', () => ({
  loadPosterThumbUrl: mocks.loadPosterThumbUrl,
  fetchAndPersistPosterThumb: mocks.fetchAndPersistPosterThumb,
  persistPosterThumb: mocks.persistPosterThumb,
}))

vi.mock('@/utils/logger', () => {
  const logger: { sub: () => unknown, warn: ReturnType<typeof vi.fn> } = { sub: () => logger, warn: vi.fn() }
  return { appLogger: logger }
})

function fallbackLoader(): ImageLoader & { load: ReturnType<typeof vi.fn> } {
  const load = vi.fn().mockResolvedValue({ src: 'blob:fallback' })
  return { key: 'fallback', load } as unknown as ImageLoader & { load: ReturnType<typeof vi.fn> }
}

describe('createLibraryCoverFirstLoader', () => {
  beforeEach(() => {
    mocks.loadPosterThumbUrl.mockReset()
    mocks.persistPosterThumb.mockReset()
    mocks.persistPosterThumb.mockResolvedValue(new Blob(['x']))
  })

  it('影视库缓存命中时直接返回，不触发兜底加载器', async () => {
    mocks.loadPosterThumbUrl.mockResolvedValue({ url: 'blob:library', dispose: vi.fn() })
    const fallback = fallbackLoader()
    const loader = createLibraryCoverFirstLoader({
      avNumber: 'ABP-123',
      fallbacks: [{ url: 'https://example.com/cover.jpg', referer: 'https://javbus.example' }],
      fallbackLoader: fallback,
    })

    const resource = await loader.load('https://example.com/cover.jpg', new AbortController().signal)

    expect(resource.src).toBe('blob:library')
    expect(mocks.loadPosterThumbUrl).toHaveBeenCalledWith(
      'jav:ABP123',
      [{ url: 'https://example.com/cover.jpg', referer: 'https://javbus.example' }],
      expect.any(AbortSignal),
    )
    expect(fallback.load).not.toHaveBeenCalled()
  })

  it('未命中时回退兜底加载器', async () => {
    mocks.loadPosterThumbUrl.mockResolvedValue(null)
    const fallback = fallbackLoader()
    const loader = createLibraryCoverFirstLoader({
      avNumber: 'ABP-123',
      fallbacks: [{ url: 'https://example.com/cover.jpg' }],
      fallbackLoader: fallback,
    })

    const resource = await loader.load('https://example.com/cover.jpg', new AbortController().signal)

    expect(resource.src).toBe('blob:fallback')
    expect(fallback.load).toHaveBeenCalledTimes(1)
  })

  it('兜底加载成功后异步回写影视库缓存', async () => {
    mocks.loadPosterThumbUrl.mockResolvedValue(null)
    const blob = new Blob(['img'])
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ blob: () => Promise.resolve(blob) }))
    const fallback = fallbackLoader()
    const loader = createLibraryCoverFirstLoader({
      avNumber: 'ABP-123',
      fallbacks: [],
      fallbackLoader: fallback,
    })

    await loader.load('https://example.com/cover.jpg', new AbortController().signal)
    await vi.waitFor(() => {
      expect(mocks.persistPosterThumb).toHaveBeenCalledWith('jav:ABP123', blob)
    })
  })

  it('库缓存抛错时回退兜底加载器；取消则向上传播', async () => {
    const abort = new AbortController()
    mocks.loadPosterThumbUrl.mockRejectedValueOnce(new Error('网络失败'))
    const fallback = fallbackLoader()
    const loader = createLibraryCoverFirstLoader({
      avNumber: 'ABP-123',
      fallbacks: [],
      fallbackLoader: fallback,
    })
    await expect(loader.load('x', abort.signal)).resolves.toEqual({ src: 'blob:fallback' })

    const domAbort = new AbortController()
    domAbort.abort()
    mocks.loadPosterThumbUrl.mockRejectedValueOnce(domAbort.signal.reason)
    await expect(loader.load('x', domAbort.signal)).rejects.toThrow()
    expect(fallback.load).toHaveBeenCalledTimes(1)
  })

  it('番号为空时直接走兜底加载器', async () => {
    const fallback = fallbackLoader()
    const loader = createLibraryCoverFirstLoader({
      avNumber: '   ',
      fallbacks: [],
      fallbackLoader: fallback,
    })
    await expect(loader.load('x', new AbortController().signal)).resolves.toEqual({ src: 'blob:fallback' })
    expect(mocks.loadPosterThumbUrl).not.toHaveBeenCalled()
  })
})
