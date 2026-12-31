<template>
  <template v-if="activeFile">
    <!-- 时间分段截图（优先命中本机 video_cover_cache_v1 历史缓存） -->
    <section v-if="enableFilelistPreview" class="flex flex-col gap-3">
      <div class="flex items-center justify-between gap-2">
        <h2 class="text-base-content text-base font-semibold">
          时间分段截图
          <span class="text-base-content/50 ml-1 text-xs font-normal">点击截图从对应时间点起播</span>
        </h2>
        <Button
          v-if="timelineError"
          variant="ghost"
          size="xs"
          class="rounded-full"
          @click="loadTimelineCovers(activeFile)"
        >
          重试生成
        </Button>
      </div>

      <div
        v-if="timelineLoading || timelineSlots.some(Boolean)"
        class="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-6"
      >
        <template v-for="(slot, idx) in (timelineSlots.length > 0 ? timelineSlots : Array.from({ length: previewSlotCount }, () => null))" :key="slot?.seekTime ?? `slot-${idx}`">
          <button
            v-if="slot"
            type="button"
            class="group bg-base-300 relative aspect-video overflow-hidden rounded-xl text-left transition-transform hover:scale-[1.02]"
            @click="emit('playAt', activeFile.pickCode, slot.seekTime)"
          >
            <img
              :src="slot.img"
              :alt="`时间点 ${formatTime(slot.seekTime)}`"
              class="size-full object-cover"
            >
            <span class="absolute right-1.5 bottom-1.5 rounded-full bg-black/70 px-2 py-0.5 font-mono text-[11px] text-white">
              {{ formatTime(slot.seekTime) }}
            </span>
            <span class="bg-primary/90 text-primary-content absolute top-1.5 left-1.5 rounded-full px-2 py-0.5 text-[10px] opacity-0 transition-opacity group-hover:opacity-100">
              从此播放
            </span>
          </button>
          <div
            v-else
            class="skeleton aspect-video w-full rounded-xl"
          />
        </template>
      </div>

      <div
        v-else-if="timelineError"
        class="bg-base-200/45 border-base-content/8 rounded-2xl border p-4"
      >
        <StatusFeedback
          status="info"
          size="xs"
          :padded="false"
          :message="typeof timelineError === 'string' ? timelineError : errorFeedback(timelineError).message"
        />
      </div>

      <p v-else class="text-base-content/50 text-xs">
        当前文件暂未提供时长或 SHA1 信息，无法生成时间分段截图。
      </p>
    </section>

    <!-- 已保存打点列表 -->
    <section v-if="activeMarkers.length > 0" class="flex flex-col gap-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 class="text-base-content text-base font-semibold">
          播放打点 ({{ activeMarkers.length }})
        </h2>
        <Button
          variant="soft"
          color="primary"
          size="xs"
          class="gap-1.5 rounded-full px-3"
          title="仅按打点片段顺序播放（单点播 5 分钟，出入点完整播放）"
          @click="emit('playAt', activeFile.pickCode, activeMarkers[0]?.time ?? 0, { markersOnly: true })"
        >
          <Icon :name="I.PLAY" class="text-xs" />
          <span>只播打点片段</span>
        </Button>
      </div>
      <div class="flex flex-wrap gap-2">
        <button
          v-for="marker in activeMarkers"
          :key="marker.id"
          type="button"
          class="bg-base-200/65 hover:bg-primary/15 hover:border-primary/40 border-base-content/8 flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs transition-colors"
          @click="emit('playAt', activeFile.pickCode, marker.time)"
        >
          <Icon :name="I.MARKER" class="text-secondary text-sm" />
          <span class="font-mono font-medium">{{ formatMarkerRange(marker.time, marker.endTime) }}</span>
          <span v-if="marker.label" class="text-base-content/75 max-w-48 truncate">
            {{ marker.label }}
          </span>
        </button>
      </div>
    </section>
  </template>

  <!-- 官方预览剧照画廊 -->
  <section v-if="visiblePreviews.length > 0" class="flex flex-col gap-3">
    <h2 class="text-base-content text-base font-semibold">
      官方剧照 ({{ visiblePreviews.length }})
    </h2>
    <div
      ref="previewGalleryRef"
      class="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5"
    >
      <a
        v-for="preview in visiblePreviews"
        :key="preview.key"
        :href="preview.src"
        class="bg-base-300/60 aspect-video overflow-hidden rounded-xl transition-opacity hover:opacity-85"
      >
        <Image
          :src="preview.src"
          alt="官方剧照"
          :loader="preview.loader"
          :fallback="preview.fallback"
          class="size-full"
          fit="cover"
          lazy
        />
      </a>
    </div>
  </section>
</template>

