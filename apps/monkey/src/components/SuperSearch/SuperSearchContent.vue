<template>
  <div class="flex max-h-[72vh] flex-col gap-3">
    <!-- 搜索框与演员反查入口 -->
    <div class="relative flex items-center gap-2">
      <div class="relative flex flex-1 items-center">
        <Icon
          :name="I.SEARCH"
          class="text-base-content/50 pointer-events-none absolute left-3.5 text-lg"
        />
        <input
          ref="inputRef"
          v-model="query"
          type="text"
          placeholder="输入演员、创作者(@账号)、番号、目录路径、标签或关键词…"
          class="input input-bordered bg-base-200/50 focus:bg-base-100 w-full rounded-xl pr-9 pl-10 text-sm"
          @focus="onInputFocus"
          @blur="onInputBlur"
          @input="onInputChange"
          @compositionstart="isComposing = true"
          @compositionend="onCompositionEnd"
          @keydown="handleInputKeydown"
        >
        <button
          v-if="query"
          type="button"
          class="btn btn-ghost btn-xs btn-circle absolute right-2"
          title="清空"
          aria-label="清空搜索词"
          @click="clearQuery"
        >
          <Icon :name="I.CLOSE" class="text-sm" />
        </button>

        <!-- 演员头像候选下拉 -->
        <div
          v-if="dropdownVisible"
          class="bg-base-100 border-base-content/15 absolute top-full right-0 left-0 z-30 mt-1.5 overflow-hidden rounded-xl border shadow-lg"
        >
          <div class="text-base-content/50 border-base-content/10 border-b px-3 py-1.5 text-[11px]">
            演员候选联想（选择或回车直接反查全部作品）
          </div>
          <ul class="max-h-60 overflow-y-auto py-1">
            <li
              v-for="(item, index) in suggestions"
              :key="item.name"
            >
              <button
                type="button"
                class="hover:bg-base-200/75 flex w-full items-center justify-between gap-2.5 px-3 py-1.5 text-left text-xs transition-colors"
                :class="{ 'bg-base-200': index === activeSuggestionIndex }"
                @mousedown.prevent="selectSuggestion(item)"
              >
                <span class="flex min-w-0 items-center gap-2.5">
                  <img
                    :src="item.avatarUrl"
                    :alt="item.name"
                    class="bg-base-300 h-6 w-6 shrink-0 rounded-full object-cover"
                    loading="lazy"
                  >
                  <span class="text-base-content truncate font-medium">{{ item.name }}</span>
                </span>
                <span class="text-base-content/45 shrink-0 text-[11px]">
                  反查作品
                </span>
              </button>
            </li>
          </ul>
        </div>
      </div>

      <button
        type="button"
        class="btn btn-sm btn-secondary btn-soft shrink-0 rounded-xl"
        :disabled="!snapshot || !query.trim() || actorLoading"
        title="仅在手动点击或回车时通过 JavBus / JavDB 反查演员全部作品"
        @click="triggerActorLookup(query)"
      >
        <span v-if="actorLoading" class="loading loading-spinner loading-xs" />
        <span>反查演员</span>
      </button>
    </div>

    <SuperSearchStatusBar
      :syncing="syncing"
      :progress="progress"
      :snapshot="snapshot"
      :av-count="avCount"
      :jav-count="javMap.size"
      :total-folder-count="totalFolderCount"
      :indexed-folder-count="indexedFolderCount"
      :folder-syncing="folderSyncing"
      :folder-progress="folderProgress"
      :last-sync-label="lastSyncLabel"
      :root-folder-count="indexRootFolders.length"
      :actor-loading="actorLoading"
      :actor-progress="actorProgress"
      :actor-lookup-query="actorLookupQuery"
      :actor-entry="actorEntry"
      :actor-reverse-hit-count="actorReverseHitCount"
      :actor-from-cache="actorFromCache"
      :hard-max-pages="HARD_MAX_PAGES"
      :error-message="errorMessage"
      :actor-error="actorError"
      @cancel-sync="cancelSync"
      @cancel-folder-sync="cancelFolderSync"
      @start-folder-sync="startFolderSync"
      @configure-root-folders="configureRootFolders"
      @start-sync="startSync"
      @cancel-actor-lookup="cancelActorLookup"
      @load-more-actor-works="loadMoreActorWorks"
      @refresh-actor-lookup="triggerActorLookup($event, true)"
      @dismiss-actor-error="actorError = ''"
    />

    <!-- 结果区 -->
    <div class="min-h-[260px] flex-1 overflow-y-auto pr-1">
      <!-- 未建索引且未输入关键词 -->
      <div
        v-if="!snapshot && !syncing && !query.trim()"
        class="text-base-content/60 flex h-full min-h-[240px] flex-col items-center justify-center gap-3 text-center"
      >
        <Icon :name="I.SEARCH" class="text-base-content/25 text-4xl" />
        <div class="space-y-1">
          <p class="text-base-content text-sm font-medium">
            一键建立网盘视频索引
          </p>
          <p class="text-xs leading-relaxed">
            通过 115 跨子目录接口仅拉取视频文件（8,000 部约 3–5 秒），零外部风控，支持按演员、标签、导演、番号和文件名毫秒检索；未建库时也可直接输入关键词走 115 原生搜索。
          </p>
        </div>
        <button
          type="button"
          class="btn btn-sm btn-primary rounded-xl"
          @click="startSync('full')"
        >
          立即建立索引
        </button>
      </div>

      <!-- 已建索引但未输入关键词 -->
      <div
        v-else-if="!query.trim()"
        class="text-base-content/55 flex h-full min-h-[220px] flex-col items-center justify-center gap-2 text-center text-xs"
      >
        <p>输入关键词开始本地毫秒级检索</p>
        <p class="text-base-content/45">
          支持 <code class="kbd kbd-xs">@账号</code>、<code class="kbd kbd-xs">of:</code>、<code class="kbd kbd-xs">mf:</code>、<code class="kbd kbd-xs">dir:</code> 前缀 · 快捷键 <kbd class="kbd kbd-xs">Alt</kbd> + <kbd class="kbd kbd-xs">K</kbd> 随时唤起
        </p>
      </div>

      <SuperSearchNativeResults
        v-else-if="nativeManualTriggered || results.length === 0"
        :mode="nativeManualTriggered ? 'manual' : 'fallback'"
        :query="query"
        :has-snapshot="Boolean(snapshot)"
        :has-local-results="results.length > 0"
        :actor-entry="actorEntry"
        :actor-loading="actorLoading"
        :hard-max-pages="HARD_MAX_PAGES"
        :native-loading="nativeLoading"
        :native-error="nativeError"
        :native-searched-query="nativeSearchedQuery"
        :native-results="nativeResults"
        :native-total="nativeTotal"
        :format-size="formatSize"
        :format-duration="formatDuration"
        @back-to-super-search="nativeManualTriggered = false"
        @refresh-native-search="runNativeFallbackSearch(query, true)"
        @play-native-item="playNativeItem"
        @open-folder-by-cid="openFolderByCid"
        @trigger-actor-lookup="triggerActorLookup($event)"
        @load-more-actor-works="loadMoreActorWorks"
      />

      <!-- 匹配结果列表 -->
      <div v-else class="flex flex-col gap-2">
        <div class="text-base-content/55 flex items-center justify-between px-1 text-[11px]">
          <span>
            共匹配 <strong class="text-base-content tabular-nums">{{ results.length }}</strong> 个视频
            <template v-if="results.length > MAX_VISIBLE">（当前显示前 {{ MAX_VISIBLE }} 条）</template>
          </span>
          <button
            type="button"
            class="btn btn-xs btn-ghost rounded-lg"
            :disabled="nativeLoading"
            @click="runNativeFallbackSearch(query, true)"
          >
            {{ nativeLoading ? '原生搜索中…' : '用 115 原生搜索' }}
          </button>
        </div>

        <div
          v-for="item in visibleResults"
          :key="item.video.fid"
          class="bg-base-200/35 hover:bg-base-200/75 border-base-content/8 flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5 transition-colors"
        >
          <div class="min-w-0 flex-1 space-y-1">
            <div class="flex flex-wrap items-center gap-1.5 empty:hidden">
              <span
                v-if="item.platform === 'onlyfans'"
                class="badge badge-info badge-soft badge-xs shrink-0 font-medium whitespace-nowrap"
              >
                OnlyFans
              </span>
              <span
                v-else-if="item.platform === 'myfans'"
                class="badge badge-accent badge-soft badge-xs shrink-0 font-medium whitespace-nowrap"
              >
                MyFans
              </span>
              <span
                v-else-if="item.platform === 'fc2' && !(item.avNumber ?? item.video.avNumber)"
                class="badge badge-secondary badge-soft badge-xs shrink-0 font-medium whitespace-nowrap"
              >
                FC2
              </span>
              <span
                v-if="item.cinemaMeta || item.video.libraryCategory === 'cinema'"
                class="badge badge-accent badge-soft badge-xs shrink-0 font-medium whitespace-nowrap"
              >
                院线
              </span>
              <span
                v-if="item.avNumber !== undefined ? item.avNumber : item.video.avNumber"
                class="badge badge-primary badge-soft badge-xs shrink-0 font-mono font-semibold whitespace-nowrap"
              >
                {{ item.avNumber !== undefined ? item.avNumber : item.video.avNumber }}
              </span>
              <span
                v-if="item.creator"
                class="badge badge-outline badge-xs max-w-44 overflow-hidden text-[11px] whitespace-nowrap"
                :title="formatCreatorLabel(item.creator)"
              >
                <span class="truncate">{{ formatCreatorLabel(item.creator) }}</span>
              </span>
              <span
                v-if="item.video.starred"
                class="badge badge-warning badge-soft badge-xs shrink-0 gap-0.5 font-medium whitespace-nowrap"
                title="已收藏（星标）"
              >
                <Icon :name="I.STAR_FILL" class="text-[11px]" />
                <span>已收藏</span>
              </span>
              <span
                v-for="label in item.video.labels"
                :key="label.id"
                class="badge bg-base-content/10 badge-xs max-w-36 overflow-hidden border-none text-[11px] whitespace-nowrap"
                :style="label.color ? { backgroundColor: label.color } : undefined"
                :title="`网盘标签：${label.name}`"
              >
                <span class="truncate">{{ label.name }}</span>
              </span>
              <span
                v-for="reason in getVisibleReasons(item)"
                :key="`${reason.kind}-${reason.label}`"
                class="badge badge-xs max-w-44 overflow-hidden text-[11px] whitespace-nowrap"
                :class="reason.kind === 'actorReverse' || reason.kind === 'creator'
                  ? 'badge-secondary badge-soft font-medium'
                  : 'badge-ghost'"
                :title="reason.label"
              >
                <span class="truncate">{{ reason.label }}</span>
              </span>
            </div>

            <div
              class="text-base-content min-w-0 truncate text-sm leading-snug font-medium"
              :title="item.javInfo?.title || item.cinemaMeta?.title || item.video.name"
            >
              {{ item.javInfo?.title || item.cinemaMeta?.title || item.video.name }}
            </div>

            <div class="text-base-content/55 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px]">
              <span
                v-if="item.javInfo?.title || item.cinemaMeta?.title"
                class="max-w-full min-w-0 truncate sm:max-w-[360px]"
                :title="item.video.name"
              >
                {{ item.video.name }}
              </span>
              <span v-if="item.video.duration > 0" class="shrink-0 whitespace-nowrap tabular-nums">
                {{ formatDuration(item.video.duration) }}
              </span>
              <span v-if="item.video.size > 0" class="shrink-0 whitespace-nowrap tabular-nums">
                {{ formatSize(item.video.size) }}
              </span>
            </div>
          </div>

          <div class="flex shrink-0 items-center gap-1.5">
            <button
              v-if="resolveLibraryMediaKey(item)"
              type="button"
              class="btn btn-xs btn-ghost shrink-0 rounded-lg"
              title="直达影视库作品详情页"
              @click="openLibraryDetail(item)"
            >
              <Icon :name="I.LIBRARY" class="text-xs" />
              <span>详情</span>
            </button>
            <button
              type="button"
              class="btn btn-xs btn-primary shrink-0 rounded-lg"
              title="使用 MASTER 播放器播放"
              @click="playVideo(item.video)"
            >
              <Icon :name="I.PLAY" class="text-xs" />
              <span>播放</span>
            </button>
            <button
              type="button"
              class="btn btn-xs btn-ghost w-40 justify-start rounded-lg sm:w-48"
              :class="hasFolderPathMatch(item) && 'text-info'"
              :title="folderPaths.getTooltip(item.video.cid, '打开视频所在网盘目录')"
              @click="openFolder(item.video)"
            >
              <Icon :name="I.FOLDER_OPEN" class="shrink-0 text-xs" />
              <span class="min-w-0 truncate">{{ folderPaths.getLabel(item.video.cid) }}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { Share } from '@115master/drive115'
