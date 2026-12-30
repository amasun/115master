import type { UnifiedMediaMeta } from '../types'
import type { JavInfo } from '@/utils/jav/jav'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  compressMock,
  getCustomCoverMock,
  gmGetMock,
  iterateJavCacheMock,
  posterCacheGetMock,
} = vi.hoisted(() => ({
  compressMock: vi.fn(),
  getCustomCoverMock: vi.fn(),
  gmGetMock: vi.fn(),
  iterateJavCacheMock: vi.fn(),
  posterCacheGetMock: vi.fn(),
}))

vi.mock('@115master/utils', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@115master/utils')>()
  return {
    ...actual,
    image: {
      ...actual.image,
      compress: compressMock,
    },
  }
})

vi.mock('@/utils/logger', () => {
  const logger = {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    sub: () => logger,
  }
  return { appLogger: logger }
})

vi.mock('@/utils/request/gmRequest', () => ({
  GMRequest: class {
    get = gmGetMock
  },
}))

vi.mock('@/utils/cache/javCache', () => ({
  javCache: {
    get: vi.fn(),
    set: vi.fn(),
    storage: {
      iterate: iterateJavCacheMock,
    },
  },
}))

vi.mock('@/utils/cache/performerFaceCache', () => ({
  performerFaceCache: {
    getByName: vi.fn().mockResolvedValue(null),
  },
}))

vi.mock('@/utils/actressFaceDB', () => ({
  actressFaceDB: {
    findActressAll: vi.fn().mockResolvedValue([]),
  },
}))

vi.mock('../actorProfileFetcher', () => ({
  actorProfileCache: { get: vi.fn().mockResolvedValue(null) },
  fetchActorProfile: vi.fn().mockResolvedValue(null),
}))

vi.mock('../cinemaScraper', () => ({
  searchTmdbPersonAvatars: vi.fn().mockResolvedValue([]),
}))

vi.mock('../videoIndexStore', () => ({
  getCustomCover: getCustomCoverMock,
  posterThumbCache: { get: posterCacheGetMock, set: vi.fn() },
  scrapeMissCache: { get: vi.fn(), set: vi.fn(), remove: vi.fn() },
  requestPersistentStorage: vi.fn(),
}))

const { JAV_SOURCE } = await import('@/utils/jav/jav')
const {
  collectLocalAvatarCandidates,
  collectLocalCoverCandidates,
  compressCustomAvatar,
  compressCustomCover,
  MAX_UPLOAD_IMAGE_BYTES,
  probeRemoteAvatarCandidates,
  searchAvatarCandidatesByKeyword,
  validateUploadImageFile,
} = await import('../mediaPicker')
const { loadPosterThumbUrl } = await import('../scraperRegistry')

