import type { MarkerDoc } from '@/utils/markers/types'
import type { IndexedVideo, LibraryFilterState, UnifiedMediaMeta } from '@/utils/mediaIndex'
import type { ActorWorksCacheEntry } from '@/utils/superSearch'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { reactive, ref, shallowRef } from 'vue'
import { createLibrarySync } from '../createLibrarySync'

const {
  mockLoadSnapshot,
  mockReadJavMeta,
  mockReadCinemaMeta,
  mockReadActorWorks,
  mockGetAllMarkerDocs,
  mockReadMissKeys,
  mockReadCoverKeys,
  mockReadAvatars,
} = vi.hoisted(() => ({
  mockLoadSnapshot: vi.fn(),
  mockReadJavMeta: vi.fn(),
  mockReadCinemaMeta: vi.fn(),
  mockReadActorWorks: vi.fn(),
  mockGetAllMarkerDocs: vi.fn(),
  mockReadMissKeys: vi.fn(),
  mockReadCoverKeys: vi.fn(),
  mockReadAvatars: vi.fn(),
}))

vi.mock('@/components/CustomSectionDialog', () => ({
  openCustomSectionDialog: vi.fn(),
}))

vi.mock('@/components/IndexFolderPicker', () => ({
  openIndexFolderPicker: vi.fn(),
}))

vi.mock('@/utils/cache/markerStore', () => ({
  markerStore: {
    getAllDocs: mockGetAllMarkerDocs,
  },
}))

vi.mock('@/utils/mediaIndex', () => ({
  loadVideoIndexSnapshot: mockLoadSnapshot,
  MANUAL_AV_BINDINGS_STORAGE_KEY: 'test_manual_av',
  NATIVE_DELETE_SYNC_STORAGE_KEY: 'test_native_delete',
  readActiveScrapeMissKeys: mockReadMissKeys,
  readAllCachedCinemaMeta: mockReadCinemaMeta,
  readAllCachedJavMeta: mockReadJavMeta,
  readAllCustomAvatars: mockReadAvatars,
  readCustomCoverKeys: mockReadCoverKeys,
  requestPersistentStorage: vi.fn().mockResolvedValue(false),
  sanitizeManualAvBindings: (val: Record<string, string>) => val,
  syncDriveVideoIndex: vi.fn(),
}))

vi.mock('@/utils/superSearch', () => ({
  getAllCachedActorWorks: mockReadActorWorks,
}))

vi.mock('@/utils/userSettings', () => ({
  buildRootScanPlan: () => ({ rootCids: ['0'], targets: [], signature: '0' }),
  getIndexFoldersByCategory: () => [],
  normalizeCustomSections: (v: unknown[]) => v,
  normalizeIndexRootFolders: (v: unknown[]) => v,
  replaceIndexFoldersForCategory: () => [],
}))

function createSyncHarness() {
  const initialized = shallowRef(false)
  const initializing = shallowRef(false)
  const indexing = shallowRef(false)
  const indexProgress = shallowRef({ pages: 0, fetched: 0, total: 0, mode: 'full' as const })
  const indexError = shallowRef<unknown>(null)
  const lastIndexedAt = shallowRef(0)
  const snapshotMeta = shallowRef({ rootCids: ['0'], lastFullSyncAt: 0, lastSyncAt: 0 })
  const videos = shallowRef<IndexedVideo[]>([])
  const metaMap = shallowRef<Map<string, UnifiedMediaMeta>>(new Map())
  const actorWorks = shallowRef<ActorWorksCacheEntry[]>([])
  const markerDocs = shallowRef<Record<string, MarkerDoc>>({})
  const entries = shallowRef<Array<{ mediaKey: string }>>([])
  const filter = reactive<LibraryFilterState>({
    view: 'all',
    keyword: '',
    scrapeStatus: 'all',
    onlyStarred: false,
    onlyMarked: false,
    sortBy: 'mtime',
    sortAsc: false,
  })
  const rebuildEntries = vi.fn()
  const rebuildEntriesAsync = vi.fn(async () => {
    entries.value = videos.value.map(v => ({ mediaKey: `file:${v.fid}` }))
  })
  const rebuildIndexOnly = vi.fn()

  const sync = createLibrarySync({
    initialized,
    initializing,
    indexing,
    indexProgress,
    indexError,
    lastIndexedAt,
    snapshotMeta,
    videos,
    metaMap,
    actorWorks,
    markerDocs,
    entries: entries as never,
    filter,
    indexRootFolders: ref([]),
    enableCinemaLibrary: ref(false),
    customSections: ref([]),
    manualAvBindings: ref({}),
    missedScrapeKeys: shallowRef(new Set()),
    customCoverKeys: shallowRef(new Set()),
    customAvatarUrls: shallowRef({}),
    rebuildEntries,
    rebuildEntriesAsync,
    rebuildIndexOnly,
    enqueueScrape: vi.fn(),
    logger: { error: vi.fn() },
  })

  return {
    sync,
    initialized,
    actorWorks,
    rebuildEntries,
    rebuildEntriesAsync,
    rebuildIndexOnly,
  }
}