import type { FolderSyncProgress } from '@/utils/driveFolderPath'
import type { JavInfo } from '@/utils/jav/jav'
import type { UnifiedMediaMeta } from '@/utils/mediaIndex/types'
import type {
  ActorFetchProgress,
  ActorReverseMatch,
  ActorSuggestion,
  ActorWorksCacheEntry,
  IndexedVideo,
  IndexProgress,
  SuperSearchResult,
  VideoIndexSnapshot,
} from '@/utils/superSearch'
import { GM_openInTab } from '$'
import { format } from '@115master/utils'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { openIndexFolderPicker } from '@/components/IndexFolderPicker'
import { MASTER_BASE_URL } from '@/constants'
import { I, Icon } from '@/icons'
import { useMediaLibraryStore } from '@/store/mediaLibrary'
import { actressFaceDB } from '@/utils/actressFaceDB'
import { drive115 } from '@/utils/drive115Instance'
import { useFolderPathLabels } from '@/utils/driveFolderPath'
import { normalizeAvNumber } from '@/utils/jav/jav'
import { readAllCachedCinemaMeta } from '@/utils/mediaIndex/cinemaScraper'
import { parseCinemaTitle } from '@/utils/mediaIndex/cinemaTitleParser'
import { goToPlayer } from '@/utils/route'
import {
  fetchActorWorks,
  HARD_MAX_PAGES,
  loadAllCachedJavInfo,
  loadVideoIndexSnapshot,
  normalizeActorKey,
  prepareSuperSearchIndex,
  resolveVideoIdentity,
  searchIndexedVideos,
  syncDriveVideoIndex,
} from '@/utils/superSearch'
import {
  buildNativeFolderUrl,
  buildRootScanPlan,
  getConfiguredIndexRootCids,
  normalizeIndexRootFolders,
  userSettings,
  useUserSetting,
} from '@/utils/userSettings'
import SuperSearchNativeResults from './SuperSearchNativeResults.vue'
import SuperSearchStatusBar from './SuperSearchStatusBar.vue'

