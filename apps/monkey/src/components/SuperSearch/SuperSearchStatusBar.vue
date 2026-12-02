<template>
  <!-- 索引状态栏 -->
  <div class="bg-base-200/45 border-base-content/10 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs">
    <div class="text-base-content/75 flex flex-wrap items-center gap-x-3 gap-y-1">
      <template v-if="syncing">
        <span class="loading loading-spinner loading-xs text-primary" />
        <span>
          正在{{ progress?.mode === 'incremental' ? '增量更新' : '全量扫描' }}网盘视频…
          已拉取 {{ progress?.fetched ?? 0 }}
          <template v-if="progress && progress.total > 0"> / {{ progress.total }}</template>
          （第 {{ progress?.pages ?? 0 }} 页）
        </span>
      </template>
      <template v-else-if="snapshot">
        <span>
          已索引 <strong class="text-base-content tabular-nums">{{ snapshot.items.length }}</strong> 个视频
        </span>
        <span class="text-base-content/55">
          识别番号 <strong class="text-base-content/80 tabular-nums">{{ avCount }}</strong> 部
        </span>
        <span class="text-base-content/55">
          本地元数据 <strong class="text-base-content/80 tabular-nums">{{ javCount }}</strong> 部
        </span>
        <span v-if="totalFolderCount > 0" class="text-base-content/55">
          目录 <strong class="text-base-content/80 tabular-nums">{{ indexedFolderCount }}/{{ totalFolderCount }}</strong>
        </span>
        <span v-if="folderSyncing" class="text-secondary flex items-center gap-1">
          <span class="loading loading-spinner loading-xs" />
          <span>
            正在索引目录 {{ folderProgress?.resolved ?? indexedFolderCount }} / {{ folderProgress?.total ?? totalFolderCount }}
          </span>
        </span>
        <span class="text-base-content/45">
          更新于 {{ lastSyncLabel }}
        </span>
      </template>
      <template v-else>
        <span class="text-base-content/65">尚未建立本地网盘视频索引（仅扫描视频，自动忽略其他文件）</span>
      </template>
    </div>

    <div class="flex items-center gap-1.5">
      <template v-if="syncing">
        <button
          type="button"
          class="btn btn-xs btn-outline btn-error rounded-lg"
          @click="emit('cancelSync')"
        >
          取消
        </button>
      </template>
      <template v-else>
        <button
          v-if="folderSyncing"
          type="button"
          class="btn btn-xs btn-outline btn-error rounded-lg"
          @click="emit('cancelFolderSync')"
        >
          取消目录索引
        </button>
        <button
          v-else-if="snapshot && indexedFolderCount < totalFolderCount"
          type="button"
          class="btn btn-xs btn-secondary btn-soft rounded-lg"
          title="按安全节流速度解析父目录路径，支持按目录搜索与自动识别 OnlyFans / MyFans 目录，可随时取消并断点续传"
          @click="emit('startFolderSync')"
        >
          <Icon :name="I.FOLDER_OPEN" class="text-xs" />
          <span>索引目录</span>
        </button>
        <button
          v-if="snapshot"
          type="button"
          class="btn btn-xs btn-ghost rounded-lg"
          title="选择索引与刮削根目录（支持多选，不选默认全盘）"
          @click="emit('configureRootFolders')"
        >
          <Icon :name="I.FOLDER_OPEN" class="text-xs" />
          <span>{{ rootFolderCount > 0 ? `${rootFolderCount} 个目录` : '全盘' }}</span>
        </button>
        <button
          type="button"
          class="btn btn-xs btn-primary rounded-lg"
          @click="emit('startSync', snapshot ? 'incremental' : 'full')"
        >
          <Icon :name="I.RESTART" class="text-xs" />
          <span>{{ snapshot ? '增量更新' : '建立索引' }}</span>
        </button>
        <button
          v-if="snapshot"
          type="button"
          class="btn btn-xs btn-ghost rounded-lg"
          title="全量重新扫描网盘视频索引"
          @click="emit('startSync', 'full')"
        >
          全量重建
        </button>
      </template>
    </div>
  </div>

  <!-- 通道 A：在线演员反查状态条 -->
  <div
    v-if="snapshot && (actorLoading || actorEntry)"
    class="bg-secondary/8 border-secondary/20 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs"
  >
    <div class="text-base-content/80 flex flex-wrap items-center gap-x-2.5 gap-y-1">
      <template v-if="actorLoading">
        <span class="loading loading-spinner loading-xs text-secondary" />
        <span v-if="actorProgress?.stage === 'searching'">
          正在从 {{ actorProgress.source === 'javbus' ? 'JavBus' : 'JavDB' }} 搜索演员「{{ actorLookupQuery }}」…
        </span>
        <span v-else>
          正在从 {{ actorProgress?.source === 'javdb' ? 'JavDB' : 'JavBus' }} 拉取「{{ actorLookupQuery }}」作品表（第 {{ actorProgress?.page ?? 1 }} / {{ actorProgress?.maxPages ?? 5 }} 页，已收集 {{ actorProgress?.collected ?? 0 }} 部）…
        </span>
      </template>
      <template v-else-if="actorEntry">
        <span class="badge badge-secondary badge-soft badge-xs font-medium">
          {{ actorEntry.source === 'javbus' ? 'JavBus' : 'JavDB' }}
        </span>
        <span>
          演员 <strong class="text-base-content">{{ actorEntry.name }}</strong> 已收录
          <strong class="text-base-content tabular-nums">{{ actorEntry.avNumbers.length }}</strong> 部作品（{{ actorEntry.fetchedPages }} 页）
        </span>
        <span class="text-base-content/60">
          · 网盘命中 <strong class="text-secondary tabular-nums">{{ actorReverseHitCount }}</strong> 部
        </span>
        <span v-if="actorFromCache" class="badge badge-ghost badge-xs text-[11px]">
          7天缓存
        </span>
      </template>
    </div>

    <div class="flex items-center gap-1.5">
      <template v-if="actorLoading">
        <button
          type="button"
          class="btn btn-xs btn-outline btn-error rounded-lg"
          @click="emit('cancelActorLookup')"
        >
          取消
        </button>
      </template>
      <template v-else-if="actorEntry">
        <button
          v-if="actorEntry.hasMore && actorEntry.fetchedPages < hardMaxPages"
          type="button"
          class="btn btn-xs btn-secondary btn-outline rounded-lg"
          @click="emit('loadMoreActorWorks')"
        >
          加载更多
        </button>
        <button
          type="button"
          class="btn btn-xs btn-ghost rounded-lg"
          title="跳过 7 天缓存重新抓取该演员作品"
          @click="emit('refreshActorLookup', actorEntry.name)"
        >
          刷新
        </button>
      </template>
    </div>
  </div>

  <!-- 错误提示 -->
  <div
    v-if="errorMessage"
    class="alert alert-error py-2 text-xs"
  >
    <span>{{ errorMessage }}</span>
  </div>

  <!-- 通道 A 警告提示（不遮挡本地通道 B/C 结果） -->
  <div
    v-if="actorError"
    class="alert alert-warning flex items-center justify-between gap-2 py-2 text-xs"
  >
    <span>{{ actorError }}（下方仍显示本地缓存与文件名匹配结果）</span>
    <button
      type="button"
      class="btn btn-ghost btn-xs"
      @click="emit('dismissActorError')"
    >
      忽略
    </button>
  </div>
