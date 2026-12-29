// @vitest-environment jsdom
import type { ActorFacetStat, LibraryFilterState } from '@/utils/mediaIndex'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, reactive, ref, shallowRef } from 'vue'
import { buildLibraryIndex } from '@/utils/mediaIndex/libraryAggregator'
import { createLibraryActorAndNotes } from '../createLibraryActorAndNotes'

const {
  mockInitDb,
  mockHasData,
  mockFindActress,
  mockReadAllCacheEntries,
  mockFetchCandidateBlob,
} = vi.hoisted(() => ({
  mockInitDb: vi.fn(async () => {}),
  mockHasData: vi.fn(() => true),
  mockFindActress: vi.fn(async (_name: string) => undefined as { url: string } | undefined),
  mockReadAllCacheEntries: vi.fn(async () => []),
  mockFetchCandidateBlob: vi.fn(async () => new Blob(['img'], { type: 'image/webp' })),
}))

vi.mock('@/utils/actressFaceDB', () => ({
  actressFaceDB: {
    init: mockInitDb,
    hasData: mockHasData,
    findActress: mockFindActress,
  },
}))

vi.mock('@/utils/cache/readAllEntries', () => ({
  readAllCacheEntries: mockReadAllCacheEntries,
}))

vi.mock('@/utils/mediaIndex', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/mediaIndex')>()
  return {
    ...actual,
    fetchCandidateBlob: mockFetchCandidateBlob,
  }
})

function makeActorStat(name: string, aliases: string[] = [], avatarUrl?: string): ActorFacetStat {
  return {
    key: name.toLowerCase(),
    name,
    aliases,
    count: 1,
    scrapedCount: 1,
    markedCount: 0,
    totalSize: 1000,
    latestMtime: 1000,
    ...(avatarUrl ? { avatarUrl } : {}),
  }
}

function createHarness() {
  const filter = reactive<LibraryFilterState>({
    view: 'all',
    keyword: '',
    scrapeStatus: 'all',
    onlyStarred: false,
    onlyMarked: false,
    sortBy: 'mtime',
    sortAsc: false,
  })
  const baseIndex = buildLibraryIndex([])
  const libraryIndex = shallowRef(baseIndex)
  const actorAvatars = shallowRef<Record<string, string>>({})
  const customAvatarUrls = shallowRef<Record<string, string>>({})
  const checkedAvatarActors = new Set<string>()
  const favoriteActorKeys = ref<string[]>([])

  const api = createLibraryActorAndNotes({
    libraryIndex,
    filter,
    customActorMerges: ref([]),
    hiddenActorKeys: ref([]),
    hiddenActorKeySet: computed(() => new Set<string>()),
    favoriteActorKeys,
    favoriteActorKeySet: computed(() => new Set(favoriteActorKeys.value)),
    actorNotes: ref({}),
    mediaNotes: ref({}),
    actorAvatars,
    customCoverKeys: shallowRef(new Set<string>()),
    customCoverVersions: shallowRef({}),
    customAvatarUrls,
    imagePickerTarget: shallowRef(null),
    checkedAvatarActors,
    rebuildIndexOnly: vi.fn(),
    logger: { warn: vi.fn() },
  })

  return {
    api,
    libraryIndex,
    actorAvatars,
    customAvatarUrls,
    checkedAvatarActors,
    favoriteActorKeys,
  }
}

describe('createLibraryActorAndNotes', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockHasData.mockReturnValue(true)
    mockFindActress.mockResolvedValue(undefined)
    mockReadAllCacheEntries.mockResolvedValue([])
  })

  it('按优先级去重返回多个候选头像 URL，且 cinema 作用域与 AV 隔离', () => {
    const { api, actorAvatars, customAvatarUrls } = createHarness()
    customAvatarUrls.value = {
      '三上悠亚': 'blob:custom-jav',
      'cinema:新垣结衣': 'blob:custom-cinema',
    }
    actorAvatars.value = {
      三上悠亚: 'https://gfriends.example/mikami.jpg',
      鬼头桃菜: 'https://javbus.example/kito.jpg',
      新垣结衣: 'https://gfriends.example/wrong-av.jpg',
    }

    expect(
      api.getActorAvatarCandidates({
        key: '三上悠亚',
        name: '三上悠亚',
        aliases: ['鬼头桃菜'],
        avatarUrl: 'https://meta.example/mikami-fallback.jpg',
      }),
    ).toEqual([
      'blob:custom-jav',
      'https://gfriends.example/mikami.jpg',
      'https://javbus.example/kito.jpg',
      'https://meta.example/mikami-fallback.jpg',
    ])

    expect(
      api.getActorAvatarCandidates({
        name: '新垣结衣',
        avatarUrl: 'https://tmdb.example/gakki.jpg',
        scope: 'cinema',
      }),
    ).toEqual([
      'blob:custom-cinema',
      'https://tmdb.example/gakki.jpg',
    ])
  })

  it('头像库尚未就绪（hasData === false）时不将演员写入 checkedAvatarActors，避免永久锁死', async () => {
    mockHasData.mockReturnValue(false)
    const { api, checkedAvatarActors } = createHarness()

    await api.matchActorAvatars([makeActorStat('河北彩花')])
    await api.matchSpecificActorAvatars(['明里紬'])

    expect(checkedAvatarActors.has('河北彩花')).toBe(false)
    expect(checkedAvatarActors.has('明里紬')).toBe(false)
    expect(mockFindActress).not.toHaveBeenCalled()
  })

  it('matchActorAvatars 并发运行期间新增演员会触发补跑，不丢失匹配', async () => {
    let releaseFirstInit!: () => void
    const firstInitPromise = new Promise<void>((resolve) => {
      releaseFirstInit = resolve
    })
    mockInitDb.mockImplementationOnce(() => firstInitPromise)
    mockFindActress.mockImplementation(async (name: string) => ({
      url: `https://img.example/${name}.jpg`,
    }))

    const { api, libraryIndex, actorAvatars } = createHarness()
    const stat1 = makeActorStat('河北彩花')
    const stat2 = makeActorStat('桃乃木香奈')
    libraryIndex.value = { ...libraryIndex.value, actorStats: [stat1] }

    const firstRun = api.matchActorAvatars([stat1])
    // 在第一次扫描仍在进行时，索引更新新增了 stat2 并再次触发匹配
    libraryIndex.value = { ...libraryIndex.value, actorStats: [stat1, stat2] }
    await api.matchActorAvatars([stat1, stat2])

    releaseFirstInit()
    await firstRun
    // 等待 finally 中的异步补跑完成
    await new Promise(resolve => setTimeout(resolve, 20))

    expect(actorAvatars.value['河北彩花']).toBe('https://img.example/河北彩花.jpg')
    expect(actorAvatars.value['桃乃木香奈']).toBe('https://img.example/桃乃木香奈.jpg')
  })

  it('reorderFavoriteActors 按拖拽目标重排收藏演员顺序并忽略无效输入', () => {
    const { api, favoriteActorKeys } = createHarness()
    favoriteActorKeys.value = ['actor-a', 'actor-b', 'actor-c']

    expect(api.reorderFavoriteActors('actor-c', 'actor-a')).toBe(true)
    expect(favoriteActorKeys.value).toEqual(['actor-c', 'actor-a', 'actor-b'])

    expect(api.reorderFavoriteActors('actor-a', 'actor-a')).toBe(false)
    expect(api.reorderFavoriteActors('missing', 'actor-a')).toBe(false)
    expect(favoriteActorKeys.value).toEqual(['actor-c', 'actor-a', 'actor-b'])
  })
})