const emit = defineEmits<{
  close: []
}>()

const MAX_VISIBLE = 100

const folderPaths = useFolderPathLabels()
const inputRef = ref<HTMLInputElement | null>(null)
const query = ref('')
const searchQuery = shallowRef('')
const isComposing = shallowRef(false)
let searchDebounceTimer: ReturnType<typeof setTimeout> | null = null
const SEARCH_DEBOUNCE_MS = 120
const snapshot = shallowRef<VideoIndexSnapshot | null>(null)
const javMap = shallowRef<Map<string, JavInfo>>(new Map())
const cinemaMetaMap = shallowRef<Map<string, UnifiedMediaMeta>>(new Map())
const syncing = ref(false)
const progress = ref<IndexProgress | null>(null)
const errorMessage = ref('')
let abortController: AbortController | null = null

const folderSyncing = ref(false)
const folderProgress = ref<FolderSyncProgress | null>(null)
let folderAbortController: AbortController | null = null
const indexRootFolders = useUserSetting('indexRootFolders')
const enableCinemaLibrary = useUserSetting('enableCinemaLibrary')
const customSections = useUserSetting('customSections')

const actressDbReady = ref(false)
const inputFocused = ref(false)
const dropdownDismissed = ref(false)
const activeSuggestionIndex = ref(-1)

