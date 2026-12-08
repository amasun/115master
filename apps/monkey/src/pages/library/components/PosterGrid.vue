<template>
  <div class="relative min-h-[60vh] w-full px-(--main-content-gutter) pb-16">
    <!-- 顶部加载进度条 -->
    <Progress :active="store.initializing || store.indexing" />

    <!-- 索引错误态 -->
    <div v-if="store.indexError && entries.length === 0" class="flex min-h-[50vh] items-center justify-center">
      <StatusFeedback
        status="error"
        retry-label="重新同步"
        v-bind="errorFeedback(store.indexError)"
        @retry="store.syncIndex()"
      />
    </div>

    <!-- 首次拉取全盘索引加载态 -->
    <div
      v-else-if="(store.initializing || store.indexing) && entries.length === 0"
      class="flex min-h-[50vh] flex-col items-center justify-center gap-3 text-[#A1A1AA]"
    >
      <Icon :name="I.LOADING" class="animate-spin text-3xl text-[#B6F508]" />
      <p class="text-sm font-medium text-[#F4F4F5]">
        {{ store.indexing ? '正在同步 115 网盘全盘视频索引...' : '正在加载本地影视库缓存...' }}
      </p>
      <p v-if="store.indexing && store.indexProgress.fetched > 0" class="text-xs text-[#71717A] tabular-nums">
        已扫描 {{ store.indexProgress.fetched }} / {{ store.indexProgress.total || '...' }} 部视频
      </p>
    </div>

    <!-- 空状态 -->
    <div
      v-else-if="entries.length === 0"
      class="flex min-h-[50vh] flex-col items-center justify-center gap-3"
    >
      <Empty
        :description="isEmptyPlaylistView ? '该片单暂无作品，可在海报墙右键卡片、开启批量操作或在详情页将影片加入片单' : (store.filter.view === 'cinema' && store.cinemaCount === 0 ? '尚未配置院线影视目录' : emptyDescription)"
        size="lg"
      />
      <div v-if="isEmptyPlaylistView && activePlaylist" class="flex flex-wrap items-center justify-center gap-2">
        <Button
          variant="soft"
          size="sm"
          class="rounded-full"
          @click="store.openEditPlaylistDialog(activePlaylist.id)"
        >
          编辑片单
        </Button>
        <Button
          color="primary"
          size="sm"
          class="rounded-full"
          @click="store.setView('all')"
        >
          浏览全部作品
        </Button>
      </div>
      <div v-else-if="store.filter.view === 'cinema' && store.cinemaCount === 0" class="flex flex-wrap items-center justify-center gap-2">
        <Button
          color="primary"
          size="sm"
          class="rounded-full"
          @click="store.configureCategoryFolders('cinema')"
        >
          选择院线影视目录
        </Button>
      </div>
      <div v-else-if="store.entries.length > 0" class="flex flex-wrap items-center justify-center gap-2">
        <Button
          v-if="store.totalVisibleEntryCount > 0"
          variant="soft"
          size="sm"
          class="rounded-full"
          @click="store.resetFilters()"
        >
          清除筛选条件
        </Button>
        <Button
          v-if="store.hideAdVideos && store.adEntryCount > 0"
          :variant="store.totalVisibleEntryCount === 0 ? 'soft' : 'ghost'"
          size="sm"
          class="rounded-full"
          @click="store.hideAdVideos = false"
        >
          显示疑似广告视频
        </Button>
      </div>
      <Button
        v-else
        color="primary"
        size="sm"
        class="rounded-full"
        @click="store.syncIndex()"
      >
        立即同步索引
      </Button>
    </div>

    <!-- 分页海报网格 -->
    <div v-else ref="trackRef" class="flex w-full flex-col gap-6">
      <div
        ref="virtualContainerRef"
        class="relative w-full"
        :style="{ height: `${isActive ? rowVirtualizer.getTotalSize() : frozenTotalSize}px` }"
      >
        <div
          v-for="vRow in virtualItems"
          :key="String(vRow.key)"
          :data-index="vRow.index"
          class="absolute top-0 left-0 w-full"
          :style="{
            transform: `translateY(${vRow.start - rowVirtualizer.options.scrollMargin}px)`,
          }"
        >
          <div
            v-if="virtualRows[vRow.index]?.type === 'header'"
            class="flex h-10 items-center gap-3 pb-2"
          >
            <div class="flex shrink-0 items-center gap-2.5">
              <span
                v-if="virtualRows[vRow.index]?.badge"
                class="rounded-md border border-[#8B5CF6]/25 bg-[#8B5CF6]/15 px-2 py-0.5 text-[11px] font-medium text-[#C4B5FD]"
              >
                {{ virtualRows[vRow.index]?.badge }}
              </span>
              <span class="text-lg font-bold tracking-tight text-[#F4F4F5]">
                {{ virtualRows[vRow.index]?.title }}
              </span>
              <span
                v-if="virtualRows[vRow.index]?.count !== undefined"
                class="text-xs text-[#71717A] tabular-nums"
              >
                {{ virtualRows[vRow.index]?.count }} 部
              </span>
            </div>
            <div class="h-px flex-1 bg-white/[0.06]" />
          </div>

          <div
            v-else-if="virtualRows[vRow.index]?.type === 'cards'"
            class="grid w-full"
            :style="{
              gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
              gap: `${gap}px`,
              height: `${estimatedCardRowHeight}px`,
              paddingBottom: `${gap}px`,
            }"
          >
            <PosterCard
              v-for="entry in virtualRows[vRow.index]?.entries ?? []"
              :key="entry.mediaKey"
              :entry="entry"
              :aspect-mode="effectiveAspectMode"
              :selectable="store.wallSelectionMode"
              :selected="selectedMediaKeys.has(entry.mediaKey)"
              @toggle-select="toggleSelect(entry.mediaKey)"
              @select-click="handleCardSelectClick(entry.mediaKey, $event)"
              @open-context-menu="openCardContextMenu"
            />
          </div>
        </div>
      </div>

      <!-- 底部分页切换与每页数量控制 -->
      <div
        v-if="entries.length >= WALL_PAGE_SIZE_OPTIONS[0]"
        class="mt-4 flex flex-col items-center gap-3"
      >
        <Pagination
          surface="floating"
          :current-page="store.wallPage"
          :current-page-size="store.wallPageSize"
          :total="entries.length"
          :page-size-options="WALL_PAGE_SIZE_OPTIONS"
          :show-size-changer="true"
          :show-quick-jumper="true"
          :labels="paginationLabels"
          :on-current-page-change="handlePageChange"
          :on-page-size-change="handlePageSizeChange"
        />
        <div class="text-base-content/55 flex flex-wrap items-center justify-center gap-3 text-xs tabular-nums">
          <span>第 {{ store.wallPage }} / {{ store.wallTotalPages }} 页 · 共 {{ entries.length }} 部</span>
          <label
            v-if="store.wallTotalPages > 1 && store.wallTotalPages <= 500"
            class="inline-flex items-center gap-1.5 md:hidden"
          >
            <span>跳转</span>
            <select
              :value="store.wallPage"
              aria-label="跳转页码"
              class="select select-ghost select-xs bg-base-200/70 rounded-full tabular-nums"
              @change="handleMobilePageChange"
            >
              <option
                v-for="page in store.wallTotalPages"
                :key="page"
                :value="page"
              >
                第 {{ page }} 页
              </option>
            </select>
          </label>
          <label class="inline-flex items-center gap-1.5 md:hidden">
            <span>每页</span>
            <select
              :value="store.wallPageSize"
              aria-label="每页显示数量"
              class="select select-ghost select-xs bg-base-200/70 rounded-full"
              @change="handleMobilePageSizeChange"
            >
              <option
                v-for="size in WALL_PAGE_SIZE_OPTIONS"
                :key="size"
                :value="size"
              >
                {{ size }} 部
              </option>
            </select>
          </label>
        </div>
      </div>
    </div>

    <!-- 底部悬浮批量整理操作栏 -->
    <div
      v-if="store.wallSelectionMode"
      class="ui-z-elevated pointer-events-none fixed right-0 bottom-16 left-[calc(var(--sider-width)+var(--rail2-width,0px))] flex justify-center px-4"
    >
      <div class="ui-glass-panel pointer-events-auto flex flex-wrap items-center gap-2 rounded-full px-4 py-2 shadow-xl">
        <span class="px-1 text-xs text-[#F4F4F5] tabular-nums">
          已选 <strong>{{ selectedMediaKeys.size }}</strong> 部 · {{ selectedFiles.length }} 个文件
        </span>
        <Button
          variant="ghost"
          size="xs"
          class="rounded-full"
          @click="selectCurrentPage"
        >
          全选当前页
        </Button>
        <Button
          variant="ghost"
          size="xs"
          class="rounded-full"
          :disabled="selectedMediaKeys.size === 0"
          @click="clearSelection"
        >
          取消全选
        </Button>
        <span class="h-4 w-px bg-white/10" aria-hidden="true" />
        <Button
          size="xs"
          variant="soft"
          color="primary"
          class="gap-1 rounded-full"
          :disabled="selectedEntries.length === 0"
          @click="openBatchAddToPlaylist"
        >
          <Icon :name="I.PLAYLIST" class="text-xs" />
          <span>加入片单</span>
        </Button>
        <Button
          v-if="activePlaylist"
          size="xs"
          variant="soft"
          class="gap-1 rounded-full"
          :disabled="selectedEntries.length === 0"
          @click="handleBatchRemoveFromPlaylist"
        >
          <Icon :name="I.BACKSPACE" class="text-xs" />
          <span>移出此片单</span>
        </Button>
        <Button
          v-if="canMergeToCollection"
          size="xs"
          variant="soft"
          color="primary"
          class="gap-1 rounded-full"
          :disabled="!canTriggerMergeCollection"
          @click="openMergeCollectionDialog"
        >
          <Icon :name="I.FOLDER_OPEN" class="text-xs" />
          <span>合并为合集</span>
        </Button>
        <Button
          size="xs"
          color="primary"
          class="gap-1 rounded-full"
          :disabled="selectedFiles.length === 0"
          @click="handleBatchMove"
        >
          <Icon :name="I.MOVE" class="text-xs" />
          <span>批量移动</span>
        </Button>
        <Button
          v-if="hasPhysicalSectionFolders"
          size="xs"
          variant="soft"
          class="gap-1 rounded-full"
          :disabled="selectedFiles.length === 0"
          @click="handleBatchMoveToSection"
        >
          <Icon :name="I.FOLDER_OPEN" class="text-xs" />
          <span>移到栏目目录</span>
        </Button>
        <Button
          size="xs"
          variant="soft"
          class="gap-1 rounded-full"
          :disabled="selectedFiles.length === 0"
          @click="handleBatchTag"
        >
          <Icon :name="I.TAG" class="text-xs" />
          <span>批量打标签</span>
        </Button>
        <Button
          size="xs"
          variant="soft"
          class="gap-1 rounded-full"
          :disabled="selectedFiles.length === 0"
          @click="handleBatchStar"
        >
          <Icon :name="I.STAR" class="text-xs" />
          <span>批量星标</span>
        </Button>
        <Button
          size="xs"
          variant="soft"
          class="gap-1 rounded-full"
          :disabled="selectedEntries.length === 0"
          @click="handleBatchMarkNonJunk"
        >
          <Icon :name="I.TOAST_SUCCESS" class="text-xs" />
          <span>标为非垃圾</span>
        </Button>
        <Button
          size="xs"
          color="error"
          variant="soft"
          class="gap-1 rounded-full"
          :disabled="selectedFiles.length === 0"
          @click="handleBatchDelete"
        >
          <Icon :name="I.DELETE" class="text-xs" />
          <span>批量删除</span>
        </Button>
        <Button
          variant="ghost"
          size="xs"
          class="rounded-full"
          @click="exitSelectionMode"
        >
          退出
        </Button>
      </div>
    </div>
    <!-- 合并为合集弹窗 -->
    <MergeCollectionDialog
      v-model:open="mergeCollectionDialogOpen"
      :entries="selectedEntries"
      :scope="mergeCollectionScope"
      :section-id="mergeCollectionSectionId"
      :existing-collections="currentViewManualCollections"
      @merged="handleManualCollectionMerged"
    />
    <!-- 共享作品右键菜单 -->
    <ActionMenu
      aria-label="作品操作"
      :groups="cardMenuGroups"
      :open="cardMenuOpen"
      :position="cardMenuPosition"
      @update:open="cardMenuOpen = $event"
    />
  </div>
