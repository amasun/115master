<template>
  <!-- 手动切换为 115 原生搜索结果（替换超级搜索内容） -->
  <div
    v-if="mode === 'manual'"
    class="flex flex-col gap-2"
  >
    <div class="text-base-content/55 flex flex-wrap items-center justify-between gap-2 px-1 text-[11px]">
      <div class="flex items-center gap-2">
        <span class="badge badge-info badge-soft badge-xs font-medium">115 原生搜索</span>
        <span v-if="!nativeLoading && !nativeError" class="tabular-nums">
          匹配 {{ nativeTotal }} 条{{ nativeResults.length < nativeTotal ? `（显示前 ${nativeResults.length} 条）` : '' }}
        </span>
      </div>
      <div class="flex items-center gap-1.5">
        <button
          v-if="hasLocalResults"
          type="button"
          class="btn btn-xs btn-ghost rounded-lg"
          @click="emit('backToSuperSearch')"
        >
          返回超级搜索
        </button>
        <button
          type="button"
          class="btn btn-xs btn-ghost rounded-lg"
          :disabled="nativeLoading"
          @click="emit('refreshNativeSearch')"
        >
          {{ nativeLoading ? '原生搜索中…' : '刷新' }}
        </button>
      </div>
    </div>

    <div v-if="nativeLoading" class="text-base-content/60 flex items-center gap-2 py-4 text-xs">
      <span class="loading loading-spinner loading-xs text-info" />
      <span>正在调用 115 原生搜索「{{ query.trim() }}」…</span>
    </div>

    <div v-else-if="nativeError" class="alert alert-warning py-2 text-xs">
      <span>{{ nativeError }}</span>
    </div>

    <div v-else-if="nativeResults.length === 0" class="text-base-content/50 py-6 text-center text-xs">
      115 原生搜索未找到匹配的文件或目录
    </div>

    <div v-else class="flex flex-col gap-1.5">
      <div
        v-for="item in nativeResults"
        :key="`manual-${item.fc === 1 ? item.fid : item.cid}`"
        class="bg-base-200/35 hover:bg-base-200/75 border-base-content/8 flex items-center justify-between gap-3 rounded-xl border px-3 py-2 transition-colors"
      >
        <div class="min-w-0 flex-1 space-y-0.5">
          <div class="flex items-center gap-1.5">
            <span
              class="badge badge-xs shrink-0"
              :class="item.fc === 0 ? 'badge-warning badge-soft' : item.iv === 1 ? 'badge-primary badge-soft' : 'badge-ghost'"
            >
              {{ item.fc === 0 ? '目录' : item.iv === 1 ? '视频' : '文件' }}
            </span>
            <span class="text-base-content truncate text-sm font-medium" :title="item.n">
              {{ item.n }}
            </span>
          </div>
          <div class="text-base-content/55 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] tabular-nums">
            <span v-if="item.fc === 1 && Number(item.s) > 0">{{ formatSize(Number(item.s)) }}</span>
            <span v-if="item.fc === 1 && Number(item.play_long) > 0">{{ formatDuration(Number(item.play_long)) }}</span>
            <span v-if="Number(item.tu || item.t) > 0">{{ format.dateTime(Number(item.tu || item.t)) }}</span>
          </div>
        </div>

        <div class="flex shrink-0 items-center gap-1.5">
          <button
            v-if="item.fc === 1 && item.iv === 1 && item.pc"
            type="button"
            class="btn btn-xs btn-primary rounded-lg"
            title="使用 MASTER 播放器播放"
            @click="emit('playNativeItem', item.pc)"
          >
            <Icon :name="I.PLAY" class="text-xs" />
            <span>播放</span>
          </button>
          <button
            type="button"
            class="btn btn-xs btn-ghost w-40 justify-start rounded-lg sm:w-48"
            :title="folderPaths.getNativeItemDisplay(item).tooltip"
            @click="emit('openFolderByCid', item.fc === 0 ? item.cid : item.pid)"
          >
            <Icon :name="I.FOLDER_OPEN" class="shrink-0 text-xs" />
            <span class="min-w-0 truncate">{{ folderPaths.getNativeItemDisplay(item).label }}</span>
          </button>
        </div>
      </div>
    </div>
  </div>

  <!-- 本地无匹配结果：展示空态与 115 原生搜索兜底 -->
  <div
    v-else
    class="flex flex-col gap-3"
  >
    <div class="text-base-content/55 flex flex-col items-center justify-center gap-2 rounded-xl py-4 text-center text-xs">
      <p class="text-base-content/80 text-sm font-medium">
        {{ hasSnapshot ? `本地索引未找到与「${query.trim()}」匹配的视频` : `尚未建立本地视频索引，已尝试 115 原生搜索「${query.trim()}」` }}
      </p>
      <p v-if="hasSnapshot && !actorEntry && !actorLoading">
        本地索引与已缓存元数据中暂无匹配；若搜索的是演员名，可点击下方按钮在线反查其作品表。
      </p>
      <p v-else-if="actorEntry">
        已对照 {{ actorEntry.source === 'javbus' ? 'JavBus' : 'JavDB' }} 的 {{ actorEntry.avNumbers.length }} 部作品，当前本地网盘索引暂无命中。
      </p>
      <div class="flex flex-wrap items-center justify-center gap-2">
        <button
          v-if="hasSnapshot && !actorLoading && !actorEntry"
          type="button"
          class="btn btn-xs btn-secondary rounded-lg"
          @click="emit('triggerActorLookup', query)"
        >
          在线反查「{{ query.trim() }}」
        </button>
        <button
          v-if="actorEntry?.hasMore && actorEntry.fetchedPages < hardMaxPages && !actorLoading"
          type="button"
          class="btn btn-xs btn-outline rounded-lg"
          @click="emit('loadMoreActorWorks')"
        >
          继续加载更多作品
        </button>
        <button
          type="button"
          class="btn btn-xs btn-outline rounded-lg"
          :disabled="nativeLoading"
          @click="emit('refreshNativeSearch')"
        >
          {{ nativeLoading ? '正在原生搜索…' : '刷新 115 原生搜索' }}
        </button>
      </div>
    </div>

    <!-- 115 原生搜索兜底结果 -->
    <div
      v-if="nativeLoading || nativeError || nativeSearchedQuery"
      class="bg-base-200/30 border-base-content/10 flex flex-col gap-2 rounded-xl border p-3"
    >
      <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div class="flex items-center gap-2">
          <span class="badge badge-info badge-soft badge-xs font-medium">115 原生搜索兜底</span>
          <span v-if="!nativeLoading && !nativeError" class="text-base-content/60 text-[11px] tabular-nums">
            匹配 {{ nativeTotal }} 条{{ nativeResults.length < nativeTotal ? `（显示前 ${nativeResults.length} 条）` : '' }}
          </span>
        </div>
      </div>

      <div v-if="nativeLoading" class="text-base-content/60 flex items-center gap-2 py-3 text-xs">
        <span class="loading loading-spinner loading-xs text-info" />
        <span>正在调用 115 原生搜索「{{ query.trim() }}」…</span>
      </div>

      <div v-else-if="nativeError" class="alert alert-warning py-2 text-xs">
        <span>{{ nativeError }}</span>
      </div>

      <div v-else-if="nativeResults.length === 0" class="text-base-content/50 py-2 text-center text-xs">
        115 原生搜索也未找到匹配的文件或目录
      </div>

      <div v-else class="flex flex-col gap-1.5">
        <div
          v-for="item in nativeResults"
          :key="item.fc === 1 ? item.fid : item.cid"
          class="bg-base-100/50 hover:bg-base-200/70 border-base-content/8 flex items-center justify-between gap-3 rounded-xl border px-3 py-2 transition-colors"
        >
          <div class="min-w-0 flex-1 space-y-0.5">
            <div class="flex items-center gap-1.5">
              <span
                class="badge badge-xs shrink-0"
                :class="item.fc === 0 ? 'badge-warning badge-soft' : item.iv === 1 ? 'badge-primary badge-soft' : 'badge-ghost'"
              >
                {{ item.fc === 0 ? '目录' : item.iv === 1 ? '视频' : '文件' }}
              </span>
              <span class="text-base-content truncate text-sm font-medium" :title="item.n">
                {{ item.n }}
              </span>
            </div>
            <div class="text-base-content/55 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] tabular-nums">
              <span v-if="item.fc === 1 && Number(item.s) > 0">{{ formatSize(Number(item.s)) }}</span>
              <span v-if="item.fc === 1 && Number(item.play_long) > 0">{{ formatDuration(Number(item.play_long)) }}</span>
              <span v-if="Number(item.tu || item.t) > 0">{{ format.dateTime(Number(item.tu || item.t)) }}</span>
            </div>
          </div>

          <div class="flex shrink-0 items-center gap-1.5">
            <button
              v-if="item.fc === 1 && item.iv === 1 && item.pc"
              type="button"
              class="btn btn-xs btn-primary rounded-lg"
              title="使用 MASTER 播放器播放"
              @click="emit('playNativeItem', item.pc)"
            >
              <Icon :name="I.PLAY" class="text-xs" />
              <span>播放</span>
            </button>
            <button
              type="button"
              class="btn btn-xs btn-ghost w-40 justify-start rounded-lg sm:w-48"
              :title="folderPaths.getNativeItemDisplay(item).tooltip"
              @click="emit('openFolderByCid', item.fc === 0 ? item.cid : item.pid)"
            >
              <Icon :name="I.FOLDER_OPEN" class="shrink-0 text-xs" />
              <span class="min-w-0 truncate">{{ folderPaths.getNativeItemDisplay(item).label }}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { Share } from '@115master/drive115'
import type { ActorWorksCacheEntry } from '@/utils/superSearch'
import { format } from '@115master/utils'
import { I, Icon } from '@/icons'
import { useFolderPathLabels } from '@/utils/driveFolderPath'

defineProps<{
  mode: 'manual' | 'fallback'
  query: string
  hasSnapshot: boolean
  hasLocalResults: boolean
  actorEntry: ActorWorksCacheEntry | null
  actorLoading: boolean
  hardMaxPages: number
  nativeLoading: boolean
  nativeError: string
  nativeSearchedQuery: string
  nativeResults: Share.Entity.FilesItem[]
  nativeTotal: number
  formatSize: (bytes: number) => string
  formatDuration: (seconds: number) => string
}>()

const emit = defineEmits<{
  backToSuperSearch: []
  refreshNativeSearch: []
  playNativeItem: [pickCode: string]
  openFolderByCid: [cid: string]
  triggerActorLookup: [name: string]
  loadMoreActorWorks: []
}>()

const folderPaths = useFolderPathLabels()
</script>