describe('mediaPicker', () => {
  beforeEach(() => {
    compressMock.mockReset()
    getCustomCoverMock.mockReset().mockResolvedValue(null)
    gmGetMock.mockReset()
    iterateJavCacheMock.mockReset()
    posterCacheGetMock.mockReset().mockResolvedValue(null)
  })

  it('校验上传图片的文件类型与体积上限', () => {
    expect(validateUploadImageFile({ type: 'application/pdf', size: 1024 })).toContain('图片')
    expect(validateUploadImageFile({ type: 'image/png', size: 0 })).toContain('为空')
    expect(validateUploadImageFile({ type: 'image/png', size: MAX_UPLOAD_IMAGE_BYTES + 1 })).toContain('20MB')
    expect(validateUploadImageFile({ type: 'image/jpeg', size: 2048 })).toBeNull()
  })

  it('压缩自定义封面为 480px 与 1440px 双档 WebP，头像为 400px WebP', async () => {
    const thumb = new Blob(['thumb'], { type: 'image/webp' })
    const full = new Blob(['full'], { type: 'image/webp' })
    const avatar = new Blob(['avatar'], { type: 'image/webp' })
    compressMock
      .mockResolvedValueOnce(thumb)
      .mockResolvedValueOnce(full)
      .mockResolvedValueOnce(avatar)

    const src = new Blob(['raw'], { type: 'image/png' })
    const coverResult = await compressCustomCover(src)
    expect(coverResult).toEqual({ thumbBlob: thumb, fullBlob: full })
    expect(compressMock).toHaveBeenNthCalledWith(1, src, {
      maxWidth: 480,
      maxHeight: 480,
      quality: 0.75,
      type: 'image/webp',
    })
    expect(compressMock).toHaveBeenNthCalledWith(2, src, {
      maxWidth: 1440,
      maxHeight: 1440,
      quality: 0.82,
      type: 'image/webp',
    })

    const avatarResult = await compressCustomAvatar(src)
    expect(avatarResult).toBe(avatar)
    expect(compressMock).toHaveBeenNthCalledWith(3, src, {
      maxWidth: 400,
      maxHeight: 400,
      quality: 0.88,
      type: 'image/webp',
    })
  })

  it('汇总当前元数据与 javCache 多源封面并按 URL 去重', async () => {
    const meta: UnifiedMediaMeta = {
      mediaKey: 'jav:SSIS001',
      kind: 'jav',
      externalId: 'SSIS-001',
      title: '测试影片',
      coverUrl: 'https://img.example/main.jpg',
      posterUrl: 'https://img.example/poster.jpg',
      coverFallbacks: [{ url: 'https://img.example/backup.jpg' }],
      directors: [],
      actors: [],
      genres: [],
      source: 'JavLibrary',
      detailUrl: 'https://javlibrary.example/v/1',
      updatedAt: 1,
    }

    const javBusEntry: JavInfo = {
      source: JAV_SOURCE.JAVBUS,
      baseUrl: 'https://javbus.example',
      detailUrl: 'https://javbus.example/SSIS-001',
      searchUrl: '',
      avNumber: 'SSIS-001',
      cover: { url: 'https://img.example/main.jpg' },
      coverSingle: { url: 'https://javbus.example/single.jpg' },
    }

    iterateJavCacheMock.mockImplementation(async (callback: (entry: unknown) => void) => {
      callback({ value: javBusEntry })
    })

    const list = await collectLocalCoverCandidates('SSIS-001', meta)
    expect(list.map(item => item.url)).toEqual([
      'https://img.example/main.jpg',
      'https://img.example/poster.jpg',
      'https://img.example/backup.jpg',
      'https://javbus.example/single.jpg',
    ])
  })

  it('loadPosterThumbUrl 命中自定义封面时直接返回本地 Blob 不请求远端', async () => {
    const createObjectURL = vi.fn().mockReturnValue('blob:custom-cover')
    const revokeObjectURL = vi.fn()
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL })

    const customBlob = new Blob(['custom-webp'], { type: 'image/webp' })
    getCustomCoverMock.mockResolvedValue({
      kind: 'cover',
      mediaKey: 'jav:SSIS001',
      thumbBlob: customBlob,
      fullBlob: customBlob,
      sourceLabel: '本地上传',
      updatedAt: 100,
    })

    const resource = await loadPosterThumbUrl(
      'jav:SSIS001',
      [{ url: 'https://img.example/remote.jpg' }],
      new AbortController().signal,
    )

    expect(resource?.url).toBe('blob:custom-cover')
    expect(posterCacheGetMock).not.toHaveBeenCalled()
    expect(gmGetMock).not.toHaveBeenCalled()
    resource?.dispose()
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:custom-cover')

    vi.unstubAllGlobals()
  })

  it('searchAvatarCandidatesByKeyword 合并本地与在线头像候选并按 existingUrls 去重', async () => {
    const { actressFaceDB } = await import('@/utils/actressFaceDB')
    const { fetchActorProfile } = await import('../actorProfileFetcher')

    vi.mocked(actressFaceDB.findActressAll).mockResolvedValueOnce([
      { folder: '1pon', url: 'https://img.example/local.jpg' } as never,
      { folder: '2pon', url: 'https://img.example/existing.jpg' } as never,
    ])
    vi.mocked(fetchActorProfile).mockResolvedValueOnce({
      name: '三上悠亜',
      avatarUrl: 'https://img.example/remote.jpg',
      profileUrl: 'https://javbus.example/star/1',
    } as never)

    const results = await searchAvatarCandidatesByKeyword(
      '三上悠亜',
      new Map(),
      new Set(['https://img.example/existing.jpg']),
    )

    expect(results.map(item => [item.url, item.sourceLabel])).toEqual([
      ['https://img.example/local.jpg', '搜索「三上悠亜」· gfriends · 1pon'],
      ['https://img.example/remote.jpg', '搜索「三上悠亜」· JavBus · 在线'],
    ])
  })

  it('院线影视演员头像候选与远程探测彻底隔离 AV 女优库，仅使用院线与 TMDB 资源', async () => {
    const { actressFaceDB } = await import('@/utils/actressFaceDB')
    const { actorProfileCache, fetchActorProfile } = await import('../actorProfileFetcher')
    const { performerFaceCache } = await import('@/utils/cache/performerFaceCache')
    const { searchTmdbPersonAvatars } = await import('../cinemaScraper')

    vi.mocked(actressFaceDB.findActressAll).mockClear()
    vi.mocked(actorProfileCache.get).mockClear()
    vi.mocked(performerFaceCache.getByName).mockClear()
    vi.mocked(fetchActorProfile).mockClear()

    const metaMap = new Map<string, UnifiedMediaMeta>([
      [
        'jav:AV001',
        {
          mediaKey: 'jav:AV001',
          kind: 'jav',
          externalId: 'AV-001',
          title: '番号作品',
          directors: [],
          actors: [{ name: '长泽雅美', avatarUrl: 'https://jav.example/nagasawa.jpg' }],
          genres: [],
          source: 'JavBus',
          updatedAt: 1,
        },
      ],
      [
        'movie:海街日记:2015',
        {
          mediaKey: 'movie:海街日记:2015',
          kind: 'movie',
          externalId: 'tmdb:300',
          title: '海街日记',
          directors: [],
          actors: [{ name: '长泽雅美', avatarUrl: 'https://tmdb.example/nagasawa.jpg' }],
          genres: [],
          source: 'TMDB',
          updatedAt: 2,
        },
      ],
    ])

    const local = await collectLocalAvatarCandidates(
      { key: 'cinema:长泽雅美', name: '长泽雅美', scope: 'cinema' },
      metaMap,
    )

    expect(actressFaceDB.findActressAll).not.toHaveBeenCalled()
    expect(actorProfileCache.get).not.toHaveBeenCalled()
    expect(performerFaceCache.getByName).not.toHaveBeenCalled()
    expect(local.map(item => item.url)).toEqual(['https://tmdb.example/nagasawa.jpg'])

    vi.mocked(searchTmdbPersonAvatars).mockResolvedValueOnce([
      { name: '长泽雅美', url: 'https://tmdb.example/person-1.jpg', knownForDepartment: 'Acting' },
    ])

    const remote = await probeRemoteAvatarCandidates(
      { name: '长泽雅美', scope: 'cinema' },
      new Set(),
    )

    expect(fetchActorProfile).not.toHaveBeenCalled()
    expect(searchTmdbPersonAvatars).toHaveBeenCalledWith('长泽雅美')
    expect(remote.map(item => [item.url, item.sourceLabel])).toEqual([
      ['https://tmdb.example/person-1.jpg', 'TMDB · 长泽雅美 (Acting)'],
    ])
  })
})