const actorLoading = ref(false)
const actorLookupQuery = ref('')
const actorProgress = ref<ActorFetchProgress | null>(null)
const actorEntry = shallowRef<ActorWorksCacheEntry | null>(null)
const actorFromCache = ref(false)
const actorError = ref('')
let actorAbortController: AbortController | null = null
let actorRequestId = 0

const nativeResults = shallowRef<Share.Entity.FilesItem[]>([])
const nativeLoading = ref(false)
const nativeError = ref('')
const nativeSearchedQuery = ref('')
const nativeTotal = ref(0)
const nativeManualTriggered = ref(false)
let nativeController: AbortController | null = null
let nativeTimer: ReturnType<typeof setTimeout> | null = null

const folderMap = computed(() => folderPaths.getAllCached())

const uniqueFolderCids = computed(() => {
  if (!snapshot.value)
    return []
  const seen = new Set<string>()
  for (const item of snapshot.value.items) {
    if (item.cid && item.cid !== '0')
      seen.add(item.cid)
  }
  return Array.from(seen)
})

const totalFolderCount = computed(() => uniqueFolderCids.value.length)

const indexedFolderCount = computed(() => {
  let count = 0
  for (const cid of uniqueFolderCids.value) {
    if (folderMap.value.has(cid))
      count += 1
  }
  return count
})

const avCount = computed(() => {
  if (!snapshot.value)
    return 0
  let count = 0
  for (const item of snapshot.value.items) {
    const folder = item.cid && item.cid !== '0' ? folderMap.value.get(item.cid) : undefined
    const identity = resolveVideoIdentity(item, folder)
    if (identity.platform === 'jav' || identity.platform === 'fc2')
      count += 1
  }
  return count
})

const lastSyncLabel = computed(() => {
  if (!snapshot.value?.lastSyncAt)
    return '未知'
  return new Date(snapshot.value.lastSyncAt).toLocaleString()
})

const suggestions = computed<ActorSuggestion[]>(() => {
  if (!actressDbReady.value || searchQuery.value.trim().length < 2)
    return []
  return actressFaceDB.searchActresses(searchQuery.value, 6)
})

const dropdownVisible = computed(() =>
  inputFocused.value && !dropdownDismissed.value && suggestions.value.length > 0,
)