</template>

<script setup lang="ts">
import type { ActionMenuGroup, PaginationLabels } from '@115master/ui'
import type { LibraryEntry, ManualCollectionScope } from '@/utils/mediaIndex'
import { ActionMenu, Button, Empty, Pagination, Progress, StatusFeedback } from '@115master/ui'
import { useWindowVirtualizer } from '@tanstack/vue-virtual'
import { useEventListener, useResizeObserver } from '@vueuse/core'
import { computed, h, nextTick, onActivated, onDeactivated, onMounted, onUnmounted, reactive, ref, shallowRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useAppDialog } from '@/app/dialog'
import { useToast } from '@/components'
import { syncReactiveSet, useDragMultiSelect } from '@/hooks/useDragMultiSelect'
import { I, Icon } from '@/icons'
import { useLibraryFileActions } from '@/pages/library/useLibraryFileActions'
import { useMediaLibraryStore } from '@/store/mediaLibrary'
import { actionIcon } from '@/utils/action'
import { folderPathResolver } from '@/utils/driveFolderPath'
import { errorFeedback } from '@/utils/errorFeedback'
import { parseCollectionMediaKey } from '@/utils/mediaIndex'
import MergeCollectionDialog from './MergeCollectionDialog.vue'
import PosterCard from './PosterCard.vue'
import {
  buildWallPageSections,
  sliceWallPage,
  WALL_PAGE_SIZE_OPTIONS,
} from './wallPagination'