<script setup lang="ts">
import type { VideoCover } from '@/hooks/useVideoCover'
import type { Marker } from '@/utils/markers/types'
import type { LibraryFileItem, MediaPreview } from '@/utils/mediaIndex'
import { Core } from '@115master/drive115'
import { Button, Image, StatusFeedback } from '@115master/ui'
import PhotoSwipe from 'photoswipe'
import PhotoSwipeLightbox from 'photoswipe/lightbox'
import { computed, h, nextTick, onUnmounted, ref, shallowRef, watch } from 'vue'
import { formatTime } from '@/components/XPlayer/utils/time'
import { FRIENDLY_ERROR_MESSAGE } from '@/constants'
import { calculateVideoCoverTimes, getVideoCover } from '@/hooks/useVideoCover'
import { I, Icon } from '@/icons'
import { useMediaLibraryStore } from '@/store/mediaLibrary'
import { markerStore } from '@/utils/cache/markerStore'
import { videoCoverCacheVersion } from '@/utils/cache/videoCoverCache'
import { drive115 } from '@/utils/drive115Instance'
import { errorFeedback } from '@/utils/errorFeedback'
import { createGMImageFallbackLoader } from '@/utils/imageLoader'
import { formatMarkerRange, syncMarkersFromFileDesc } from '@/utils/markers'
import { userSettings, useUserSetting } from '@/utils/userSettings'
import 'photoswipe/style.css'

const props = defineProps<{
  mediaKey: string
  activeFile?: LibraryFileItem
  previews?: MediaPreview[]
  detailUrl?: string
}>()

const emit = defineEmits<{
  playAt: [pickCode: string, seconds?: number, options?: { markersOnly?: boolean }]
}>()

const store = useMediaLibraryStore()
const enableFilelistPreview = useUserSetting('enableFilelistPreview')
const previewCountSetting = useUserSetting('filelistPreviewCount')

const timelineCovers = shallowRef<VideoCover[]>([])
const timelineSlots = shallowRef<Array<VideoCover | null>>([])
const timelineLoading = shallowRef(false)
const timelineError = shallowRef<unknown>(null)
const activeMarkers = shallowRef<Marker[]>([])
const failedPreviews = ref(new Set<string>())
const previewGalleryRef = ref<HTMLElement | null>(null)
let lightbox: PhotoSwipeLightbox | null = null
let lightboxInitSeq = 0
let isUnmounted = false
let timelineRequestId = 0
let timelineController: AbortController | null = null

const previewSlotCount = computed(() => {
  const count = Number(previewCountSetting.value)
  return Number.isInteger(count) && count > 0 ? count : 6
})

function getPreviewUrls(item: MediaPreview): string[] {
  return Array.from(new Set([item.raw, item.thumbnail].filter((url): url is string => Boolean(url))))
}

const visiblePreviews = computed(() => {
  const list = props.previews ?? []
  return list
    .map((item, index) => {
      const key = item.thumbnail || item.raw || String(index)
      const urls = getPreviewUrls(item)
      const candidates = urls.map(url => ({ url, referer: props.detailUrl }))
      return {
        key,
        src: urls[0] ?? '',
        urls,
        loader: candidates.length > 0
          ? createGMImageFallbackLoader(candidates, {
              transform: { maxWidth: 1280, maxHeight: 1280 },
            })
          : undefined,
        fallback: () => {
          let fallbackIndex = 0
          return h('img', {
            alt: '官方剧照',
            class: 'block size-full object-cover',
            referrerpolicy: 'no-referrer',
            src: urls[0] ?? '',
            onError: (event: Event) => {
              const img = event.currentTarget as HTMLImageElement
              fallbackIndex += 1
              if (urls[fallbackIndex]) {
                img.src = urls[fallbackIndex]
                return
              }
              failedPreviews.value = new Set([...failedPreviews.value, key])
            },
          })
        },
      }
    })
    .filter(item => item.src && !failedPreviews.value.has(item.key))
})

function revokeTimelineCovers(covers: Array<VideoCover | null>) {
  const seen = new Set<string>()
  covers.forEach((item) => {
    if (item?.img.startsWith('blob:') && !seen.has(item.img)) {
      seen.add(item.img)
      URL.revokeObjectURL(item.img)
    }
  })
}