const actorReverse = computed<ActorReverseMatch | null>(() => {
  if (!actorEntry.value || !searchQuery.value.trim())
    return null
  return {
    actorName: actorEntry.value.name,
    source: actorEntry.value.source,
    avNumbers: new Set(actorEntry.value.avNumbers),
    aliases: actorEntry.value.aliases,
  }
})

const preparedIndex = computed(() =>
  snapshot.value
    ? prepareSuperSearchIndex(snapshot.value.items, javMap.value, folderMap.value, cinemaMetaMap.value)
    : null,
)

const results = computed(() => {
  if (!snapshot.value || !preparedIndex.value)
    return []
  if (!searchQuery.value.trim())
    return []
  return searchIndexedVideos(searchQuery.value, snapshot.value.items, javMap.value, {
    actorReverse: actorReverse.value,
    folderMap: folderMap.value,
    cinemaMetaMap: cinemaMetaMap.value,
    preparedIndex: preparedIndex.value,
  })
})

const libraryFidToMediaKey = computed(() => {
  const map = new Map<string, string>()
  try {
    const libraryStore = useMediaLibraryStore()
    for (const entry of libraryStore.entries) {
      for (const file of entry.files)
        map.set(file.fid, entry.mediaKey)
    }
  }
  catch {
    // 非 Pinia 挂载上下文中忽略
  }
  return map
})

const actorReverseHitCount = computed(() =>
  results.value.filter(item => item.reasons.some(reason => reason.kind === 'actorReverse')).length,
)

const visibleResults = computed(() => results.value.slice(0, MAX_VISIBLE))

watch(
  [visibleResults, nativeResults],
  ([localItems, nativeItems]) => {
    folderPaths.prefetch([
      ...localItems.map(item => item.video.cid),
      ...nativeItems.map(item => item.pid ?? ''),
    ])
  },
  { immediate: true },
)

function formatSize(bytes: number): string {
  return format.fileSize(bytes)
}

function formatDuration(seconds: number): string {
  return format.duration(seconds)
}

function matchesActiveActor(nextQuery: string): boolean {
  const trimmed = nextQuery.trim()
  if (!trimmed)
    return false
  const nextKey = normalizeActorKey(trimmed)
  if (!nextKey)
    return false
  if (actorLookupQuery.value && normalizeActorKey(actorLookupQuery.value) === nextKey)
    return true
  if (!actorEntry.value)
    return false
  return actorEntry.value.actorKey === nextKey
    || normalizeActorKey(actorEntry.value.name) === nextKey
    || actorEntry.value.aliases.some(alias => normalizeActorKey(alias) === nextKey)
}

function clearActorState() {
  actorAbortController?.abort()
  actorAbortController = null
  actorRequestId += 1
  actorLoading.value = false
  actorProgress.value = null
  actorEntry.value = null
  actorFromCache.value = false
  actorError.value = ''
  actorLookupQuery.value = ''
}

function scheduleSearchQuery(nextQuery: string, immediate = false) {
  if (searchDebounceTimer) {
    clearTimeout(searchDebounceTimer)
    searchDebounceTimer = null
  }
  if (immediate || !nextQuery) {
    searchQuery.value = nextQuery
    return
  }
  if (isComposing.value)
    return
  searchDebounceTimer = setTimeout(() => {
    searchDebounceTimer = null
    searchQuery.value = nextQuery
  }, SEARCH_DEBOUNCE_MS)
}

function onCompositionEnd() {
  isComposing.value = false
  scheduleSearchQuery(query.value, false)
}

watch(query, (nextQuery) => {
  activeSuggestionIndex.value = -1
  scheduleSearchQuery(nextQuery)
  if (!matchesActiveActor(nextQuery))
    clearActorState()

  if (nativeTimer) {
    clearTimeout(nativeTimer)
    nativeTimer = null
  }
  nativeController?.abort()
  nativeController = null
  nativeLoading.value = false
  nativeResults.value = []
  nativeError.value = ''
  nativeSearchedQuery.value = ''
  nativeTotal.value = 0
  nativeManualTriggered.value = false
})

