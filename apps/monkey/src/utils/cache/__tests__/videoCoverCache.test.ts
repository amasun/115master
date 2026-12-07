import { beforeEach, describe, expect, it, vi } from 'vitest'

const entries: Array<[string, { value?: { blob?: Blob }, size?: number }]> = []
const clearMock = vi.fn(async () => {
  entries.length = 0
})

vi.mock('@115master/shared', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@115master/shared')>()
  return {
    ...actual,
    CacheCore: class {
      storage = {
        iterate: vi.fn(async (cb: (val: unknown, key: string) => void) => {
          for (const [key, val] of entries)
            cb(val, key)
        }),
        length: vi.fn(async () => entries.length),
      }

      clear = clearMock
    },
  }
})

const {
  clearVideoCoverHistory,
  inspectVideoCoverCache,
  videoCoverCacheVersion,
} = await import('../videoCoverCache')

describe('videoCoverCache', () => {
  beforeEach(() => {
    entries.length = 0
    clearMock.mockClear()
    videoCoverCacheVersion.value = 0
  })

  it('inspects cached frame count and byte size accurately', async () => {
    entries.push(
      ['sha1_10', { value: { blob: new Blob(['12345']) } }],
      ['sha1_20', { value: { blob: new Blob(['1234567']) } }],
      ['sha1_30', { size: 18 }],
    )

    const stats = await inspectVideoCoverCache()
    expect(stats).toEqual({
      count: 3,
      totalBytes: 30,
    })
  })

  it('clears all cached screenshots, reports reclaimed stats, and bumps version', async () => {
    entries.push(
      ['sha2_10', { value: { blob: new Blob(['abcdef']) } }],
      ['sha2_20', { value: { blob: new Blob(['ghij']) } }],
    )

    const cleared = await clearVideoCoverHistory()
    expect(cleared).toEqual({ count: 2, totalBytes: 10 })
    expect(clearMock).toHaveBeenCalledOnce()
    expect(videoCoverCacheVersion.value).toBe(1)
    expect(await inspectVideoCoverCache()).toEqual({ count: 0, totalBytes: 0 })
  })
})