async function loadTimelineCovers(file?: LibraryFileItem) {
  timelineRequestId += 1
  const currentId = timelineRequestId
  timelineController?.abort()
  timelineController = null

  revokeTimelineCovers([...timelineCovers.value, ...timelineSlots.value])
  timelineCovers.value = []
  timelineSlots.value = []
  timelineError.value = null

  if (!file || !enableFilelistPreview.value) {
    timelineLoading.value = false
    return
  }

  const controller = new AbortController()
  timelineController = controller
  timelineLoading.value = true
  try {
    let sha1 = file.sha1 || ''
    let duration = file.duration

    // 兼容旧版 superSearch 快照：若缺失 sha1 或时长，按需查询视频信息兜底补全
    if (!sha1 || duration <= 0) {
      const info = await drive115.video.getFilesVideo({
        pickcode: file.pickCode,
        share_id: '0',
        local: '1',
      })
      if (currentId !== timelineRequestId || controller.signal.aborted)
        return
      sha1 = sha1 || info.sha1 || ''
      duration = duration > 0 ? duration : Number(info.play_long) || 0
    }

    if (!sha1 || duration <= 0)
      return

    const times = calculateVideoCoverTimes(duration, previewSlotCount.value)
    const covers = await getVideoCover(sha1, file.pickCode, times, {
      signal: controller.signal,
      maxConcurrent: 1,
      yieldBetweenFrames: true,
      initialDelayMs: 150,
      onProgress: (slots) => {
        if (currentId === timelineRequestId && !controller.signal.aborted)
          timelineSlots.value = slots
      },
    })
    if (currentId !== timelineRequestId || controller.signal.aborted) {
      revokeTimelineCovers(covers)
      return
    }
    timelineCovers.value = covers
    timelineSlots.value = covers
  }
  catch (error) {
    if (currentId !== timelineRequestId || controller.signal.aborted)
      return
    if (
      error instanceof Core.Drive115Error
      && error.code === Core.Drive115ErrorCode.NotFoundM3u8File
    ) {
      timelineError.value = FRIENDLY_ERROR_MESSAGE.CANNOT_VIDEO_COVER_WITHOUT_TRANSCODING
      return
    }
    timelineError.value = error
  }
  finally {
    if (currentId === timelineRequestId) {
      timelineLoading.value = false
      if (timelineController === controller)
        timelineController = null
    }
  }
}

async function loadMarkers(file?: LibraryFileItem) {
  if (!file) {
    activeMarkers.value = []
    return
  }
  const applyDoc = (doc: Awaited<ReturnType<typeof markerStore.getDoc>>) => {
    if (props.activeFile?.pickCode !== file.pickCode)
      return
    activeMarkers.value = (doc?.markers ?? [])
      .filter(marker => !marker.deleted)
      .sort((a, b) => a.time - b.time)
  }

  const doc = await markerStore.getDoc(file.pickCode)
  applyDoc(doc)

  if (userSettings.value.syncMarkersToFileDesc && file.fid) {
    const merged = await syncMarkersFromFileDesc(file.fid, {
      pickCode: file.pickCode,
      fileId: file.fid,
      fileName: file.name,
      duration: file.duration,
    })
    if (merged) {
      applyDoc(merged)
      store.applyMarkerDoc(file.pickCode, merged)
    }
  }
}

watch(() => props.mediaKey, () => {
  failedPreviews.value = new Set()
})

watch(
  () => store.markerDocs[props.activeFile?.pickCode ?? ''],
  (doc) => {
    if (!props.activeFile || !doc)
      return
    activeMarkers.value = doc.markers
      .filter(marker => !marker.deleted)
      .sort((a, b) => a.time - b.time)
  },
)

watch(
  [
    () => props.activeFile?.pickCode ?? '',
    () => props.activeFile?.sha1 ?? '',
    () => props.activeFile?.duration ?? 0,
    enableFilelistPreview,
    previewSlotCount,
    videoCoverCacheVersion,
  ],
  () => {
    void loadTimelineCovers(props.activeFile)
  },
  { immediate: true },
)

watch(
  [
    () => props.activeFile?.pickCode ?? '',
    () => props.activeFile?.fid ?? '',
  ],
  () => {
    void loadMarkers(props.activeFile)
  },
  { immediate: true },
)

watch(
  [previewGalleryRef, () => visiblePreviews.value.length],
  async ([container, count]) => {
    const seq = ++lightboxInitSeq
    lightbox?.destroy()
    lightbox = null
    if (!container || count === 0)
      return

    await nextTick()
    if (isUnmounted || seq !== lightboxInitSeq || !container.isConnected)
      return
    lightbox = new PhotoSwipeLightbox({
      gallery: container,
      children: 'a',
      pswpModule: PhotoSwipe,
      mouseMovePan: true,
      initialZoomLevel: 'fit',
      wheelToZoom: true,
    })
    lightbox.addFilter('domItemData', (itemData, element) => {
      const img = element.querySelector('img')
      if (img?.currentSrc || img?.src)
        itemData.src = img.currentSrc || img.src
      itemData.width = img?.naturalWidth
      itemData.height = img?.naturalHeight
      return itemData
    })
    lightbox.init()
  },
)

onUnmounted(() => {
  isUnmounted = true
  lightboxInitSeq += 1
  timelineRequestId += 1
  timelineController?.abort()
  timelineController = null
  revokeTimelineCovers([...timelineCovers.value, ...timelineSlots.value])
  lightbox?.destroy()
  lightbox = null
})
</script>
