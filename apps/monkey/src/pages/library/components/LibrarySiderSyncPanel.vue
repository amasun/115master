<template>
  <!-- 底部网盘索引与元数据刮削控制 -->
  <div class="mb-2.5 flex shrink-0 flex-col gap-2.5">
    <!-- 网盘索引分组（增量同步 + 全量同步） -->
    <div class="flex flex-col gap-1">
      <div class="text-base-content/55 flex items-center justify-between px-1 text-[11px]">
        <span>网盘索引</span>
        <span v-if="store.indexing" class="text-primary tabular-nums">
          同步 {{ store.indexProgress.fetched }}/{{ store.indexProgress.total || '...' }}
        </span>
        <span v-else class="inline-flex items-center gap-1 tabular-nums">
          <span
            :title="store.hideAdVideos && store.adEntryCount > 0 ? `共索引 ${store.entries.length} 部，已隐藏 ${store.adEntryCount} 部疑似广告` : undefined"
          >
            {{ store.totalVisibleEntryCount }} 部
          </span>
          <Tooltip placement="right">
            <template #content>
              <div v-if="libraryDurationStats" class="flex w-72 flex-col gap-2 p-1 text-left text-xs leading-relaxed">
                <div class="flex items-center justify-between gap-4 border-b border-white/10 pb-1.5 text-[13px] font-medium">
                  <span>预估总时长</span>
                  <span class="tabular-nums">{{ libraryDurationStats.totalLabel }}</span>
                </div>
                <div
                  v-for="item in libraryDurationStats.categories"
                  :key="item.key"
                  class="flex items-center justify-between gap-4 text-xs opacity-85"
                >
                  <span>{{ item.label }} ({{ item.count }})</span>
                  <span class="tabular-nums">{{ item.durationLabel }}</span>
                </div>
                <div class="flex flex-col items-start gap-1 border-t border-white/10 pt-2 text-left">
                  <div class="flex items-baseline gap-2">
                    <span class="text-[11px] opacity-65">片库称号</span>
                    <span class="text-warning text-sm font-semibold tracking-wide">
                      {{ libraryDurationStats.persona.title }}
                    </span>
                  </div>
                  <p class="text-left text-xs leading-relaxed opacity-90">
                    {{ libraryDurationStats.persona.tagline }}
                  </p>
                </div>
                <p v-if="libraryDurationStats.missingCount > 0" class="border-t border-white/10 pt-1.5 text-left text-[11px] opacity-60">
                  另有 {{ libraryDurationStats.missingCount }} 部未返回时长元数据
                </p>
              </div>
              <div v-else class="p-1 text-xs">
                预估总时长
              </div>
            </template>
            <button
              type="button"
              class="text-base-content/45 hover:text-base-content inline-flex items-center justify-center rounded-full transition-colors"
              aria-label="查看各分类预估总时长"
              @mouseenter="durationTooltipOpened = true"
              @focus="durationTooltipOpened = true"
            >
              <Icon :name="I.ABOUT_LIGHT" size="custom" class="size-3" />
            </button>
          </Tooltip>
        </span>
      </div>

      <div class="grid grid-cols-2 gap-1">
        <Tooltip placement="right">
          <template #content>
            <span class="block max-w-56 text-left leading-relaxed">
              增量同步索引：仅拉取新入库的视频文件，速度快；不会删除已刮削的图文与封面。
            </span>
          </template>
          <Button
            variant="ghost"
            size="xs"
            class="bg-base-content/4 hover:bg-base-content/8 h-8 w-full justify-center gap-1.5 rounded-xl px-2 text-xs font-normal"
            :disabled="store.indexing"
            @click="store.syncIndex('incremental')"
          >
            <Icon
              :name="I.RESTART_LIGHT"
              size="xs"
              class="shrink-0"
              :class="store.indexing && store.indexProgress.mode === 'incremental' && 'animate-spin'"
            />
            <span>增量同步</span>
          </Button>
        </Tooltip>

        <Tooltip placement="right">
          <template #content>
            <span class="block max-w-56 text-left leading-relaxed">
              全量重建索引：重扫已配置目录视频清单，清理已删除文件并刷新老文件番号、标签与入库时间；不会删除已刮削的图文与封面。
            </span>
          </template>
          <Button
            variant="ghost"
            size="xs"
            class="bg-base-content/4 hover:bg-base-content/8 h-8 w-full justify-center gap-1.5 rounded-xl px-2 text-xs font-normal"
            :disabled="store.indexing"
            @click="store.syncIndex('full')"
          >
            <Icon
              :name="I.RESET_ALL_LIGHT"
              size="xs"
              class="shrink-0"
              :class="store.indexing && store.indexProgress.mode === 'full' && 'animate-spin'"
            />
            <span>全量同步</span>
          </Button>
        </Tooltip>
      </div>

      <Button
        variant="ghost"
        size="xs"
        class="bg-base-content/4 hover:bg-base-content/8 h-7 w-full justify-between rounded-xl px-2.5 text-[11px] font-normal"
        :disabled="store.indexing"
        title="选择索引与刮削根目录（支持多选，不选默认全盘）"
        @click="store.configureIndexRootFolders()"
      >
        <span class="text-base-content/65 flex items-center gap-1.5">
          <Icon :name="I.FOLDER_OPEN_LIGHT" size="xs" class="shrink-0" />
          <span>扫描目录</span>
        </span>
        <span class="text-base-content/85 font-medium tabular-nums">
          {{ store.indexRootFolders.length > 0 ? `${store.indexRootFolders.length} 个目录` : '全盘' }}
        </span>
      </Button>

      <Button
        variant="ghost"
        size="xs"
        class="h-7 w-full justify-between rounded-xl px-2.5 text-[11px] font-normal transition-colors"
        :class="isCleanupActive
          ? 'bg-[#18181B] font-semibold text-[#F4F4F5] hover:bg-[#18181B]'
          : 'bg-base-content/4 hover:bg-base-content/8 text-base-content/75'"
        title="去重与清理（重复影片、垃圾/广告清理、文件整理说明）"
        @click="openCleanupPage"
      >
        <span class="flex items-center gap-1.5">
          <Icon
            :name="I.DELETE_LIGHT"
            size="xs"
            :filled="isCleanupActive"
            class="shrink-0"
            :class="isCleanupActive ? 'text-[#B6F508]' : ''"
          />
          <span>去重与清理</span>
        </span>
        <span
          v-if="duplicateGroupCount > 0"
          class="font-medium tabular-nums"
          :class="isCleanupActive ? 'text-[#B6F508]' : 'text-base-content/65'"
        >
          {{ duplicateGroupCount }}
        </span>
      </Button>
    </div>

    <!-- 元数据刮削分组（后台刮削 + 重试未命中） -->
    <div class="flex flex-col gap-1">
      <div
        class="text-base-content/60 flex items-center justify-between px-1 text-[11px]"
        :title="`已刮削 ${store.scrapedCount} / ${store.totalVisibleEntryCount}，待刮削 ${store.bgScrapePendingCount}，负缓存跳过 ${store.missedScrapeCount}`"
      >
        <span class="tabular-nums">已刮削 {{ store.scrapedCount }} / {{ store.totalVisibleEntryCount }}</span>
        <span v-if="store.bgScrapeState === 'circuit_open'" class="text-warning">
          已熔断暂停
        </span>
        <span v-else-if="store.scrapingCount > 0" class="text-primary tabular-nums">
          刮削中 {{ store.scrapingCount }}
        </span>
      </div>

      <div
        v-if="store.bgScrapePendingCount > 0 || store.bgScrapeState === 'running' || store.bgScrapeState === 'circuit_open' || store.missedScrapeCount > 0"
        class="flex items-center gap-1"
      >
        <template v-if="store.bgScrapePendingCount > 0 || store.bgScrapeState === 'running' || store.bgScrapeState === 'circuit_open'">
          <Tooltip v-if="store.bgScrapeState === 'running'" placement="right">
            <template #content>
              <span class="block max-w-56 text-left leading-relaxed">
                低速单并发后台刮削中（视口优先插队），点击暂停。
              </span>
            </template>
            <Button
              variant="ghost"
              size="sm"
              class="bg-base-content/4 hover:bg-base-content/8 text-primary h-8 min-w-0 flex-1 justify-start gap-2 rounded-xl px-2.5 text-xs font-normal"
              @click="store.pauseBackgroundScrape()"
            >
              <Icon :name="I.PAUSE_LIGHT" size="xs" class="shrink-0" />
              <span class="truncate tabular-nums">暂停刮削 (余 {{ store.bgScrapePendingCount }})</span>
            </Button>
          </Tooltip>

          <Tooltip v-else placement="right">
            <template #content>
              <span class="block max-w-56 text-left leading-relaxed">
                {{
                  store.bgScrapeReason
                    ? `${store.bgScrapeReason}；点击继续刮削剩余未匹配作品。`
                    : '后台刮削：低速补齐库中所有尚未匹配图文的视频（含老文件），自动跳过已匹配作品，不会删除已有图文。'
                }}
              </span>
            </template>
            <Button
              variant="ghost"
              size="sm"
              class="bg-base-content/4 hover:bg-base-content/8 h-8 min-w-0 flex-1 justify-start gap-2 rounded-xl px-2.5 text-xs font-normal"
              :class="store.bgScrapeState === 'circuit_open' ? 'text-warning' : ''"
              @click="store.startBackgroundScrape()"
            >
              <Icon :name="I.PLAY_LIGHT" size="xs" class="shrink-0" />
              <span class="truncate tabular-nums">
                {{ store.bgScrapeState === 'paused' || store.bgScrapeState === 'circuit_open' ? `继续刮削 (${store.bgScrapePendingCount})` : `后台刮削 (${store.bgScrapePendingCount})` }}
              </span>
            </Button>
          </Tooltip>

          <Tooltip v-if="store.missedScrapeCount > 0" placement="right">
            <template #content>
              <span class="block max-w-56 text-left leading-relaxed">
                清除 {{ store.missedScrapeCount }} 条未命中负缓存并重新刮削（仅重跑未匹配作品，不影响已匹配图文）。
              </span>
            </template>
            <Button
              variant="ghost"
              size="xs"
              class="bg-base-content/4 hover:bg-base-content/8 text-base-content/70 hover:text-base-content h-8 shrink-0 rounded-xl px-2 text-xs font-normal tabular-nums"
              :disabled="store.bgScrapeState === 'running'"
              @click="store.retryMissedScrapes()"
            >
              重试({{ store.missedScrapeCount }})
            </Button>
          </Tooltip>
        </template>

        <Tooltip v-else placement="right">
          <template #content>
            <span class="block max-w-56 text-left leading-relaxed">
              清除 {{ store.missedScrapeCount }} 条未命中负缓存并重新刮削（仅重跑未匹配作品，不影响已匹配图文）。
            </span>
          </template>
          <Button
            variant="ghost"
            size="sm"
            class="bg-base-content/4 hover:bg-base-content/8 h-8 min-w-0 flex-1 justify-start gap-2 rounded-xl px-2.5 text-xs font-normal"
            @click="store.retryMissedScrapes()"
          >
            <Icon :name="I.RESTART_LIGHT" size="xs" class="shrink-0" />
            <span class="truncate tabular-nums">重试未命中 ({{ store.missedScrapeCount }})</span>
          </Button>
        </Tooltip>
      </div>

      <p
        v-if="store.bgScrapeState === 'circuit_open' && store.bgScrapeReason"
        class="text-warning/85 line-clamp-2 px-1 text-[10px] leading-snug"
        :title="store.bgScrapeReason"
      >
        {{ store.bgScrapeReason }}
      </p>
    </div>
  </div>

  <!-- 网盘容量空间条 -->
  <div
    v-show="spaceInfo.state?.state === true"
    class="mb-2 flex shrink-0 flex-col gap-1 px-1"
  >
    <div class="text-base-content/55 flex items-baseline justify-between text-[11px] tabular-nums">
      <span class="text-base-content/80 font-medium">
        {{ format.fileSize(spaceInfo?.state?.data?.space_info?.all_use?.size ?? 0) }}
      </span>
      <span>{{ format.fileSize(spaceInfo?.state?.data?.space_info?.all_total?.size ?? 0) }}</span>
    </div>
    <progress
      class="progress progress-xs progress-primary w-full"
      :max="100"
      :value="spacePercent"
    />
  </div>