async function runNativeFallbackSearch(rawKeyword: string, manual = false) {
  const trimmed = rawKeyword.trim()
  if (!trimmed)
    return

  if (nativeTimer) {
    clearTimeout(nativeTimer)
    nativeTimer = null
  }
  nativeController?.abort()
  const controller = new AbortController()
  nativeController = controller

  if (manual)
    nativeManualTriggered.value = true
  nativeLoading.value = true
  nativeError.value = ''

  try {
    const res = await drive115.file.searchFiles({
      aid: 1,
      cid: '0',
      search_value: trimmed,
      show_dir: 1,
      offset: 0,
      limit: 50,
      format: 'json',
    }, controller.signal)

    if (controller.signal.aborted)
      return

    if (!res.state) {
      nativeError.value = res.error || '115 原生搜索失败'
      nativeResults.value = []
      nativeTotal.value = 0
    }
    else {
      const items = res.data ?? []
      nativeResults.value = items
      nativeTotal.value = Number(res.count) || items.length
      nativeSearchedQuery.value = trimmed
    }
  }
  catch (error) {
    if (controller.signal.aborted || (error instanceof DOMException && error.name === 'AbortError'))
      return
    nativeError.value = error instanceof Error ? error.message : '115 原生搜索请求异常'
    nativeResults.value = []
    nativeTotal.value = 0
  }
  finally {
    if (nativeController === controller) {
      nativeLoading.value = false
      nativeController = null
    }
  }
}

watch(
  [() => query.value.trim(), () => results.value.length, actorLoading],
  ([trimmed, localCount, isActorLoading]) => {
    if (nativeTimer) {
      clearTimeout(nativeTimer)
      nativeTimer = null
    }
    if (!trimmed || trimmed.length < 2 || localCount > 0 || isActorLoading)
      return
    if (/^(?:of|onlyfans|mf|myfans|fc2|jav|av|dir|folder):$/i.test(trimmed))
      return
    if (nativeSearchedQuery.value === trimmed && !nativeError.value)
      return

    nativeTimer = setTimeout(() => {
      nativeTimer = null
      void runNativeFallbackSearch(trimmed, false)
    }, 450)
  },
)

function onInputFocus() {
  inputFocused.value = true
  dropdownDismissed.value = false
}

function onInputBlur() {
  inputFocused.value = false
  activeSuggestionIndex.value = -1
}

function onInputChange() {
  dropdownDismissed.value = false
}

function clearQuery() {
  query.value = ''
  scheduleSearchQuery('', true)
  dropdownDismissed.value = false
  activeSuggestionIndex.value = -1
  inputRef.value?.focus()
}

function selectSuggestion(item: ActorSuggestion) {
  actorLookupQuery.value = item.name
  query.value = item.name
  scheduleSearchQuery(item.name, true)
  dropdownDismissed.value = true
  activeSuggestionIndex.value = -1
  void triggerActorLookup(item.name)
}

function isNonJavLookupQuery(raw: string): boolean {
  const trimmed = raw.trim()
  if (!trimmed)
    return true
  if (trimmed.startsWith('@'))
    return true
  if (/^(?:of|onlyfans|mf|myfans|fc2|dir|folder):/i.test(trimmed))
    return true
  if (/^(?:only\s*fans|myfans|マイファン[ズス])$/i.test(trimmed))
    return true
  return false
}

function handleInputKeydown(event: KeyboardEvent) {
  if (event.key === 'ArrowDown' && dropdownVisible.value) {
    event.preventDefault()
    activeSuggestionIndex.value = (activeSuggestionIndex.value + 1) % suggestions.value.length
    return
  }

  if (event.key === 'ArrowUp' && dropdownVisible.value) {
    event.preventDefault()
    const total = suggestions.value.length
    activeSuggestionIndex.value = activeSuggestionIndex.value <= 0
      ? total - 1
      : activeSuggestionIndex.value - 1
    return
  }

  if (event.key === 'Escape' && dropdownVisible.value) {
    event.preventDefault()
    event.stopPropagation()
    dropdownDismissed.value = true
    activeSuggestionIndex.value = -1
    return
  }

  if (event.key === 'Enter') {
    if (dropdownVisible.value && activeSuggestionIndex.value >= 0) {
      const selected = suggestions.value[activeSuggestionIndex.value]
      if (selected) {
        event.preventDefault()
        selectSuggestion(selected)
        return
      }
    }
    if (snapshot.value && query.value.trim()) {
      event.preventDefault()
      scheduleSearchQuery(query.value, true)
      dropdownDismissed.value = true
      if (!isNonJavLookupQuery(query.value))
        void triggerActorLookup(query.value)
    }
  }
}

async function triggerActorLookup(rawName: string, forceRefresh = false) {
  const targetName = rawName.trim()
  if (!targetName || !snapshot.value)
    return

  actorAbortController?.abort()
  const controller = new AbortController()
  actorAbortController = controller
  const requestId = ++actorRequestId

  actorLookupQuery.value = targetName
  actorLoading.value = true
  actorError.value = ''
  actorProgress.value = {
    source: 'javbus',
    page: 0,
    maxPages: 5,
    collected: 0,
    stage: 'searching',
  }

  try {
    const result = await fetchActorWorks(targetName, {
      forceRefresh,
      signal: controller.signal,
      onProgress: (nextProgress) => {
        if (requestId === actorRequestId)
          actorProgress.value = nextProgress
      },
    })
    if (requestId !== actorRequestId)
      return
    actorEntry.value = result.entry
    actorFromCache.value = result.fromCache
  }
  catch (error) {
    if (requestId !== actorRequestId)
      return
    if (error instanceof DOMException && error.name === 'AbortError')
      return
    actorError.value = error instanceof Error ? error.message : '演员作品在线反查失败'
  }
  finally {
    if (requestId === actorRequestId) {
      actorLoading.value = false
      actorProgress.value = null
      actorAbortController = null
    }
  }
}

