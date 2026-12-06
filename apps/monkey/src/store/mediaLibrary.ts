import type { BackgroundScrapeState, MediaImagePickerTarget } from './mediaLibrary/types'
import type { MarkerDoc } from '@/utils/markers/types'
import type {
  AdVideoDetectOptions,
  AdVideoMatchMode,
  AutoTagId,
  CollectionCustomMeta,
  CreateManualCollectionInput,
  CustomActorMergeGroup,
  DuplicateGroup,
  IndexedVideo,
  IndexProgress,
  LibraryEntry,
  LibraryFilterState,
  LibraryIndex,
  LibraryView,
  ManualCollection,
  ScrapeResult,
  UncensoredKind,
  UnifiedMediaMeta,
} from '@/utils/mediaIndex'
import type { ActorWorksCacheEntry } from '@/utils/superSearch'
import { useStorage } from '@vueuse/core'
import { defineStore } from 'pinia'
import { computed, reactive, ref, shallowRef, watch } from 'vue'
import {
  clampWallPage,
  DEFAULT_WALL_PAGE_SIZE,
  getWallTotalPages,
  normalizeWallPageSize,
} from '@/pages/library/components/wallPagination'
import { folderPathResolver } from '@/utils/driveFolderPath'
import { appLogger } from '@/utils/logger'
import {
  ACTOR_MERGE_GROUPS_STORAGE_KEY,
  aggregateLibraryEntries,
  aggregateLibraryEntriesAsync,
  analyzeDuplicateGroupsInWorker,
  appendFidsToManualCollection,
  buildLibraryIndex,
  clampAdMaxDurationSec,
  clampAdMaxSizeMB,
  COLLECTION_CUSTOM_META_STORAGE_KEY,
  createManualCollectionRecord,
  DEFAULT_LIBRARY_AD_MATCH_MODE,
  DEFAULT_LIBRARY_AD_MAX_DURATION_SEC,
  DEFAULT_LIBRARY_AD_MAX_SIZE_MB,
  detectEntryUncensoredKind,
  dissolveManualCollectionRecord,
  isAdLibraryEntry,
  isLtxFileName,
  MANUAL_AV_BINDINGS_STORAGE_KEY,
  MANUAL_COLLECTIONS_STORAGE_KEY,
  needsCinemaFolderFallback,
  needsCinemaMetaEnrichment,
  normalizeAdMatchMode,
  parseCollectionMediaKey,
  removeFidsFromManualCollection,
  sanitizeActorMergeGroups,
  sanitizeCollectionCustomMeta,
  sanitizeManualAvBindings,
  sanitizeManualCollections,
  UNGROUPED_COLLECTION_CIDS_STORAGE_KEY,
  updateManualCollectionRecord,
} from '@/utils/mediaIndex'
import { goToPlayer } from '@/utils/route'
import { Scheduler } from '@/utils/scheduler'
import { normalizeActorKey } from '@/utils/superSearch'
import {
  getConfiguredIndexRootCids,
  userSettings,
  useUserSetting,
} from '@/utils/userSettings'
import { createLibraryActorAndNotes } from './mediaLibrary/createLibraryActorAndNotes'
import { createLibraryMutations } from './mediaLibrary/createLibraryMutations'
import { createLibraryScrape, isCinemaEntry, isScrapableEntry } from './mediaLibrary/createLibraryScrape'
import { createLibrarySync } from './mediaLibrary/createLibrarySync'

export type { BackgroundScrapeState, MediaImagePickerTarget } from './mediaLibrary/types'

const logger = appLogger.sub('MediaLibraryStore')