</template>

<script setup lang="ts">
import type { FolderSyncProgress } from '@/utils/driveFolderPath'
import type {
  ActorFetchProgress,
  ActorWorksCacheEntry,
  IndexProgress,
  VideoIndexSnapshot,
} from '@/utils/superSearch'
import { I, Icon } from '@/icons'

defineProps<{
  syncing: boolean
  progress: IndexProgress | null
  snapshot: VideoIndexSnapshot | null
  avCount: number
  javCount: number
  totalFolderCount: number
  indexedFolderCount: number
  folderSyncing: boolean
  folderProgress: FolderSyncProgress | null
  lastSyncLabel: string
  rootFolderCount: number
  actorLoading: boolean
  actorProgress: ActorFetchProgress | null
  actorLookupQuery: string
  actorEntry: ActorWorksCacheEntry | null
  actorReverseHitCount: number
  actorFromCache: boolean
  hardMaxPages: number
  errorMessage: string
  actorError: string
}>()

const emit = defineEmits<{
  cancelSync: []
  cancelFolderSync: []
  startFolderSync: []
  configureRootFolders: []
  startSync: [mode: 'full' | 'incremental']
  cancelActorLookup: []
  loadMoreActorWorks: []
  refreshActorLookup: [name: string]
  dismissActorError: []
}>()
</script>