const router = useRouter()
const store = useMediaLibraryStore()
const dialog = useAppDialog()
const toast = useToast()
const fileActions = useLibraryFileActions()
const trackRef = ref<HTMLElement>()
const virtualContainerRef = ref<HTMLElement>()
const containerWidth = shallowRef(960)
const virtualScrollMargin = shallowRef(0)
const selectedMediaKeys = reactive(new Set<string>())
const cardMenuOpen = shallowRef(false)
const cardMenuPosition = shallowRef({ x: 0, y: 0 })
const activeMenuEntry = shallowRef<LibraryEntry | null>(null)

const entries = computed(() => store.filteredEntries)
const pagedEntries = computed(() =>
  sliceWallPage(entries.value, store.wallPage, store.wallPageSize),
)
const selectedEntries = computed(() =>
  entries.value.filter(entry => selectedMediaKeys.has(entry.mediaKey)),
)
const selectedFiles = computed(() =>
  selectedEntries.value.flatMap(entry => entry.files),
)

const mergeCollectionDialogOpen = shallowRef(false)
const activePlaylist = computed(() => {
  if (!store.filter.view.startsWith('playlist:'))
    return undefined
  const id = store.filter.view.slice('playlist:'.length)
  return store.playlists.find(item => item.id === id)
})
const isEmptyPlaylistView = computed(() =>
  Boolean(activePlaylist.value && (store.playlistCounts[activePlaylist.value.id] ?? 0) === 0),
)
const mergeCollectionScope = computed<ManualCollectionScope>(() =>
  store.filter.view === 'cinema' ? 'cinema' : 'jav',
)
const mergeCollectionSectionId = computed(() =>
  store.filter.view.startsWith('section:')
    ? store.filter.view.slice('section:'.length)
    : undefined,
)
const currentViewManualCollections = computed(() =>
  store.manualCollections.filter((col) => {
    if (mergeCollectionSectionId.value)
      return col.sectionId === mergeCollectionSectionId.value
    return !col.sectionId && col.scope === mergeCollectionScope.value
  }),
)
const canMergeToCollection = computed(() =>
  store.filter.view === 'all'
  || store.filter.view === 'cinema'
  || store.filter.view.startsWith('section:'),
)
const canTriggerMergeCollection = computed(() =>
  selectedEntries.value.length >= 2
  || (selectedEntries.value.length >= 1 && currentViewManualCollections.value.length > 0),
)