export const useMediaLibraryStore = defineStore('mediaLibrary', () => {
  const initialized = shallowRef(false)
  const initializing = shallowRef(false)
  const indexing = shallowRef(false)
  const indexProgress = shallowRef<IndexProgress>({
    pages: 0,
    fetched: 0,
    total: 0,
    mode: 'full',
  })
  const indexError = shallowRef<unknown>(null)
  const lastIndexedAt = shallowRef(0)
  const snapshotMeta = shallowRef({
    rootCids: ['0'],
    lastFullSyncAt: 0,
    lastSyncAt: 0,
  })

  const videos = shallowRef<IndexedVideo[]>([])
  const metaMap = shallowRef<Map<string, UnifiedMediaMeta>>(new Map())
  const actorWorks = shallowRef<ActorWorksCacheEntry[]>([])
  const markerDocs = shallowRef<Record<string, MarkerDoc>>({})
  const entries = shallowRef<LibraryEntry[]>([])
  const libraryIndex = shallowRef<LibraryIndex>(buildLibraryIndex([]))

  const filter = reactive<LibraryFilterState>({
    view: 'all',
    keyword: '',
    actor: undefined,
    genre: undefined,
    director: undefined,
    publisher: undefined,
    year: undefined,
    driveLabel: undefined,
    autoTag: undefined,
    scrapeStatus: 'all',
    recentDays: undefined,
    onlyStarred: false,
    onlyMarked: false,
    onlyLtx: false,
    onlyUncensored: false,
    uncensoredKind: undefined,
    sortBy: 'mtime',
    sortAsc: false,
  })

  const aspectMode = useStorage<'landscape' | 'portrait'>('115Master_library_aspect', 'landscape')
  const density = useStorage<'compact' | 'comfortable' | 'relaxed'>('115Master_library_density', 'comfortable')
  const wallPageSize = useStorage<number>('115Master_library_wall_page_size', DEFAULT_WALL_PAGE_SIZE)
  const initialWallPageSize = normalizeWallPageSize(wallPageSize.value)
  if (wallPageSize.value !== initialWallPageSize)
    wallPageSize.value = initialWallPageSize
  const wallPage = shallowRef(1)
  const hideAdVideos = useStorage<boolean>('115Master_library_hide_ad_videos', true)
  const adMaxDurationSec = useStorage<number>('115Master_library_ad_max_duration_sec', DEFAULT_LIBRARY_AD_MAX_DURATION_SEC)
  const adMaxSizeMB = useStorage<number>('115Master_library_ad_max_size_mb', DEFAULT_LIBRARY_AD_MAX_SIZE_MB)
  const adMatchMode = useStorage<AdVideoMatchMode>('115Master_library_ad_match_mode', DEFAULT_LIBRARY_AD_MATCH_MODE)
  const initialAdDuration = clampAdMaxDurationSec(adMaxDurationSec.value)
  if (adMaxDurationSec.value !== initialAdDuration)
    adMaxDurationSec.value = initialAdDuration
  const initialAdSize = clampAdMaxSizeMB(adMaxSizeMB.value)
  if (adMaxSizeMB.value !== initialAdSize)
    adMaxSizeMB.value = initialAdSize
  const initialAdMatchMode = normalizeAdMatchMode(adMatchMode.value)
  if (adMatchMode.value !== initialAdMatchMode)
    adMatchMode.value = initialAdMatchMode

  const hiddenActorKeys = useStorage<string[]>('115Master_library_hidden_actors', [])
  const hiddenActorKeySet = computed(() => new Set(hiddenActorKeys.value))
  const favoriteActorKeys = useStorage<string[]>('115Master_library_favorite_actors', [])
  const favoriteActorKeySet = computed(() => new Set(favoriteActorKeys.value))
  const actorNotes = useStorage<Record<string, string>>('115Master_library_actor_notes_v1', {})
  const mediaNotes = useStorage<Record<string, string>>('115Master_library_media_notes_v1', {})
  const customCollections = useStorage<Record<string, CollectionCustomMeta>>(COLLECTION_CUSTOM_META_STORAGE_KEY, {})
  const manualCollections = useStorage<ManualCollection[]>(MANUAL_COLLECTIONS_STORAGE_KEY, [])
  const sanitizedManualCollections = sanitizeManualCollections(manualCollections.value)
  if (JSON.stringify(sanitizedManualCollections) !== JSON.stringify(manualCollections.value))
    manualCollections.value = sanitizedManualCollections
  const ungroupedCollectionCids = useStorage<string[]>(UNGROUPED_COLLECTION_CIDS_STORAGE_KEY, [])
  const ungroupedCollectionCidSet = computed(() => new Set(ungroupedCollectionCids.value))
  const manualAvBindings = useStorage<Record<string, string>>(MANUAL_AV_BINDINGS_STORAGE_KEY, {})
  const sanitizedManualBindings = sanitizeManualAvBindings(manualAvBindings.value)
  if (JSON.stringify(sanitizedManualBindings) !== JSON.stringify(manualAvBindings.value))
    manualAvBindings.value = sanitizedManualBindings
  const customActorMerges = useStorage<CustomActorMergeGroup[]>(ACTOR_MERGE_GROUPS_STORAGE_KEY, [])
  const sanitizedActorMerges = sanitizeActorMergeGroups(customActorMerges.value)
  if (JSON.stringify(sanitizedActorMerges) !== JSON.stringify(customActorMerges.value))
    customActorMerges.value = sanitizedActorMerges
  const indexRootFolders = useUserSetting('indexRootFolders')
  const enableCinemaLibrary = useUserSetting('enableCinemaLibrary')
  const customSections = useUserSetting('customSections')

  watch(enableCinemaLibrary, (enabled) => {
    if (!enabled && filter.view === 'cinema')
      filter.view = 'all'
  })
  const scrollTop = shallowRef(0)
  const tagRailOpen = ref(false)
  const wallSelectionMode = shallowRef(false)
  const actorAvatars = shallowRef<Record<string, string>>({})
  const customCoverKeys = shallowRef<Set<string>>(new Set())
  const customCoverVersions = shallowRef<Record<string, number>>({})
  const customAvatarUrls = shallowRef<Record<string, string>>({})
  const imagePickerTarget = shallowRef<MediaImagePickerTarget | null>(null)
  const playerOverlayPickCode = shallowRef<string | null>(null)
  const playerOverlayStartTime = shallowRef<number | null>(null)
  const scrapingKeys = shallowRef<Set<string>>(new Set())
  const viewportScrapingKeys = shallowRef<Set<string>>(new Set())
  const missedScrapeKeys = shallowRef<Set<string>>(new Set())

  const bgScrapeState = shallowRef<BackgroundScrapeState>('idle')
  const bgScrapeReason = shallowRef('')
  const bgScrapeProcessed = shallowRef(0)

  const duplicateGroups = shallowRef<DuplicateGroup[]>([])
  const duplicateAnalyzing = shallowRef(false)
  const duplicateAnalyzedAt = shallowRef(0)
  const duplicateStale = shallowRef(true)

  const attemptedScrapeKeys = new Set<string>()
  const checkedAvatarActors = new Set<string>()
  const prefetchedCollectionCids = new Set<string>()
  const scrapeScheduler = new Scheduler<ScrapeResult>({
    maxConcurrent: 2,
    maxQueueLength: 200,
  })

  let dupController: AbortController | null = null
  let dupIdleTimer: ReturnType<typeof setTimeout> | null = null
  let folderRebuildTimer: ReturnType<typeof setTimeout> | null = null
  let deferredIndexTimer: ReturnType<typeof setTimeout> | null = null
  let rebuildSeq = 0

  const actorAndNotes = createLibraryActorAndNotes({
    libraryIndex,
    filter,
    customActorMerges,
    hiddenActorKeys,
    hiddenActorKeySet,
    favoriteActorKeys,
    favoriteActorKeySet,
    actorNotes,
    mediaNotes,
    actorAvatars,
    customCoverKeys,
    customCoverVersions,
    customAvatarUrls,
    imagePickerTarget,
    checkedAvatarActors,
    rebuildIndexOnly: () => rebuildIndexOnly(),
    logger,
  })
  const {
    matchActorAvatars,
    matchSpecificActorAvatars,
    pauseActorAvatarMatch,
    isActorHidden,
    hideActor,
    unhideActor,
    isActorFavorite,
    toggleFavoriteActor,
    getActorNote,
    setActorNote,
    getMediaNote,
    setMediaNote,
    syncMediaNoteFromDrive,
    resolveActorStorageKey,
    getActorAvatarUrl,
    setActorAvatarFallback,
    openCoverPicker,
    openAvatarPicker,
    closeImagePicker,
    bumpCustomCoverVersion,
    applyCustomCover,
    resetCustomCover,
    applyCustomAvatar,
    resetCustomAvatar,
    getActorMergeGroup,
    mergeActors,
    unmergeActorAlias,
    dissolveActorMergeGroup,
  } = actorAndNotes

  async function runDuplicateAnalysis(force = false): Promise<DuplicateGroup[]> {
    if (!force && !duplicateStale.value && duplicateAnalyzedAt.value > 0)
      return duplicateGroups.value

    if (dupIdleTimer) {
      clearTimeout(dupIdleTimer)
      dupIdleTimer = null
    }

    dupController?.abort()
    const controller = new AbortController()
    dupController = controller
    duplicateAnalyzing.value = true

    try {
      const result = await analyzeDuplicateGroupsInWorker(
        videos.value,
        entries.value,
        markerDocs.value,
        { chunkSize: 200, signal: controller.signal },
      )
      if (controller.signal.aborted)
        return duplicateGroups.value
      duplicateGroups.value = result
      duplicateAnalyzedAt.value = Date.now()
      duplicateStale.value = false
      return result
    }
    catch (error) {
      if (!controller.signal.aborted)
        logger.warn('后台重复影片分析失败', error)
      return duplicateGroups.value
    }
    finally {
      if (dupController === controller) {
        duplicateAnalyzing.value = false
        dupController = null
      }
    }
  }

  function scheduleBackgroundDuplicateAnalysis(delayMs = 12000) {
    if (dupIdleTimer)
      clearTimeout(dupIdleTimer)
    if (videos.value.length === 0) {
      duplicateGroups.value = []
      duplicateStale.value = false
      return
    }

    dupIdleTimer = setTimeout(() => {
      dupIdleTimer = null
      if (indexing.value) {
        scheduleBackgroundDuplicateAnalysis(1500)
        return
      }
      if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(() => {
          void runDuplicateAnalysis()
        }, { timeout: 4000 })
      }
      else {
        void runDuplicateAnalysis()
      }
    }, delayMs)
  }

  function ensureActorAvatarsMatched(targetNames?: string[]) {
    if (targetNames && targetNames.length > 0) {
      void matchSpecificActorAvatars(targetNames)
      return
    }
    void matchActorAvatars(libraryIndex.value.actorStats)
  }

  function applyMarkerDoc(pickCode: string, doc: MarkerDoc | null) {
    if (!pickCode)
      return
    const prevDoc = markerDocs.value[pickCode]
    const prevCount = prevDoc?.markers?.filter(marker => !marker.deleted).length ?? 0
    const nextCount = doc?.markers?.filter(marker => !marker.deleted).length ?? 0

    const nextDocs = { ...markerDocs.value }
    if (doc)
      nextDocs[pickCode] = doc
    else
      delete nextDocs[pickCode]
    markerDocs.value = nextDocs

    if (prevCount !== nextCount && videos.value.length > 0)
      rebuildEntries({ preserveDuplicates: true })
  }

  function buildAggregateOptions() {
    const excludedRootCids = new Set(getConfiguredIndexRootCids(indexRootFolders.value))
    return {
      excludedRootCids,
      ungroupedCids: ungroupedCollectionCidSet.value,
      customCollections: customCollections.value,
      manualAvBindings: manualAvBindings.value,
      manualCollections: manualCollections.value,
      folderNameLookup: (cid: string) => folderPathResolver.getCached(cid)?.name,
    }
  }

  function commitEntries(nextEntries: LibraryEntry[], options: { preserveDuplicates?: boolean } = {}) {
    const nextIndex = buildLibraryIndex(nextEntries, actorWorks.value, customActorMerges.value)
    entries.value = nextEntries
    libraryIndex.value = nextIndex
    if (!options.preserveDuplicates) {
      duplicateStale.value = true
      scheduleBackgroundDuplicateAnalysis()
    }

    const missingFolderCids: string[] = []
    for (const item of nextEntries) {
      if (item.kind === 'collection') {
        const parsed = parseCollectionMediaKey(item.mediaKey)
        if (!parsed || parsed.kind !== 'folder')
          continue
        const cid = parsed.id
        if (!cid || prefetchedCollectionCids.has(cid) || folderPathResolver.getCached(cid))
          continue
        prefetchedCollectionCids.add(cid)
        missingFolderCids.push(cid)
        continue
      }
      if (isCinemaEntry(item)) {
        const primaryFile = item.files[0]
        const cid = primaryFile?.cid?.trim()
        if (
          cid
          && cid !== '0'
          && primaryFile
          && needsCinemaFolderFallback(primaryFile.name)
          && !prefetchedCollectionCids.has(cid)
          && !folderPathResolver.getCached(cid)
        ) {
          prefetchedCollectionCids.add(cid)
          missingFolderCids.push(cid)
        }
      }
    }
    if (missingFolderCids.length > 0)
      folderPathResolver.prefetch(missingFolderCids)
  }

  function clearDeferredIndexTimer() {
    if (deferredIndexTimer) {
      clearTimeout(deferredIndexTimer)
      deferredIndexTimer = null
    }
  }

  function rebuildEntries(options: { preserveDuplicates?: boolean } = {}) {
    rebuildSeq += 1
    clearDeferredIndexTimer()
    if (folderRebuildTimer) {
      clearTimeout(folderRebuildTimer)
      folderRebuildTimer = null
    }
    const nextEntries = aggregateLibraryEntries(
      videos.value,
      metaMap.value,
      markerDocs.value,
      buildAggregateOptions(),
    )
    commitEntries(nextEntries, options)
  }

  async function rebuildEntriesAsync(options: { preserveDuplicates?: boolean } = {}) {
    const seq = ++rebuildSeq
    clearDeferredIndexTimer()
    if (folderRebuildTimer) {
      clearTimeout(folderRebuildTimer)
      folderRebuildTimer = null
    }
    const nextEntries = await aggregateLibraryEntriesAsync(
      videos.value,
      metaMap.value,
      markerDocs.value,
      buildAggregateOptions(),
    )
    if (seq !== rebuildSeq)
      return
    commitEntries(nextEntries, options)
  }

  function rebuildIndexOnly() {
    clearDeferredIndexTimer()
    if (entries.value.length === 0)
      return
    libraryIndex.value = buildLibraryIndex(entries.value, actorWorks.value, customActorMerges.value)
  }

  function upsertActorWorks(entry: ActorWorksCacheEntry) {
    const targetKey = normalizeActorKey(entry.actorKey || entry.name)
    if (!targetKey)
      return
    const next = [...actorWorks.value]
    const existingIndex = next.findIndex(item => normalizeActorKey(item.actorKey || item.name) === targetKey)
    if (existingIndex >= 0)
      next[existingIndex] = entry
    else
      next.push(entry)
    actorWorks.value = next
    rebuildIndexOnly()
  }

  function scheduleDeferredIndexRefresh(delayMs = 3000) {
    clearDeferredIndexTimer()
    deferredIndexTimer = setTimeout(() => {
      deferredIndexTimer = null
      if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(() => {
          rebuildIndexOnly()
        }, { timeout: 1500 })
      }
      else {
        rebuildIndexOnly()
      }
    }, delayMs)
  }

  function patchEntryMeta(mediaKey: string, meta: UnifiedMediaMeta): boolean {
    const existing = libraryIndex.value.entryMap.get(mediaKey)
    if (!existing)
      return false
    const entryIndex = entries.value.findIndex(item => item.mediaKey === mediaKey)
    if (entryIndex < 0)
      return false

    const nextKind = existing.kind === 'collection'
      ? 'collection'
      : (existing.kind === 'movie' || existing.kind === 'tv')
          ? existing.kind
          : (meta.kind ?? existing.kind)
    const nextExternalId = existing.kind === 'collection'
      ? undefined
      : (meta.externalId ?? existing.externalId)
    const nextUncensoredKind = detectEntryUncensoredKind({
      kind: nextKind,
      externalId: nextExternalId,
      files: existing.files,
      meta,
      driveLabels: existing.driveLabels,
    })
    const nextIsLtx = nextUncensoredKind === 'ltx' || existing.files.some(file => isLtxFileName(file.name))

    const nextEntry: LibraryEntry = {
      ...existing,
      kind: nextKind,
      externalId: nextExternalId,
      meta,
      ...(nextIsLtx ? { isLtx: true } : {}),
      ...(nextUncensoredKind ? { uncensoredKind: nextUncensoredKind } : {}),
    }
    if (!nextIsLtx)
      delete nextEntry.isLtx
    if (!nextUncensoredKind)
      delete nextEntry.uncensoredKind

    const nextEntries = entries.value.slice()
    nextEntries[entryIndex] = nextEntry
    entries.value = nextEntries
    libraryIndex.value.patchEntry(nextEntry)
    return true
  }

  function scheduleFolderRebuild(delayMs = 450, resetExisting = true) {
    if (!resetExisting && folderRebuildTimer)
      return
    if (folderRebuildTimer)
      clearTimeout(folderRebuildTimer)
    folderRebuildTimer = setTimeout(() => {
      folderRebuildTimer = null
      void rebuildEntriesAsync({ preserveDuplicates: true })
    }, delayMs)
  }

  watch(
    () => folderPathResolver.version.value,
    () => {
      const patchedCollections = new Map<number, LibraryEntry>()
      let hasResolvableCinema = false

      entries.value.forEach((item, index) => {
        if (item.kind === 'collection') {
          const parsed = parseCollectionMediaKey(item.mediaKey)
          if (!parsed || parsed.kind !== 'folder')
            return
          const cid = parsed.id
          const cachedName = folderPathResolver.getCached(cid)?.name?.trim()
          if (!cachedName)
            return
          const customTitle = customCollections.value[cid]?.title?.trim()
          if (!customTitle && item.meta && item.meta.title !== cachedName) {
            patchedCollections.set(index, {
              ...item,
              meta: {
                ...item.meta,
                title: cachedName,
              },
            })
          }
          return
        }
        if (!hasResolvableCinema && isCinemaEntry(item) && item.meta === null) {
          const primaryFile = item.files[0]
          if (primaryFile && needsCinemaFolderFallback(primaryFile.name))
            hasResolvableCinema = Boolean(folderPathResolver.getCached(primaryFile.cid)?.name?.trim())
        }
      })

      if (patchedCollections.size > 0) {
        const nextEntries = entries.value.slice()
        patchedCollections.forEach((updated, index) => {
          nextEntries[index] = updated
          libraryIndex.value.patchEntry(updated)
        })
        entries.value = nextEntries
      }

      if (hasResolvableCinema) {
        if (!folderPathResolver.isBusy())
          scheduleFolderRebuild(450, true)
        else
          scheduleFolderRebuild(3000, false)
      }
    },
  )

  const adFilterOptions = computed<Required<AdVideoDetectOptions>>(() => ({
    maxDurationSec: clampAdMaxDurationSec(adMaxDurationSec.value),
    maxSizeMB: clampAdMaxSizeMB(adMaxSizeMB.value),
    matchMode: normalizeAdMatchMode(adMatchMode.value),
    excludeStarred: true,
  }))
  const adEntryKeySet = computed(() =>
    new Set(
      entries.value
        .filter(entry => isAdLibraryEntry(entry, adFilterOptions.value))
        .map(entry => entry.mediaKey),
    ),
  )
  const adEntryCount = computed(() => adEntryKeySet.value.size)
  const visibleEntries = computed(() =>
    hideAdVideos.value
      ? entries.value.filter(entry => !adEntryKeySet.value.has(entry.mediaKey))
      : entries.value,
  )
  const totalVisibleEntryCount = computed(() => visibleEntries.value.length)
  const filteredEntries = computed(() =>
    libraryIndex.value.query(
      filter,
      {
        ...(hideAdVideos.value ? { excludeKeys: adEntryKeySet.value } : {}),
        mediaNotes: mediaNotes.value,
        actorNotes: actorNotes.value,
      },
    ),
  )
  const visibleEntryStats = computed(() => {
    let visibleEntryCount = 0
    let cinemaCount = 0
    let ltxCount = 0
    let uncensoredCount = 0
    let scrapedCount = 0
    let starredCount = 0
    let markedCount = 0
    const sectionCounts: Record<string, number> = {}

    for (const entry of visibleEntries.value) {
      if (entry.sectionId) {
        sectionCounts[entry.sectionId] = (sectionCounts[entry.sectionId] ?? 0) + 1
      }
      else if (isCinemaEntry(entry) || entry.collectionScope === 'cinema') {
        cinemaCount += 1
      }
      else {
        visibleEntryCount += 1
      }

      if (entry.isLtx)
        ltxCount += 1
      if (entry.uncensoredKind)
        uncensoredCount += 1
      if (entry.meta !== null)
        scrapedCount += 1
      if (entry.starred)
        starredCount += 1
      if (entry.markerCount > 0)
        markedCount += 1
    }

    return {
      visibleEntryCount,
      cinemaCount,
      ltxCount,
      uncensoredCount,
      sectionCounts,
      scrapedCount,
      starredCount,
      markedCount,
    }
  })

  const visibleEntryCount = computed(() => visibleEntryStats.value.visibleEntryCount)
  const cinemaCount = computed(() => visibleEntryStats.value.cinemaCount)
  const ltxCount = computed(() => visibleEntryStats.value.ltxCount)
  const uncensoredCount = computed(() => visibleEntryStats.value.uncensoredCount)
  const sectionCounts = computed<Record<string, number>>(() => visibleEntryStats.value.sectionCounts)

  function commitAdThresholds(next?: { maxDurationSec?: unknown, maxSizeMB?: unknown, matchMode?: unknown }) {
    const duration = clampAdMaxDurationSec(
      next && 'maxDurationSec' in next ? next.maxDurationSec : adMaxDurationSec.value,
    )
    if (adMaxDurationSec.value !== duration)
      adMaxDurationSec.value = duration

    const size = clampAdMaxSizeMB(
      next && 'maxSizeMB' in next ? next.maxSizeMB : adMaxSizeMB.value,
    )
    if (adMaxSizeMB.value !== size)
      adMaxSizeMB.value = size

    const mode = normalizeAdMatchMode(
      next && 'matchMode' in next ? next.matchMode : adMatchMode.value,
    )
    if (adMatchMode.value !== mode)
      adMatchMode.value = mode
  }

  const {
    applyFileStar,
    applyFilesStar,
    applyFileLabels,
    applyFilesLabels,
    applyFileRename,
    applyFileMove,
    applyMovedFiles,
    applyFilesDelete,
    applyFileDelete,
  } = createLibraryMutations({
    videos,
    snapshotMeta,
    duplicateGroups,
    duplicateAnalyzedAt,
    duplicateStale,
    duplicateAnalyzing,
    rebuildEntries,
    logger,
  })

  function selectActor(name?: string) {
    filter.actor = !name || filter.actor === name ? undefined : name
  }

  function setActorFilter(name: string) {
    filter.view = 'all'
    filter.actor = name
  }

  function selectGenre(name?: string) {
    filter.genre = !name || filter.genre === name ? undefined : name
  }

  function selectPublisher(name?: string) {
    filter.publisher = !name || filter.publisher === name ? undefined : name
  }

  function selectDriveLabel(labelId?: string) {
    filter.driveLabel = !labelId || filter.driveLabel === labelId ? undefined : labelId
  }

  function selectAutoTag(tagId?: AutoTagId) {
    filter.autoTag = !tagId || filter.autoTag === tagId ? undefined : tagId
  }

  function selectUncensoredKind(kind?: UncensoredKind) {
    filter.uncensoredKind = !kind || filter.uncensoredKind === kind ? undefined : kind
  }

  function setTagRailOpen(open: boolean) {
    tagRailOpen.value = open
  }

  function toggleTagRail() {
    tagRailOpen.value = !tagRailOpen.value
  }

  function setWallSelectionMode(active: boolean) {
    wallSelectionMode.value = active
  }

  function toggleWallSelectionMode() {
    wallSelectionMode.value = !wallSelectionMode.value
  }

  function setView(view: LibraryView) {
    const prevView = filter.view
    filter.view = view
    if (view !== prevView)
      wallSelectionMode.value = false
    if (view === 'cinema' || prevView === 'cinema' || view.startsWith('section:')) {
      filter.actor = undefined
      filter.keyword = ''
      resetSubFilters()
    }
    if (view === 'starred')
      filter.onlyStarred = false
    if (view === 'marked')
      filter.onlyMarked = false
  }

  function resetSubFilters() {
    filter.genre = undefined
    filter.director = undefined
    filter.publisher = undefined
    filter.year = undefined
    filter.driveLabel = undefined
    filter.autoTag = undefined
    filter.scrapeStatus = 'all'
    filter.recentDays = undefined
    filter.onlyStarred = false
    filter.onlyMarked = false
    filter.onlyLtx = false
    filter.onlyUncensored = false
    filter.uncensoredKind = undefined
  }

  function resetFilters() {
    filter.view = 'all'
    filter.keyword = ''
    filter.actor = undefined
    resetSubFilters()
  }

  function getEntry(mediaKey: string): LibraryEntry | undefined {
    return libraryIndex.value.entryMap.get(mediaKey)
  }

  function openPlayerOverlay(
    pickCode: string,
    startTime?: number,
    options?: { forceOverlay?: boolean },
  ) {
    if (!pickCode)
      return
    if (!options?.forceOverlay && userSettings.value.playerOpenMode === 'newTab') {
      void goToPlayer({ pickCode }, true, startTime)
      return
    }
    playerOverlayPickCode.value = pickCode
    playerOverlayStartTime.value = typeof startTime === 'number' && Number.isFinite(startTime) && startTime > 0
      ? Math.floor(startTime)
      : null
  }

  function closePlayerOverlay() {
    playerOverlayPickCode.value = null
    playerOverlayStartTime.value = null
  }

  function saveCollectionMeta(
    cid: string,
    patch: {
      title?: string
      overview?: string
      genres?: string[]
      actors?: string[]
    },
  ) {
    const sanitized = sanitizeCollectionCustomMeta(cid, patch)
    const next = { ...customCollections.value }
    if (sanitized)
      next[sanitized.cid] = sanitized
    else
      delete next[cid.trim()]
    customCollections.value = next
    rebuildEntries({ preserveDuplicates: true })
  }

  function isCollectionUngrouped(cid: string): boolean {
    return ungroupedCollectionCidSet.value.has(cid.trim())
  }

  function setCollectionUngrouped(cid: string, ungrouped: boolean) {
    const normalizedCid = cid.trim()
    if (!normalizedCid)
      return
    const next = new Set(ungroupedCollectionCids.value)
    if (ungrouped)
      next.add(normalizedCid)
    else
      next.delete(normalizedCid)
    ungroupedCollectionCids.value = Array.from(next)
    rebuildEntries()
  }

  function createManualCollection(input: CreateManualCollectionInput): ManualCollection | null {
    const { collections, created } = createManualCollectionRecord(manualCollections.value, input)
    if (!created)
      return null
    manualCollections.value = collections
    rebuildEntries({ preserveDuplicates: true })
    return created
  }

  function appendToManualCollection(collectionId: string, fids: string[]) {
    manualCollections.value = appendFidsToManualCollection(manualCollections.value, collectionId, fids)
    rebuildEntries({ preserveDuplicates: true })
  }

  function updateManualCollectionMeta(
    collectionId: string,
    patch: {
      title?: string
      overview?: string
      genres?: string[]
      actors?: string[]
      coverUrl?: string
      coverReferer?: string
    },
  ) {
    manualCollections.value = updateManualCollectionRecord(manualCollections.value, collectionId, patch)
    rebuildEntries({ preserveDuplicates: true })
  }

  function removeFilesFromManualCollection(collectionId: string, fids: string[]): boolean {
    const next = removeFidsFromManualCollection(manualCollections.value, collectionId, fids)
    const stillExists = next.some(item => item.id === collectionId)
    manualCollections.value = next
    rebuildEntries({ preserveDuplicates: true })
    return stillExists
  }

  function dissolveManualCollection(collectionId: string) {
    manualCollections.value = dissolveManualCollectionRecord(manualCollections.value, collectionId)
    rebuildEntries({ preserveDuplicates: true })
  }

  const wallTotalPages = computed(() =>
    getWallTotalPages(filteredEntries.value.length, wallPageSize.value),
  )

  function setWallPage(page: number) {
    const next = clampWallPage(page, filteredEntries.value.length, wallPageSize.value)
    if (wallPage.value !== next)
      wallPage.value = next
    scrollTop.value = 0
  }

  function setWallPageSize(size: number) {
    const next = normalizeWallPageSize(size)
    if (wallPageSize.value !== next)
      wallPageSize.value = next
    wallPage.value = 1
    scrollTop.value = 0
  }

  watch(
    [
      () => filter.view,
      () => filter.keyword,
      () => filter.actor,
      () => filter.genre,
      () => filter.director,
      () => filter.publisher,
      () => filter.year,
      () => filter.driveLabel,
      () => filter.scrapeStatus,
      () => filter.recentDays,
      () => filter.onlyStarred,
      () => filter.onlyMarked,
      () => filter.onlyLtx,
      () => filter.onlyUncensored,
      () => filter.uncensoredKind,
      () => filter.sortBy,
      () => filter.sortAsc,
      hideAdVideos,
      adMaxDurationSec,
      adMaxSizeMB,
      adMatchMode,
    ],
    () => {
      wallPage.value = 1
      scrollTop.value = 0
    },
  )

  watch(wallTotalPages, (total) => {
    if (wallPage.value > total)
      wallPage.value = total
  })

  const scrapedCount = computed(() => visibleEntryStats.value.scrapedCount)
  const starredCount = computed(() => visibleEntryStats.value.starredCount)
  const markedCount = computed(() => visibleEntryStats.value.markedCount)
  const scrapingCount = computed(() => scrapingKeys.value.size)
  const missedScrapeCount = computed(() => missedScrapeKeys.value.size)
  const bgScrapePendingCount = computed(() =>
    visibleEntries.value.filter(entry =>
      isScrapableEntry(entry)
      && (
        (entry.meta === null && !missedScrapeKeys.value.has(entry.mediaKey))
        || ((entry.kind === 'movie' || entry.kind === 'tv') && needsCinemaMetaEnrichment(entry.meta))
      ),
    ).length,
  )

  const {
    getManualAvBinding,
    enqueueScrape,
    cancelScrape,
    enrichCinemaMeta,
    resetManualMatch,
    rescrape,
    startBackgroundScrape,
    pauseBackgroundScrape,
    resumeBackgroundScrape,
    stopBackgroundScrape,
    retryMissedScrapes,
  } = createLibraryScrape({
    videos,
    metaMap,
    libraryIndex,
    visibleEntries,
    filteredEntries,
    manualAvBindings,
    scrapingKeys,
    viewportScrapingKeys,
    missedScrapeKeys,
    attemptedScrapeKeys,
    bgScrapeState,
    bgScrapeReason,
    bgScrapeProcessed,
    bgScrapePendingCount,
    scrapeScheduler,
    rebuildEntries,
    patchEntryMeta,
    scheduleDeferredIndexRefresh,
    bumpCustomCoverVersion,
    logger,
  })

  const {
    init,
    syncIndex,
    scheduleOfflineIncrementalSync,
    refreshLocalContext,
    configureIndexRootFolders,
    configureCategoryFolders,
    createCustomSection,
    editCustomSection,
    deleteCustomSection,
    reloadFromCache,
  } = createLibrarySync({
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
    entries,
    filter,
    indexRootFolders,
    enableCinemaLibrary,
    customSections,
    manualAvBindings,
    missedScrapeKeys,
    customCoverKeys,
    customAvatarUrls,
    rebuildEntries,
    rebuildEntriesAsync,
    rebuildIndexOnly,
    enqueueScrape,
    logger,
  })

  return {
    initialized,
    initializing,
    indexing,
    indexProgress,
    indexError,
    lastIndexedAt,
    videos,
    markerDocs,
    entries,
    actorWorks,
    metaMap,
    libraryIndex,
    upsertActorWorks,
    filter,
    aspectMode,
    density,
    wallPage,
    wallPageSize,
    wallTotalPages,
    setWallPage,
    setWallPageSize,
    hideAdVideos,
    adMaxDurationSec,
    adMaxSizeMB,
    adMatchMode,
    adFilterOptions,
    adEntryCount,
    totalVisibleEntryCount,
    visibleEntryCount,
    cinemaCount,
    sectionCounts,
    commitAdThresholds,
    hiddenActorKeys,
    hiddenActorKeySet,
    favoriteActorKeys,
    favoriteActorKeySet,
    actorNotes,
    mediaNotes,
    getActorNote,
    setActorNote,
    getMediaNote,
    setMediaNote,
    syncMediaNoteFromDrive,
    scrollTop,
    tagRailOpen,
    wallSelectionMode,
    actorAvatars,
    customCoverKeys,
    customCoverVersions,
    customAvatarUrls,
    imagePickerTarget,
    playerOverlayPickCode,
    playerOverlayStartTime,
    scrapingKeys,
    scrapingCount,
    missedScrapeCount,
    bgScrapeState,
    bgScrapeReason,
    bgScrapeProcessed,
    bgScrapePendingCount,
    duplicateGroups,
    duplicateAnalyzing,
    duplicateAnalyzedAt,
    duplicateStale,
    filteredEntries,
    scrapedCount,
    starredCount,
    markedCount,
    ltxCount,
    uncensoredCount,
    init,
    syncIndex,
    indexRootFolders,
    enableCinemaLibrary,
    customSections,
    configureIndexRootFolders,
    configureCategoryFolders,
    createCustomSection,
    editCustomSection,
    deleteCustomSection,
    scheduleOfflineIncrementalSync,
    refreshLocalContext,
    reloadFromCache,
    runDuplicateAnalysis,
    enqueueScrape,
    cancelScrape,
    enrichCinemaMeta,
    rescrape,
    manualAvBindings,
    getManualAvBinding,
    resetManualMatch,
    startBackgroundScrape,
    pauseBackgroundScrape,
    resumeBackgroundScrape,
    stopBackgroundScrape,
    retryMissedScrapes,
    applyFileStar,
    applyFilesStar,
    applyFileLabels,
    applyFilesLabels,
    applyFileRename,
    applyFileMove,
    applyMovedFiles,
    applyFileDelete,
    applyFilesDelete,
    isActorHidden,
    hideActor,
    unhideActor,
    isActorFavorite,
    toggleFavoriteActor,
    selectActor,
    setActorFilter,
    selectGenre,
    selectPublisher,
    selectDriveLabel,
    selectAutoTag,
    selectUncensoredKind,
    setTagRailOpen,
    toggleTagRail,
    setWallSelectionMode,
    toggleWallSelectionMode,
    setView,
    resetSubFilters,
    resetFilters,
    getEntry,
    resolveActorStorageKey,
    getActorAvatarUrl,
    setActorAvatarFallback,
    openCoverPicker,
    openAvatarPicker,
    closeImagePicker,
    openPlayerOverlay,
    closePlayerOverlay,
    customCollections,
    manualCollections,
    ungroupedCollectionCids,
    saveCollectionMeta,
    isCollectionUngrouped,
    setCollectionUngrouped,
    createManualCollection,
    appendToManualCollection,
    updateManualCollectionMeta,
    removeFilesFromManualCollection,
    dissolveManualCollection,
    applyCustomCover,
    resetCustomCover,
    applyCustomAvatar,
    resetCustomAvatar,
    customActorMerges,
    getActorMergeGroup,
    mergeActors,
    unmergeActorAlias,
    dissolveActorMergeGroup,
    ensureActorAvatarsMatched,
    pauseActorAvatarMatch,
    applyMarkerDoc,
  }
})