async function loadMoreActorWorks() {
  const existing = actorEntry.value
  if (!existing || actorLoading.value)
    return

  actorAbortController?.abort()
  const controller = new AbortController()
  actorAbortController = controller
  const requestId = ++actorRequestId

  actorLookupQuery.value = existing.name
  actorLoading.value = true
  actorError.value = ''
  actorProgress.value = {
    source: existing.source,
    page: existing.fetchedPages + 1,
    maxPages: Math.min(existing.fetchedPages + 5, HARD_MAX_PAGES),
    collected: existing.avNumbers.length,
    stage: 'fetching',
  }

  try {
    const result = await fetchActorWorks(existing.name, {
      existingEntry: existing,
      signal: controller.signal,
      onProgress: (nextProgress) => {
        if (requestId === actorRequestId)
          actorProgress.value = nextProgress
      },
    })
    if (requestId !== actorRequestId)
      return
    actorEntry.value = result.entry
    actorFromCache.value = result.fromCache
  }
  catch (error) {
    if (requestId !== actorRequestId)
      return
    if (error instanceof DOMException && error.name === 'AbortError')
      return
    actorError.value = error instanceof Error ? error.message : '加载更多作品失败'
  }
  finally {
    if (requestId === actorRequestId) {
      actorLoading.value = false
      actorProgress.value = null
      actorAbortController = null
    }
  }
}

function cancelActorLookup() {
  actorAbortController?.abort()
}

async function refreshLocalData() {
  const [loadedSnapshot, loadedJavMap, loadedCinemaMetaMap] = await Promise.all([
    loadVideoIndexSnapshot(),
    loadAllCachedJavInfo(),
    readAllCachedCinemaMeta(),
  ])
  snapshot.value = loadedSnapshot
  javMap.value = loadedJavMap
  cinemaMetaMap.value = loadedCinemaMetaMap
}

async function configureRootFolders() {
  const prevCids = getConfiguredIndexRootCids(indexRootFolders.value)
  const picked = await openIndexFolderPicker({
    initialFolders: indexRootFolders.value,
  })
  if (picked === null)
    return
  indexRootFolders.value = picked
  const nextCids = getConfiguredIndexRootCids(picked)
  const changed = prevCids.length !== nextCids.length
    || prevCids.some(cid => !nextCids.includes(cid))
  if (changed && snapshot.value)
    await startSync('full')
}

async function startSync(mode: 'full' | 'incremental') {
  if (syncing.value)
    return
  if (!snapshot.value && normalizeIndexRootFolders(indexRootFolders.value).length === 0) {
    const picked = await openIndexFolderPicker({
      title: '选择初次索引与刮削目录',
      description: '可多选一个或多个影视目录以加快索引并减少杂项误刮削；不选择直接确认（或取消）将默认扫描全盘。',
      initialFolders: [],
    })
    if (picked !== null)
      indexRootFolders.value = picked
  }
  errorMessage.value = ''
  syncing.value = true
  progress.value = { pages: 0, fetched: 0, total: 0, mode }
  abortController = new AbortController()
  const scanPlan = buildRootScanPlan({
    indexRootFolders: indexRootFolders.value,
    enableCinemaLibrary: enableCinemaLibrary.value,
    customSections: customSections.value,
  })
  try {
    snapshot.value = await syncDriveVideoIndex({
      mode,
      scanTargets: scanPlan.targets,
      rootConfigSignature: scanPlan.signature,
      signal: abortController.signal,
      onProgress: (nextProgress) => {
        progress.value = nextProgress
      },
    })
    if (isMasterApp()) {
      try {
        const libraryStore = useMediaLibraryStore()
        if (libraryStore.initialized)
          void libraryStore.init({ refreshIfInitialized: true })
      }
      catch {
        // ignore if Pinia is not mounted
      }
    }
    const [loadedJavMap, loadedCinemaMetaMap] = await Promise.all([
      loadAllCachedJavInfo(),
      readAllCachedCinemaMeta(),
    ])
    javMap.value = loadedJavMap
    cinemaMetaMap.value = loadedCinemaMetaMap
  }
  catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      errorMessage.value = '已取消索引同步'
    }
    else {
      errorMessage.value = error instanceof Error ? error.message : '同步索引失败，请确认已登录 115 网盘'
    }
  }
  finally {
    syncing.value = false
    abortController = null
  }
}