function openMergeCollectionDialog() {
  if (!canTriggerMergeCollection.value)
    return
  mergeCollectionDialogOpen.value = true
}

function handleManualCollectionMerged() {
  exitSelectionMode()
}

const paginationLabels: PaginationLabels = {
  previousPage: '上一页',
  nextPage: '下一页',
  jumpToPage: '跳转页码',
  pageSize: '每页显示数量',
  pageSizeUnit: '部 / 页',
}

const emptyDescription = computed(() => {
  if (store.entries.length === 0)
    return '暂未索引到网盘视频'
  if (store.totalVisibleEntryCount === 0 && store.hideAdVideos)
    return '当前索引中的视频均被判定为疑似广告并已隐藏'
  return '没有符合当前筛选条件的作品'
})

const gap = computed(() => {
  if (store.density === 'compact')
    return 12
  if (store.density === 'relaxed')
    return 20
  return 16
})

const effectiveAspectMode = computed<'landscape' | 'portrait'>(() =>
  store.filter.view === 'cinema' ? 'portrait' : store.aspectMode,
)

const columns = computed(() => {
  const width = Math.max(280, containerWidth.value)
  const targetWidth = effectiveAspectMode.value === 'portrait'
    ? store.density === 'compact' ? 148 : store.density === 'relaxed' ? 220 : 180
    : store.density === 'compact' ? 210 : store.density === 'relaxed' ? 320 : 256
  return Math.max(1, Math.floor((width + gap.value) / (targetWidth + gap.value)))
})