describe('createLibrarySync staged startup and refresh', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()

    mockLoadSnapshot.mockResolvedValue({
      schemaVersion: 1,
      rootCids: ['0'],
      lastFullSyncAt: 1000,
      lastSyncAt: 2000,
      items: [
        {
          fid: 'v1',
          cid: '10',
          pickCode: 'pc1',
          name: 'SSIS-001.mp4',
          size: 1024,
          duration: 1200,
          mtime: 1500,
          avNumber: 'SSIS-001',
        },
      ],
    })
    mockReadJavMeta.mockResolvedValue(new Map([
      ['jav:SSIS001', {
        mediaKey: 'jav:SSIS001',
        kind: 'jav',
        externalId: 'SSIS-001',
        title: 'Title 1',
        directors: [],
        actors: [],
        genres: [],
        source: 'jav',
        updatedAt: 500,
      }],
    ]))
    mockReadCinemaMeta.mockResolvedValue(new Map())
    mockGetAllMarkerDocs.mockResolvedValue({})
    mockReadMissKeys.mockResolvedValue(new Set())
    mockReadCoverKeys.mockResolvedValue(new Set(['jav:SSIS001']))
    mockReadActorWorks.mockResolvedValue([
      { actorKey: 'actor1', name: 'Actor 1', aliases: [], avNumbers: ['SSIS-001'], cachedAt: 100 },
    ])
    mockReadAvatars.mockResolvedValue(new Map())
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('init() renders stage 1 before deferred actorWorks/avatars hydration runs', async () => {
    const h = createSyncHarness()

    await h.sync.init()

    expect(h.initialized.value).toBe(true)
    expect(h.rebuildEntriesAsync).toHaveBeenCalledTimes(1)
    expect(mockReadActorWorks).not.toHaveBeenCalled()
    expect(mockReadAvatars).not.toHaveBeenCalled()
    expect(h.rebuildIndexOnly).not.toHaveBeenCalled()

    await vi.runAllTimersAsync()

    expect(mockReadActorWorks).toHaveBeenCalledTimes(1)
    expect(mockReadAvatars).toHaveBeenCalledTimes(1)
    expect(h.actorWorks.value).toHaveLength(1)
    expect(h.rebuildIndexOnly).toHaveBeenCalledTimes(1)
  })

  it('refreshLocalContext() skips rebuild when local cache has not changed', async () => {
    const h = createSyncHarness()
    await h.sync.init()
    await vi.runAllTimersAsync()
    h.rebuildEntriesAsync.mockClear()
    h.rebuildIndexOnly.mockClear()

    await h.sync.refreshLocalContext()

    expect(h.rebuildEntriesAsync).not.toHaveBeenCalled()
    expect(h.rebuildIndexOnly).not.toHaveBeenCalled()
  })

  it('reloadFromCache() still calls rebuildEntriesAsync when snapshot items are empty', async () => {
    const h = createSyncHarness()
    await h.sync.init()
    h.rebuildEntriesAsync.mockClear()

    mockLoadSnapshot.mockResolvedValueOnce({
      version: 1,
      rootCids: ['0'],
      lastFullSyncAt: 2000,
      lastSyncAt: 2000,
      items: [],
    })

    await h.sync.reloadFromCache()

    expect(h.rebuildEntriesAsync).toHaveBeenCalledTimes(1)
  })
})