</template>

<script setup lang="ts">
import { Button, Tooltip } from '@115master/ui'
import { format } from '@115master/utils'
import { computed, shallowRef } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { I, Icon } from '@/icons'
import { useDriveSpaceInfoStore } from '@/store/driveSpaceInfo'
import { useMediaLibraryStore } from '@/store/mediaLibrary'
import { buildLibraryDurationStats } from './durationStats'

const route = useRoute()
const router = useRouter()
const store = useMediaLibraryStore()
const spaceInfo = useDriveSpaceInfoStore()

const isCleanupActive = computed(() => route.name === 'library-cleanup')
const duplicateGroupCount = computed(() => store.duplicateGroups.length)

function openCleanupPage() {
  store.setTagRailOpen(false)
  if (route.name !== 'library-cleanup')
    void router.push({ name: 'library-cleanup' })
}

const spacePercent = computed(() => {
  const allUse = spaceInfo?.state?.data?.space_info?.all_use?.size ?? 0
  const allTotal = spaceInfo?.state?.data?.space_info?.all_total?.size ?? 1
  return Number((allUse / allTotal * 100).toFixed(2))
})

const durationTooltipOpened = shallowRef(false)
const libraryDurationStats = computed(() =>
  durationTooltipOpened.value
    ? buildLibraryDurationStats(store.entries, store.customSections)
    : null,
)
</script>