const sections = computed(() =>
  buildWallPageSections({
    allEntries: entries.value,
    pageEntries: pagedEntries.value,
    view: store.filter.view,
    sortBy: store.filter.sortBy,
    sortAsc: store.filter.sortAsc,
  }),
)

interface VirtualWallRow {
  type: 'header' | 'cards'
  key: string
  title?: string
  count?: number
  badge?: string
  entries?: LibraryEntry[]
}

const activeVirtualRows = computed<VirtualWallRow[]>(() => {
  const colCount = Math.max(1, columns.value)
  const rows: VirtualWallRow[] = []

  for (const section of sections.value) {
    if (section.title) {
      rows.push({
        type: 'header',
        key: `${store.wallPage}:hdr:${section.key}`,
        title: section.title,
        count: section.count,
        badge: section.badge,
      })
    }
    for (let i = 0; i < section.entries.length; i += colCount) {
      const slice = section.entries.slice(i, i + colCount)
      rows.push({
        type: 'cards',
        key: `${store.wallPage}:row:${section.key}:${slice[0]?.mediaKey ?? i}`,
        entries: slice,
      })
    }
  }
  return rows
})

const isActive = shallowRef(true)
const frozenRows = shallowRef<VirtualWallRow[]>([])
const frozenTotalSize = shallowRef(0)

const virtualRows = computed<VirtualWallRow[]>(() =>
  isActive.value ? activeVirtualRows.value : frozenRows.value,
)

const estimatedCardRowHeight = computed(() => {
  const colCount = Math.max(1, columns.value)
  const totalGap = gap.value * Math.max(0, colCount - 1)
  const cardWidth = Math.max(120, (containerWidth.value - totalGap) / colCount)
  const innerWidth = Math.max(100, cardWidth - 16)
  const coverHeight = effectiveAspectMode.value === 'portrait'
    ? innerWidth * 1.5
    : innerWidth * (2 / 3)
  const metaHeight = store.filter.view === 'cinema' ? 128 : 150
  return Math.round(coverHeight + metaHeight + gap.value)
})

const rowVirtualizer = useWindowVirtualizer(computed(() => ({
  count: activeVirtualRows.value.length,
  estimateSize: index => activeVirtualRows.value[index]?.type === 'header' ? 48 : estimatedCardRowHeight.value,
  overscan: 1,
  enabled: isActive.value,
  scrollMargin: virtualScrollMargin.value,
  getItemKey: index => `${activeVirtualRows.value[index]?.type ?? 'row'}-${index}`,
})))

type VirtualRowItem = ReturnType<typeof rowVirtualizer.value.getVirtualItems>[number]
const frozenVirtualItems = shallowRef<VirtualRowItem[]>([])
const virtualItems = computed(() =>
  isActive.value ? rowVirtualizer.value.getVirtualItems() : frozenVirtualItems.value,
)

watch(estimatedCardRowHeight, () => {
  if (isActive.value)
    rowVirtualizer.value.measure()
})

function updateMetrics() {
  if (!isActive.value || !trackRef.value)
    return
  const width = trackRef.value.clientWidth
  if (width <= 0)
    return
  containerWidth.value = width
  if (virtualContainerRef.value) {
    const rect = virtualContainerRef.value.getBoundingClientRect()
    virtualScrollMargin.value = Math.max(0, Math.round(rect.top + window.scrollY))
  }
}

async function editCardMediaNote(entry: LibraryEntry) {
  const currentNote = store.getMediaNote(entry.mediaKey)
  const displayTitle = currentNote || entry.meta?.title || entry.externalId || entry.files[0]?.name || ''
  const draft = ref(currentNote)
  const syncToDrive = ref(true)
  const confirmed = await dialog.confirm({
    title: '编辑片名备注',
    confirmText: '保存',
    cancelText: '取消',
    content: () => h('div', { class: 'flex flex-col gap-2.5 py-1 text-sm' }, [
      h('p', { class: 'text-base-content/75 line-clamp-2 text-xs' }, displayTitle),
      h('input', {
        type: 'text',
        class: 'input input-sm input-bordered w-full rounded-xl',
        placeholder: '输入片名备注，留空即清除',
        value: draft.value,
        autofocus: true,
        onInput: (event: Event) => {
          draft.value = (event.target as HTMLInputElement).value
        },
      }),
      h('label', { class: 'flex cursor-pointer items-center gap-2 text-xs text-base-content/75' }, [
        h('input', {
          type: 'checkbox',
          class: 'checkbox checkbox-xs border-white/25 checked:border-zinc-200 checked:bg-zinc-200 checked:text-zinc-950',
          checked: syncToDrive.value,
          onChange: (event: Event) => {
            syncToDrive.value = (event.target as HTMLInputElement).checked
          },
        }),
        h('span', '同时写入 115 文件原生备注（自动保留打点数据）'),
      ]),
    ]),
  })
  if (!confirmed)
    return
  const res = await store.setMediaNote(entry.mediaKey, draft.value, {
    syncToDriveFileIds: syncToDrive.value ? entry.files.map(file => file.fid) : [],
    background: true,
    onSynced: (syncRes) => {
      if (syncRes.truncated)
        toast.warning('本地备注已保存，但超出 115 文件备注长度上限未能同步远端')
      else if (syncRes.failedCount > 0)
        toast.warning('本地备注已保存，部分文件同步 115 备注失败')
      else if (syncRes.syncedCount > 0)
        toast.success('已同步片名备注至 115 文件备注')
    },
  })
  if (res.queued)
    toast.info('已保存片名备注，正在后台同步至 115 备注')
  else
    toast.success(draft.value.trim() ? '已保存片名备注' : '已清除片名备注')
}