function cancelSync() {
  abortController?.abort()
}

async function startFolderSync() {
  if (folderSyncing.value || uniqueFolderCids.value.length === 0)
    return
  errorMessage.value = ''
  folderSyncing.value = true
  folderProgress.value = {
    resolved: indexedFolderCount.value,
    total: totalFolderCount.value,
    cached: indexedFolderCount.value,
    failed: 0,
  }
  folderAbortController = new AbortController()
  try {
    await folderPaths.syncCids(uniqueFolderCids.value, {
      signal: folderAbortController.signal,
      onProgress: (nextProgress) => {
        folderProgress.value = nextProgress
      },
    })
  }
  catch (error) {
    if (!(error instanceof DOMException && error.name === 'AbortError'))
      errorMessage.value = error instanceof Error ? error.message : '目录索引失败'
  }
  finally {
    folderSyncing.value = false
    folderAbortController = null
  }
}

function cancelFolderSync() {
  folderAbortController?.abort()
}

function formatCreatorLabel(creator: { name?: string, handle?: string }): string {
  if (!creator.name)
    return `@${creator.handle ?? ''}`
  if (creator.handle && creator.name.toLowerCase() !== creator.handle.toLowerCase())
    return `${creator.name} (@${creator.handle})`
  return creator.name
}

function getVisibleReasons(item: (typeof results.value)[number]) {
  return item.reasons.filter(reason => reason.kind !== 'folderPath')
}

function hasFolderPathMatch(item: (typeof results.value)[number]): boolean {
  return item.reasons.some(reason => reason.kind === 'folderPath')
}

function isMasterApp(): boolean {
  return window.location.pathname.startsWith(new URL(MASTER_BASE_URL).pathname)
}

async function openVideoByPreference(pickCode: string) {
  if (userSettings.value.playerOpenMode === 'newTab') {
    await goToPlayer({ pickCode }, true)
    return
  }

  if (isMasterApp() && window.location.hash.startsWith('#/library')) {
    try {
      useMediaLibraryStore().openPlayerOverlay(pickCode)
      return
    }
    catch {
      // 非 Pinia 挂载上下文中回退路由跳转
    }
  }

  await goToPlayer({ pickCode }, !isMasterApp())
}

async function playVideo(video: IndexedVideo) {
  await openVideoByPreference(video.pickCode)
  emit('close')
}

async function playNativeItem(pickCode: string) {
  await openVideoByPreference(pickCode)
  emit('close')
}

function openFolderByCid(cid: string) {
  const url = buildNativeFolderUrl(cid)
  GM_openInTab(url, { active: true })
  emit('close')
}

async function openFolder(video: IndexedVideo) {
  openFolderByCid(video.cid)
}

function resolveLibraryMediaKey(item: SuperSearchResult): string | null {
  const matchedFromStore = libraryFidToMediaKey.value.get(item.video.fid)
  if (matchedFromStore)
    return matchedFromStore
  if (item.cinemaMeta?.mediaKey)
    return item.cinemaMeta.mediaKey
  const av = item.avNumber !== undefined ? item.avNumber : item.video.avNumber
  if (av) {
    const normalized = normalizeAvNumber(av)
    if (normalized)
      return `jav:${normalized}`
  }
  if (item.video.libraryCategory === 'cinema') {
    const parsed = parseCinemaTitle(item.video.name, folderMap.value.get(item.video.cid)?.name)
    if (parsed.normalizedKey)
      return `${parsed.mediaType}:${parsed.normalizedKey}${parsed.year ? `:${parsed.year}` : ''}`
  }
  return null
}

function openLibraryDetail(item: SuperSearchResult) {
  const mediaKey = resolveLibraryMediaKey(item)
  if (!mediaKey)
    return
  const detailHash = `#/library/detail/${encodeURIComponent(mediaKey)}`
  if (isMasterApp()) {
    window.location.hash = detailHash
  }
  else {
    GM_openInTab(`${MASTER_BASE_URL}${detailHash}`, { active: true })
  }
  emit('close')
}

onMounted(async () => {
  void actressFaceDB.init()
    .then(() => {
      actressDbReady.value = true
    })
    .catch(() => {})

  await refreshLocalData()
  await nextTick()
  inputRef.value?.focus()
})

onBeforeUnmount(() => {
  if (searchDebounceTimer)
    clearTimeout(searchDebounceTimer)
  abortController?.abort()
  folderAbortController?.abort()
  actorAbortController?.abort()
  nativeController?.abort()
  if (nativeTimer)
    clearTimeout(nativeTimer)
})
</script>