const baseCardMenuGroups = fileActions.buildFileMenuGroups(
  () => activeMenuEntry.value?.files[0],
  {
    onPlay: () => {
      const pickCode = activeMenuEntry.value?.files[0]?.pickCode
      if (pickCode)
        store.openPlayerOverlay(pickCode)
    },
    onOpenDetail: () => {
      const mediaKey = activeMenuEntry.value?.mediaKey
      if (mediaKey)
        void router.push({ name: 'library-detail', params: { mediaKey } })
    },
    onChangeCover: () => {
      const mediaKey = activeMenuEntry.value?.mediaKey
      if (mediaKey)
        store.openCoverPicker(mediaKey)
    },
    onMove: () => {
      if (activeMenuEntry.value)
        void fileActions.moveEntries([activeMenuEntry.value])
    },
  },
)

const hasPhysicalSectionFolders = computed(() =>
  store.customSections.some(section => section.folders.length > 0),
)

const cardMenuGroups = computed<ActionMenuGroup[]>(() => {
  const entry = activeMenuEntry.value
  const currentNote = entry ? store.getMediaNote(entry.mediaKey) : ''
  const entryPlaylists = entry ? store.getEntryPlaylists(entry.mediaKey) : []
  const [first, ...rest] = baseCardMenuGroups
  const playlistItems = [
    {
      id: 'add-to-playlist',
      label: entryPlaylists.length > 0 ? `加入 / 管理片单 (${entryPlaylists.length})…` : '加入片单…',
      leading: actionIcon(I.PLAYLIST),
      onSelect: () => {
        if (entry)
          store.openAddToPlaylistDialog([entry])
      },
    },
    ...(hasPhysicalSectionFolders.value && entry
      ? [{
          id: 'quick-move-to-section',
          label: '快捷移到物理栏目目录…',
          leading: actionIcon(I.FOLDER_OPEN),
          onSelect: () => {
            void fileActions.moveEntriesToSectionDialog([entry])
          },
        }]
      : []),
    ...(activePlaylist.value
      ? [{
          id: 'remove-from-current-playlist',
          label: '从当前片单移出',
          leading: actionIcon(I.BACKSPACE),
          onSelect: () => {
            if (!entry || !activePlaylist.value)
              return
            store.removeEntriesFromPlaylist(activePlaylist.value.id, [entry])
            toast.success(`已从片单「${activePlaylist.value.name}」移出`)
          },
        }]
      : []),
  ]
  const noteItem = {
    id: 'edit-media-note',
    label: currentNote ? '编辑片名备注' : '添加片名备注',
    leading: actionIcon(I.DOCUMENT),
    onSelect: () => {
      if (entry)
        void editCardMediaNote(entry)
    },
  }
  const parsedCollection = entry ? parseCollectionMediaKey(entry.mediaKey) : null
  const primaryCid = entry?.files[0]?.cid
  const nonJunkItems = entry
    ? (parsedCollection?.kind === 'folder'
        ? [{
            id: 'toggle-non-junk-folder-collection',
            label: store.isDirectNonJunkFolder(parsedCollection.id) ? '取消目录非垃圾标记' : '将此合集目录标为非垃圾',
            leading: actionIcon(I.FOLDER_OPEN),
            onSelect: () => {
              if (store.isDirectNonJunkFolder(parsedCollection.id)) {
                store.unmarkFoldersAsNonJunk([parsedCollection.id])
                toast.success('已取消该合集目录的非垃圾标记')
              }
              else {
                const info = folderPathResolver.getCached(parsedCollection.id)
                store.markFoldersAsNonJunk([{
                  cid: parsedCollection.id,
                  name: info?.name || entry.meta?.title,
                  path: info?.fullPath,
                }])
                toast.success('已将该合集目录标为非垃圾（含子目录）')
              }
            },
          }]
        : [
            {
              id: 'toggle-non-junk-files',
              label: entry.files.every(file => store.isNonJunkFile(file.fid)) ? '取消非垃圾视频标记' : '标记为非垃圾视频',
              leading: actionIcon(I.TOAST_SUCCESS),
              onSelect: () => {
                const allMarked = entry.files.every(file => store.isNonJunkFile(file.fid))
                if (allMarked) {
                  store.unmarkFilesAsNonJunk(entry.files.map(file => file.fid))
                  toast.success('已取消非垃圾视频标记')
                }
                else {
                  store.markFilesAsNonJunk(entry.files.map(file => ({
                    fid: file.fid,
                    cid: file.cid,
                    name: file.name,
                  })))
                  toast.success('已标记为非垃圾视频，后续筛选不再列为垃圾')
                }
              },
            },
            ...(primaryCid && primaryCid !== '0'
              ? [{
                  id: 'toggle-non-junk-parent-folder',
                  label: store.isDirectNonJunkFolder(primaryCid) ? '取消所在目录非垃圾标记' : '将所在目录标为非垃圾',
                  leading: actionIcon(I.FOLDER_OPEN),
                  onSelect: () => {
                    if (store.isDirectNonJunkFolder(primaryCid)) {
                      store.unmarkFoldersAsNonJunk([primaryCid])
                      toast.success('已取消所在目录的非垃圾标记')
                    }
                    else {
                      const info = folderPathResolver.getCached(primaryCid)
                      store.markFoldersAsNonJunk([{
                        cid: primaryCid,
                        name: info?.name,
                        path: info?.fullPath,
                      }])
                      toast.success('已将所在目录标为非垃圾（含子目录）')
                    }
                  },
                }]
              : []),
          ])
    : []
  return first
    ? [[...first, ...playlistItems, noteItem, ...nonJunkItems], ...rest]
    : [[...playlistItems, noteItem, ...nonJunkItems], ...rest]
})

function openCardContextMenu(event: MouseEvent, entry: LibraryEntry) {
  if (!entry.files[0])
    return
  activeMenuEntry.value = entry
  cardMenuPosition.value = { x: event.clientX, y: event.clientY }
  cardMenuOpen.value = true
}

function scrollToTop() {
  if (typeof window !== 'undefined')
    window.scrollTo({ top: 0, behavior: 'auto' })
}

function handlePageChange(page: number) {
  store.setWallPage(page)
  scrollToTop()
}

function handlePageSizeChange(size: number) {
  store.setWallPageSize(size)
  scrollToTop()
}

function handleMobilePageSizeChange(event: Event) {
  const value = Number((event.target as HTMLSelectElement).value)
  handlePageSizeChange(value)
}

function handleMobilePageChange(event: Event) {
  const value = Number((event.target as HTMLSelectElement).value)
  handlePageChange(value)
}

let enteredViaDrag = false

const dragSelect = useDragMultiSelect({
  container: () => virtualContainerRef.value,
  orderedKeys: () => pagedEntries.value.map(entry => entry.mediaKey),
  getSelectedKeys: () => selectedMediaKeys,
  setSelectedKeys: next => syncReactiveSet(selectedMediaKeys, next),
  onDragStart: () => {
    enteredViaDrag = !store.wallSelectionMode
    if (!store.wallSelectionMode)
      store.setWallSelectionMode(true)
  },
  onDragEnd: ({ totalSelected }) => {
    if (enteredViaDrag && totalSelected === 0)
      store.setWallSelectionMode(false)
    enteredViaDrag = false
  },
})

function toggleSelect(mediaKey: string) {
  if (selectedMediaKeys.has(mediaKey))
    selectedMediaKeys.delete(mediaKey)
  else
    selectedMediaKeys.add(mediaKey)
}

function handleCardSelectClick(mediaKey: string, event: MouseEvent) {
  if (!store.wallSelectionMode)
    store.setWallSelectionMode(true)
  dragSelect.selectItemClick(mediaKey, event)
}

function selectCurrentPage() {
  for (const entry of pagedEntries.value)
    selectedMediaKeys.add(entry.mediaKey)
}

function clearSelection() {
  selectedMediaKeys.clear()
  dragSelect.resetAnchor()
}

function exitSelectionMode() {
  store.setWallSelectionMode(false)
  selectedMediaKeys.clear()
  dragSelect.resetAnchor()
}

function openBatchAddToPlaylist() {
  if (selectedEntries.value.length === 0)
    return
  store.openAddToPlaylistDialog(selectedEntries.value)
}

function handleBatchRemoveFromPlaylist() {
  if (!activePlaylist.value || selectedEntries.value.length === 0)
    return
  const removed = store.removeEntriesFromPlaylist(activePlaylist.value.id, selectedEntries.value)
  if (removed > 0)
    toast.success(`已从片单「${activePlaylist.value.name}」移出 ${removed} 部作品`)
  exitSelectionMode()
}

async function handleBatchMove() {
  const moved = await fileActions.moveEntries(selectedEntries.value)
  if (moved)
    exitSelectionMode()
}

async function handleBatchMoveToSection() {
  const moved = await fileActions.moveEntriesToSectionDialog(selectedEntries.value)
  if (moved)
    exitSelectionMode()
}

async function handleBatchTag() {
  await fileActions.tagFilesBatch(selectedFiles.value, () => exitSelectionMode())
}

async function handleBatchStar() {
  const starred = await fileActions.starFilesBatch(selectedFiles.value, true)
  if (starred)
    exitSelectionMode()
}

function handleBatchMarkNonJunk() {
  if (selectedEntries.value.length === 0)
    return
  const folderTargets: Array<{ cid: string, name?: string, path?: string }> = []
  const fileTargets: Array<{ fid: string, cid?: string, name?: string }> = []
  for (const entry of selectedEntries.value) {
    const parsed = parseCollectionMediaKey(entry.mediaKey)
    if (parsed?.kind === 'folder') {
      const info = folderPathResolver.getCached(parsed.id)
      folderTargets.push({
        cid: parsed.id,
        name: info?.name || entry.meta?.title,
        path: info?.fullPath,
      })
    }
    for (const file of entry.files)
      fileTargets.push({ fid: file.fid, cid: file.cid, name: file.name })
  }
  if (folderTargets.length > 0)
    store.markFoldersAsNonJunk(folderTargets)
  if (fileTargets.length > 0)
    store.markFilesAsNonJunk(fileTargets)
  toast.success(`已将所选 ${selectedEntries.value.length} 部作品标记为非垃圾`)
  exitSelectionMode()
}

async function handleBatchDelete() {
  const deleted = await fileActions.deleteFilesBatch(selectedFiles.value)
  if (deleted)
    exitSelectionMode()
}

watch(() => store.wallSelectionMode, (active) => {
  if (!active) {
    selectedMediaKeys.clear()
    dragSelect.resetAnchor()
  }
})

watch(() => store.filter.view, () => {
  exitSelectionMode()
})

let activePageKeys = new Set<string>()

watch(
  pagedEntries,
  (list) => {
    const nextKeys = new Set(list.map(entry => entry.mediaKey))
    activePageKeys.forEach((key) => {
      if (!nextKeys.has(key))
        store.cancelScrape(key)
    })
    activePageKeys = nextKeys
  },
  { immediate: true },
)

watch(
  () => virtualRows.value.length,
  () => {
    void nextTick().then(updateMetrics)
  },
)

onMounted(() => {
  updateMetrics()
})

onActivated(() => {
  isActive.value = true
  void nextTick().then(updateMetrics)
})

onDeactivated(() => {
  cardMenuOpen.value = false
  frozenRows.value = activeVirtualRows.value
  frozenVirtualItems.value = rowVirtualizer.value.getVirtualItems()
  frozenTotalSize.value = rowVirtualizer.value.getTotalSize()
  isActive.value = false
  activePageKeys.forEach(key => store.cancelScrape(key))
})

onUnmounted(() => {
  activePageKeys.forEach(key => store.cancelScrape(key))
  activePageKeys.clear()
})

useResizeObserver(trackRef, updateMetrics)
useEventListener(window, 'resize', updateMetrics)
useEventListener(window, 'keydown', (event: KeyboardEvent) => {
  if (event.key !== 'Escape' || !store.wallSelectionMode)
    return
  if (cardMenuOpen.value || mergeCollectionDialogOpen.value || store.playerOverlayPickCode)
    return
  if (document.querySelector('dialog[open], [role="dialog"]'))
    return
  event.preventDefault()
  exitSelectionMode()
})
</script>
