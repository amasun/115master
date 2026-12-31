<template>
  <Dialog
    :open="Boolean(target)"
    size="lg"
    :title="dialogTitle"
    :description="dialogSubtitle"
    @update:open="handleOpenChange"
  >
    <div v-if="target" class="flex flex-col gap-4">
      <!-- 顶部 Tab 与恢复默认 -->
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="bg-base-200/80 border-base-content/10 inline-flex items-center gap-1 rounded-full border p-1">
          <button
            type="button"
            class="rounded-full px-3.5 py-1 text-xs transition-colors"
            :class="activeTab === 'candidates'
              ? 'bg-primary text-primary-content font-medium shadow-xs'
              : 'text-base-content/70 hover:text-base-content'"
            @click="activeTab = 'candidates'"
          >
            多源候选 ({{ candidates.length }})
          </button>
          <button
            type="button"
            class="rounded-full px-3.5 py-1 text-xs transition-colors"
            :class="activeTab === 'upload'
              ? 'bg-primary text-primary-content font-medium shadow-xs'
              : 'text-base-content/70 hover:text-base-content'"
            @click="activeTab = 'upload'"
          >
            本地上传
          </button>
          <button
            v-if="canCaptureFrame"
            type="button"
            class="rounded-full px-3.5 py-1 text-xs transition-colors"
            :class="activeTab === 'capture'
              ? 'bg-primary text-primary-content font-medium shadow-xs'
              : 'text-base-content/70 hover:text-base-content'"
            @click="activeTab = 'capture'"
          >
            影片截图
          </button>
        </div>

        <Button
          v-if="hasCustomOverride"
          variant="ghost"
          size="xs"
          class="text-warning hover:bg-warning/10 gap-1 rounded-full"
          :disabled="submitting"
          @click="handleResetDefault"
        >
          <Icon :name="I.RESET" class="text-sm" />
          <span>恢复默认</span>
        </Button>
      </div>

      <!-- Tab 1: 多源候选 -->
      <div v-if="activeTab === 'candidates'" class="flex flex-col gap-3">
        <form
          v-if="target.mode === 'avatar'"
          class="flex items-center gap-2"
          @submit.prevent="handleSearchAvatarByKeyword"
        >
          <label class="bg-base-200/70 border-base-content/10 focus-within:border-primary/50 flex h-8 min-w-0 flex-1 items-center gap-1.5 rounded-full border px-3 transition-colors">
            <Icon :name="I.SEARCH" class="text-base-content/45 shrink-0 text-sm" />
            <input
              v-model="avatarSearchKeyword"
              type="text"
              class="text-base-content placeholder:text-base-content/40 min-w-0 flex-1 bg-transparent text-xs outline-none"
              placeholder="输入演员名称、别名或日文原名搜索头像..."
              :disabled="searchingAvatar || submitting"
            >
            <button
              v-if="avatarSearchKeyword"
              type="button"
              class="text-base-content/45 hover:text-base-content shrink-0"
              aria-label="清空搜索关键词"
              @click="avatarSearchKeyword = ''"
            >
              <Icon :name="I.CLOSE" class="text-xs" />
            </button>
          </label>
          <Button
            type="submit"
            variant="soft"
            color="primary"
            size="xs"
            class="shrink-0 gap-1 rounded-full px-3.5"
            :disabled="!avatarSearchKeyword.trim() || searchingAvatar || submitting"
          >
            <Icon v-if="searchingAvatar" :name="I.LOADING" class="animate-spin text-xs" />
            <span>{{ searchingAvatar ? '搜索中...' : '搜索头像' }}</span>
          </Button>
        </form>

        <div class="flex flex-wrap items-center justify-between gap-2">
          <span class="text-base-content/60 text-xs">
            {{ loadingLocal ? '正在汇总本地多源候选...' : `共找到 ${candidates.length} 个候选源，点击选中后应用` }}
          </span>
          <Button
            v-if="canProbeRemote"
            variant="soft"
            size="xs"
            class="gap-1.5 rounded-full"
            :disabled="probingRemote || submitting"
            @click="handleProbeRemote"
          >
            <Icon :name="probingRemote ? I.LOADING : I.SEARCH" class="text-xs" :class="probingRemote && 'animate-spin'" />
            <span>{{ probingRemote ? '正在探测源站...' : '联网探测更多源' }}</span>
          </Button>
        </div>

        <div
          v-if="loadingLocal && candidates.length === 0"
          class="flex min-h-48 items-center justify-center"
        >
          <Icon :name="I.LOADING" class="text-primary animate-spin text-2xl" />
        </div>

        <div
          v-else-if="candidates.length === 0"
          class="bg-base-200/45 border-base-content/10 flex min-h-48 flex-col items-center justify-center gap-3 rounded-2xl border p-6 text-center"
        >
          <Empty description="本地暂未收录其他来源候选图" size="sm" />
          <div class="flex flex-wrap items-center justify-center gap-2">
            <Button
              v-if="canProbeRemote"
              variant="soft"
              size="xs"
              class="rounded-full"
              :disabled="probingRemote"
              @click="handleProbeRemote"
            >
              联网探测更多源
            </Button>
            <Button
              variant="ghost"
              size="xs"
              class="rounded-full"
              @click="activeTab = 'upload'"
            >
              改用本地上传
            </Button>
          </div>
        </div>

        <div
          v-else
          class="grid max-h-[52vh] gap-3 overflow-y-auto pr-1"
          :class="target.mode === 'cover' ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-3 sm:grid-cols-4'"
        >
          <button
            v-for="item in candidates"
            :key="item.id"
            type="button"
            class="group bg-base-200/50 relative flex flex-col overflow-hidden rounded-xl border text-left transition-all"
            :class="selectedId === item.id
              ? 'border-primary ring-primary/60 ring-2'
              : 'border-base-content/10 hover:border-primary/45'"
            @click="selectedId = item.id"
          >
            <div
              class="bg-base-300/70 relative w-full overflow-hidden"
              :class="target.mode === 'cover' ? 'aspect-[3/2]' : 'aspect-[3/4]'"
            >
              <img
                v-if="previewUrls[item.id]"
                :src="previewUrls[item.id]"
                :alt="item.sourceLabel"
                class="size-full object-cover"
                :class="target.mode === 'avatar' && 'object-top'"
              >
              <div
                v-else-if="previewFailed.has(item.id)"
                class="text-base-content/40 flex size-full flex-col items-center justify-center gap-1 px-2 text-center text-[11px]"
              >
                <Icon :name="I.ERROR" class="text-lg" />
                <span>预览加载失败</span>
              </div>
              <div
                v-else
                class="text-base-content/45 flex size-full items-center justify-center"
              >
                <Icon :name="I.LOADING" class="animate-spin text-lg" />
              </div>

              <span
                v-if="selectedId === item.id"
                class="bg-primary text-primary-content absolute top-1.5 right-1.5 flex size-5 items-center justify-center rounded-full shadow-sm"
              >
                <Icon :name="I.TOAST_SUCCESS" class="text-xs" />
              </span>
            </div>

            <div class="flex items-center justify-between gap-1 px-2 py-1.5">
              <span class="text-base-content/80 truncate text-[11px] font-medium" :title="item.sourceLabel">
                {{ item.sourceLabel }}
              </span>
            </div>
          </button>
        </div>

        <div class="flex items-center justify-end gap-2 pt-1">
          <Button
            variant="ghost"
            size="sm"
            class="rounded-full"
            :disabled="submitting"
            @click="store.closeImagePicker()"
          >
            取消
          </Button>
          <Button
            color="primary"
            size="sm"
            class="rounded-full px-5"
            :disabled="!selectedCandidate || submitting"
            @click="handleApplyCandidate"
          >
            <Icon v-if="submitting" :name="I.LOADING" class="animate-spin text-sm" />
            <span>{{ submitting ? '压缩保存中...' : '应用选中图片' }}</span>
          </Button>
        </div>
      </div>

      <!-- Tab 2: 本地上传与压缩 -->
      <div v-else-if="activeTab === 'upload'" class="flex flex-col gap-3">
        <input
          ref="fileInputRef"
          type="file"
          accept="image/*"
          class="hidden"
          @change="handleFileChange"
        >

        <div
          role="button"
          tabindex="0"
          class="border-base-content/20 hover:border-primary/60 flex min-h-48 cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed p-5 text-center transition-colors"
          :class="isDragging ? 'border-primary bg-primary/10' : 'bg-base-200/35'"
          @click="fileInputRef?.click()"
          @keydown.enter.prevent="fileInputRef?.click()"
          @dragover.prevent="isDragging = true"
          @dragleave.prevent="isDragging = false"
          @drop.prevent="handleDrop"
        >
          <template v-if="uploadPreviewUrl">
            <img
              :src="uploadPreviewUrl"
              alt="本地上传预览"
              class="max-h-52 rounded-xl object-contain shadow-sm"
            >
            <div class="text-base-content/75 flex flex-wrap items-center justify-center gap-2 text-xs">
              <span>原图 {{ format.fileSize(uploadOriginalSize) }}</span>
              <span>→</span>
              <span class="text-primary font-medium">
                压缩后 {{ format.fileSize(uploadCompressedSize) }} (WebP)
              </span>
            </div>
            <span class="text-base-content/50 text-[11px]">点击、拖拽新图片或直接 Ctrl/Cmd+V 替换</span>
          </template>

          <template v-else-if="compressing">
            <Icon :name="I.LOADING" class="text-primary animate-spin text-2xl" />
            <span class="text-base-content/70 text-xs">正在自动压缩为 WebP...</span>
          </template>

          <template v-else>
            <Icon :name="I.UPLOAD" class="text-base-content/45 text-3xl" />
            <div class="flex flex-col gap-1">
              <span class="text-base-content text-sm font-medium">
                点击选图、拖拽图片到此，或按 Ctrl/Cmd+V 粘贴
              </span>
              <span class="text-base-content/50 text-xs">
                自动压缩为轻量 WebP（封面 480px/1440px 双档，头像 480px），上限 20MB
              </span>
            </div>
          </template>
        </div>

        <p v-if="uploadError" class="text-error text-xs">
          {{ uploadError }}
        </p>

        <div class="flex items-center justify-end gap-2 pt-1">
          <Button
            variant="ghost"
            size="sm"
            class="rounded-full"
            :disabled="submitting"
            @click="store.closeImagePicker()"
          >
            取消
          </Button>
          <Button
            color="primary"
            size="sm"
            class="rounded-full px-5"
            :disabled="!uploadRawBlob || compressing || submitting"
            @click="handleApplyUpload"
          >
            <Icon v-if="submitting" :name="I.LOADING" class="animate-spin text-sm" />
            <span>{{ submitting ? '保存中...' : '应用上传图片' }}</span>
          </Button>
        </div>
      </div>

      <!-- Tab 3: 影片指定时间截图 -->
      <div v-else class="flex flex-col gap-3">
        <div class="bg-base-200/45 border-base-content/10 flex flex-col gap-2.5 rounded-2xl border p-3.5">
          <div class="flex flex-wrap items-center gap-2">
            <label class="text-base-content/75 text-xs font-medium">
              截图时间点
            </label>
            <input
              v-model="captureTimeInput"
              type="text"
              placeholder="如 05:00 或 300"
              class="input input-xs border-base-content/15 bg-base-100 text-base-content w-28 font-mono text-xs"
              :disabled="capturing || submitting"
              @keydown.enter.prevent="handleCaptureSingle()"
            >
            <Button
              color="primary"
              variant="soft"
              size="xs"
              class="gap-1 rounded-full px-3"
              :disabled="capturing || submitting"
              @click="handleCaptureSingle()"
            >
              <Icon v-if="capturing" :name="I.LOADING" class="animate-spin text-xs" />
              <span>{{ capturing ? '截取中...' : '截取此时间点' }}</span>
            </Button>
            <Button
              variant="soft"
              size="xs"
              class="gap-1 rounded-full px-3"
              :disabled="capturing || submitting"
              @click="handleCaptureBurst"
            >
              <span>多点连抽 5 张</span>
            </Button>
          </div>

          <div class="flex flex-wrap items-center gap-1.5">
            <span class="text-base-content/50 text-[11px]">快捷时间：</span>
            <button
              v-for="preset in CAPTURE_PRESETS"
              :key="preset.label"
              type="button"
              class="bg-base-100/80 hover:bg-primary/15 hover:text-primary border-base-content/10 rounded-full border px-2.5 py-0.5 text-[11px] transition-colors"
              :disabled="capturing || submitting"
              @click="applyPresetAndCapture(preset.seconds)"
            >
              {{ preset.label }}
            </button>
          </div>

          <p class="text-base-content/50 text-[11px]">
            仅在手动点击时抽取对应视频分片（约 1~3 MB），不会自动遍历或下载整片；修改时间会自动记住为下次默认时间。
          </p>
        </div>

        <p v-if="captureError" class="text-error text-xs">
          {{ captureError }}
        </p>

        <div
          v-if="capturing && captureFrames.length === 0"
          class="flex min-h-44 flex-col items-center justify-center gap-2"
        >
          <Icon :name="I.LOADING" class="text-primary animate-spin text-2xl" />
          <span class="text-base-content/65 text-xs">正在抽取影片帧画面...</span>
        </div>

        <div
          v-else-if="captureFrames.length > 0"
          class="grid max-h-72 grid-cols-2 gap-2.5 overflow-y-auto pr-1 sm:grid-cols-3"
        >
          <button
            v-for="frame in captureFrames"
            :key="frame.id"
            type="button"
            class="group bg-base-200/60 relative flex flex-col overflow-hidden rounded-xl border text-left transition-all"
            :class="selectedCaptureId === frame.id
              ? 'border-primary ring-primary/30 ring-2'
              : 'border-base-content/10 hover:border-base-content/30'"
            @click="selectedCaptureId = frame.id"
          >
            <div class="bg-base-300/60 aspect-video w-full overflow-hidden">
              <img
                :src="frame.previewUrl"
                :alt="frame.label"
                class="size-full object-cover"
              >
            </div>
            <div class="flex items-center justify-between gap-1 px-2 py-1 text-[11px]">
              <span class="text-base-content/80 truncate font-mono">{{ frame.label }}</span>
              <span v-if="selectedCaptureId === frame.id" class="text-primary font-medium">已选</span>
            </div>
          </button>
        </div>

        <div
          v-else
          class="bg-base-200/35 border-base-content/10 flex min-h-40 flex-col items-center justify-center gap-2 rounded-2xl border p-6 text-center"
        >
          <span class="text-base-content/70 text-xs">输入时间点或点击快捷预设即可预览截图</span>
        </div>

        <div class="flex items-center justify-end gap-2 pt-1">
          <Button
            variant="ghost"
            size="sm"
            class="rounded-full"
            :disabled="submitting"
            @click="store.closeImagePicker()"
          >
            取消
          </Button>
          <Button
            color="primary"
            size="sm"
            class="rounded-full px-5"
            :disabled="!selectedCaptureFrame || submitting"
            @click="handleApplyCapturedFrame"
          >
            <Icon v-if="submitting" :name="I.LOADING" class="animate-spin text-sm" />
            <span>{{ submitting ? '保存中...' : '设为封面' }}</span>
          </Button>
        </div>
      </div>
    </div>
  </Dialog>
</template>

<script setup lang="ts">
import type { ImageCandidateItem } from '@/utils/mediaIndex'
import { Button, Dialog, Empty } from '@115master/ui'
import { format } from '@115master/utils'
import { useEventListener } from '@vueuse/core'
import { computed, onUnmounted, ref, shallowRef, watch } from 'vue'
import { useToast } from '@/components'
import { I, Icon } from '@/icons'
import { useMediaLibraryStore } from '@/store/mediaLibrary'
import {
  captureVideoFrameBurst,
  captureVideoFrameCover,
  collectLocalAvatarCandidates,
  collectLocalCoverCandidates,
  compressCustomAvatar,
  compressCustomCover,
  fetchCandidateBlob,
  formatTimestampSeconds,
  loadDefaultCoverFrameSeconds,
  parseTimestampInput,
  probeRemoteAvatarCandidates,
  probeRemoteCoverCandidates,
  saveDefaultCoverFrameSeconds,
  searchAvatarCandidatesByKeyword,
  validateUploadImageFile,
} from '@/utils/mediaIndex'

const CAPTURE_PRESETS = [
  { label: '1 分钟', seconds: 60 },
  { label: '3 分钟', seconds: 180 },
  { label: '5 分钟', seconds: 300 },
  { label: '10 分钟', seconds: 600 },
  { label: '15 分钟', seconds: 900 },
]

interface CapturedFrameItem {
  id: string
  time: number
  label: string
  blob: Blob
  previewUrl: string
}

const store = useMediaLibraryStore()
const toast = useToast()

const target = computed(() => store.imagePickerTarget)
const activeTab = shallowRef<'candidates' | 'upload' | 'capture'>('candidates')
const candidates = shallowRef<ImageCandidateItem[]>([])
const selectedId = shallowRef('')
const loadingLocal = shallowRef(false)
const probingRemote = shallowRef(false)
const searchingAvatar = shallowRef(false)
const avatarSearchKeyword = shallowRef('')
const submitting = shallowRef(false)
const compressing = shallowRef(false)
const isDragging = shallowRef(false)
const capturing = shallowRef(false)
const captureTimeInput = shallowRef(formatTimestampSeconds(loadDefaultCoverFrameSeconds()))
const captureError = shallowRef('')
const captureFrames = shallowRef<CapturedFrameItem[]>([])
const selectedCaptureId = shallowRef('')

const canCaptureFrame = computed(() =>
  target.value?.mode === 'cover' && Boolean(target.value.pickCode),
)

const selectedCaptureFrame = computed(() =>
  captureFrames.value.find(item => item.id === selectedCaptureId.value) ?? null,
)

const previewUrls = ref<Record<string, string>>({})
const previewFailed = ref(new Set<string>())
const previewBlobs = new Map<string, Blob>()

const fileInputRef = ref<HTMLInputElement | null>(null)
const uploadRawBlob = shallowRef<Blob | null>(null)
const uploadPreviewUrl = shallowRef('')
const uploadOriginalSize = shallowRef(0)
const uploadCompressedSize = shallowRef(0)
const uploadError = shallowRef('')

let activeController: AbortController | null = null
let captureController: AbortController | null = null
let uploadSessionSeq = 0

const dialogTitle = computed(() =>
  target.value?.mode === 'avatar' ? '更换演员头像' : '更换作品封面',
)

const dialogSubtitle = computed(() => {
  if (!target.value)
    return ''
  if (target.value.mode === 'avatar')
    return target.value.name
  return target.value.externalId ? `${target.value.externalId} · ${target.value.title}` : target.value.title
})

const hasCustomOverride = computed(() => {
  if (!target.value)
    return false
  if (target.value.mode === 'avatar')
    return Boolean(store.customAvatarUrls[target.value.actorKey])
  return store.customCoverKeys.has(target.value.mediaKey)
})

const canProbeRemote = computed(() => {
  if (!target.value)
    return false
  if (target.value.mode === 'avatar')
    return true
  return Boolean(target.value.externalId)
})

const selectedCandidate = computed(() =>
  candidates.value.find(item => item.id === selectedId.value) ?? null,
)

function cleanupPreviews() {
  uploadSessionSeq += 1
  activeController?.abort()
  activeController = null
  compressing.value = false

  Object.values(previewUrls.value).forEach(url => URL.revokeObjectURL(url))
  previewUrls.value = {}
  previewFailed.value = new Set()
  previewBlobs.clear()

  if (uploadPreviewUrl.value)
    URL.revokeObjectURL(uploadPreviewUrl.value)
  uploadPreviewUrl.value = ''
  uploadRawBlob.value = null
  uploadOriginalSize.value = 0
  uploadCompressedSize.value = 0
  uploadError.value = ''

  captureController?.abort()
  captureController = null
  capturing.value = false
  captureFrames.value.forEach(item => URL.revokeObjectURL(item.previewUrl))
  captureFrames.value = []
  selectedCaptureId.value = ''
  captureError.value = ''
}

async function preloadCandidatePreviews(items: ImageCandidateItem[], signal: AbortSignal) {
  await Promise.allSettled(
    items.map(async (item) => {
      if (signal.aborted || previewUrls.value[item.id])
        return
      try {
        const blob = await fetchCandidateBlob(item, signal)
        if (signal.aborted)
          return
        previewBlobs.set(item.id, blob)
        previewUrls.value = {
          ...previewUrls.value,
          [item.id]: URL.createObjectURL(blob),
        }
      }
      catch {
        if (signal.aborted)
          return
        previewFailed.value = new Set([...previewFailed.value, item.id])
      }
    }),
  )
}

async function initPickerSession() {
  cleanupPreviews()
  if (!target.value)
    return

  activeTab.value = (target.value.mode === 'cover' && target.value.initialTab === 'capture' && target.value.pickCode)
    ? 'capture'
    : 'candidates'
  captureTimeInput.value = formatTimestampSeconds(loadDefaultCoverFrameSeconds())
  candidates.value = []
  selectedId.value = ''
  searchingAvatar.value = false
  avatarSearchKeyword.value = target.value.mode === 'avatar' ? target.value.name : ''
  loadingLocal.value = true

  const controller = new AbortController()
  activeController = controller
  const current = target.value

  try {
    const localItems = current.mode === 'cover'
      ? await collectLocalCoverCandidates(
          current.externalId,
          store.metaMap.get(current.mediaKey) ?? null,
        )
      : await collectLocalAvatarCandidates(
          {
            key: current.actorKey,
            name: current.name,
            aliases: current.aliases,
            avatarUrl: current.avatarUrl,
            scope: current.actorScope,
          },
          store.metaMap,
        )

    if (controller.signal.aborted)
      return

    candidates.value = localItems
    if (localItems[0])
      selectedId.value = localItems[0].id
    loadingLocal.value = false
    void preloadCandidatePreviews(localItems, controller.signal)
  }
  catch {
    if (!controller.signal.aborted)
      loadingLocal.value = false
  }
}

watch(target, () => {
  void initPickerSession()
})

onUnmounted(() => {
  cleanupPreviews()
})

function handleOpenChange(open: boolean) {
  if (!open)
    store.closeImagePicker()
}

async function handleProbeRemote() {
  if (!target.value || probingRemote.value)
    return

  probingRemote.value = true
  const controller = activeController ?? new AbortController()
  activeController = controller
  const current = target.value
  const existingUrls = new Set(candidates.value.map(item => item.url))

  try {
    const extra = current.mode === 'cover' && current.externalId
      ? await probeRemoteCoverCandidates(current.externalId, existingUrls, controller.signal)
      : current.mode === 'avatar'
        ? await probeRemoteAvatarCandidates(
            { name: current.name, aliases: current.aliases, scope: current.actorScope },
            existingUrls,
          )
        : []

    if (controller.signal.aborted)
      return

    if (extra.length === 0) {
      toast.info('未发现新的候选图片')
      return
    }

    candidates.value = [...candidates.value, ...extra]
    if (!selectedId.value && extra[0])
      selectedId.value = extra[0].id
    void preloadCandidatePreviews(extra, controller.signal)
  }
  finally {
    probingRemote.value = false
  }
}

async function handleSearchAvatarByKeyword() {
  const kw = avatarSearchKeyword.value.trim()
  if (!kw || target.value?.mode !== 'avatar' || searchingAvatar.value)
    return

  searchingAvatar.value = true
  const controller = activeController ?? new AbortController()
  activeController = controller
  const existingUrls = new Set(candidates.value.map(item => item.url))

  try {
    const extra = await searchAvatarCandidatesByKeyword(
      kw,
      store.metaMap,
      existingUrls,
      target.value.actorScope ?? 'jav',
    )
    if (controller.signal.aborted)
      return

    if (extra.length === 0) {
      toast.info(`未找到「${kw}」的新头像候选`)
      return
    }

    candidates.value = [...extra, ...candidates.value]
    selectedId.value = extra[0].id
    void preloadCandidatePreviews(extra, controller.signal)
    toast.success(`找到 ${extra.length} 个新头像候选`)
  }
  finally {
    searchingAvatar.value = false
  }
}

async function handleApplyCandidate() {
  const item = selectedCandidate.value
  const current = target.value
  if (!item || !current || submitting.value)
    return

  submitting.value = true
  try {
    const blob = previewBlobs.get(item.id)
      ?? await fetchCandidateBlob(item, activeController?.signal)

    if (current.mode === 'cover') {
      await store.applyCustomCover(current.mediaKey, blob, item.sourceLabel)
      toast.success('已更换作品封面')
    }
    else {
      await store.applyCustomAvatar(current.actorKey, blob, item.sourceLabel)
      toast.success('已更换演员头像')
    }
    store.closeImagePicker()
  }
  catch {
    toast.error('下载候选图片失败，请尝试其他候选或改用本地上传')
  }
  finally {
    submitting.value = false
  }
}

async function handleSelectedFile(file: File) {
  const validationError = validateUploadImageFile(file)
  if (validationError) {
    uploadError.value = validationError
    return
  }

  const seq = ++uploadSessionSeq
  const mode = target.value?.mode
  uploadError.value = ''
  compressing.value = true
  if (uploadPreviewUrl.value) {
    URL.revokeObjectURL(uploadPreviewUrl.value)
    uploadPreviewUrl.value = ''
  }

  try {
    if (mode === 'avatar') {
      const compressed = await compressCustomAvatar(file)
      if (seq !== uploadSessionSeq || !target.value)
        return
      uploadRawBlob.value = file
      uploadOriginalSize.value = file.size
      uploadCompressedSize.value = compressed.size
      uploadPreviewUrl.value = URL.createObjectURL(compressed)
    }
    else {
      const { thumbBlob, fullBlob } = await compressCustomCover(file)
      if (seq !== uploadSessionSeq || !target.value)
        return
      uploadRawBlob.value = file
      uploadOriginalSize.value = file.size
      uploadCompressedSize.value = fullBlob.size + thumbBlob.size
      uploadPreviewUrl.value = URL.createObjectURL(fullBlob)
    }
  }
  catch {
    if (seq !== uploadSessionSeq)
      return
    uploadError.value = '图片压缩失败，请尝试更换图片格式'
    uploadRawBlob.value = null
  }
  finally {
    if (seq === uploadSessionSeq)
      compressing.value = false
  }
}

function handleFileChange(event: Event) {
  const input = event.target as HTMLInputElement | null
  const file = input?.files?.[0]
  if (file)
    void handleSelectedFile(file)
  if (input)
    input.value = ''
}

function handleDrop(event: DragEvent) {
  isDragging.value = false
  const file = event.dataTransfer?.files?.[0]
  if (file)
    void handleSelectedFile(file)
}

useEventListener(window, 'paste', (event: ClipboardEvent) => {
  if (!target.value)
    return
  const items = Array.from(event.clipboardData?.items ?? [])
  const imageItem = items.find(item => item.type.startsWith('image/'))
  const file = imageItem?.getAsFile()
  if (!file)
    return
  activeTab.value = 'upload'
  void handleSelectedFile(file)
})

async function handleApplyUpload() {
  const blob = uploadRawBlob.value
  const current = target.value
  if (!blob || !current || submitting.value)
    return

  submitting.value = true
  try {
    if (current.mode === 'cover') {
      await store.applyCustomCover(current.mediaKey, blob, '本地上传')
      toast.success('已上传并应用自定义封面')
    }
    else {
      await store.applyCustomAvatar(current.actorKey, blob, '本地上传')
      toast.success('已上传并应用自定义头像')
    }
    store.closeImagePicker()
  }
  catch {
    toast.error('保存自定义图片失败')
  }
  finally {
    submitting.value = false
  }
}

async function handleResetDefault() {
  const current = target.value
  if (!current || submitting.value)
    return

  submitting.value = true
  try {
    if (current.mode === 'cover') {
      await store.resetCustomCover(current.mediaKey)
      toast.success('已恢复默认封面')
    }
    else {
      await store.resetCustomAvatar(current.actorKey)
      toast.success('已恢复默认头像')
    }
    store.closeImagePicker()
  }
  catch {
    toast.error('恢复默认失败')
  }
  finally {
    submitting.value = false
  }
}

function replaceCaptureFrames(items: Array<{ time: number, blob: Blob, fallbackThumb?: boolean }>) {
  captureFrames.value.forEach(item => URL.revokeObjectURL(item.previewUrl))
  const mapped: CapturedFrameItem[] = items.map((item, idx) => ({
    id: `cap-${item.time}-${idx}`,
    time: item.time,
    label: item.fallbackThumb ? '115 云端缩略图' : formatTimestampSeconds(item.time),
    blob: item.blob,
    previewUrl: URL.createObjectURL(item.blob),
  }))
  captureFrames.value = mapped
  selectedCaptureId.value = mapped[0]?.id ?? ''
}

async function handleCaptureSingle(overrideSeconds?: number) {
  const current = target.value
  if (!current || current.mode !== 'cover' || !current.pickCode || capturing.value)
    return

  const parsedSeconds = overrideSeconds ?? parseTimestampInput(captureTimeInput.value)
  if (parsedSeconds === null || parsedSeconds < 1) {
    captureError.value = '请输入有效的时间点（例如 05:00 或 300）'
    return
  }

  saveDefaultCoverFrameSeconds(parsedSeconds)
  captureTimeInput.value = formatTimestampSeconds(parsedSeconds)
  captureError.value = ''
  capturing.value = true
  captureController?.abort()
  const controller = new AbortController()
  captureController = controller

  try {
    const res = await captureVideoFrameCover(current.pickCode, parsedSeconds, {
      signal: controller.signal,
    })
    if (controller.signal.aborted || target.value?.mode !== 'cover')
      return
    replaceCaptureFrames([{
      time: res.actualSeconds,
      blob: res.blob,
      fallbackThumb: res.fallbackThumb,
    }])
    if (res.clamped) {
      toast.info(`影片总长较短，已自动回退到 ${formatTimestampSeconds(res.actualSeconds)} 截取`)
    }
  }
  catch (error) {
    if (!controller.signal.aborted) {
      captureError.value = error instanceof Error ? error.message : '截取影片截图失败'
    }
  }
  finally {
    if (captureController === controller) {
      capturing.value = false
    }
  }
}

function applyPresetAndCapture(seconds: number) {
  captureTimeInput.value = formatTimestampSeconds(seconds)
  void handleCaptureSingle(seconds)
}

async function handleCaptureBurst() {
  const current = target.value
  if (!current || current.mode !== 'cover' || !current.pickCode || capturing.value)
    return

  captureError.value = ''
  capturing.value = true
  captureController?.abort()
  const controller = new AbortController()
  captureController = controller

  try {
    const res = await captureVideoFrameBurst(current.pickCode, undefined, {
      signal: controller.signal,
    })
    if (controller.signal.aborted || target.value?.mode !== 'cover')
      return
    replaceCaptureFrames(res.items)
  }
  catch (error) {
    if (!controller.signal.aborted) {
      captureError.value = error instanceof Error ? error.message : '批量抽取影片截图失败'
    }
  }
  finally {
    if (captureController === controller) {
      capturing.value = false
    }
  }
}

async function handleApplyCapturedFrame() {
  const frame = selectedCaptureFrame.value
  const current = target.value
  if (!frame || !current || current.mode !== 'cover' || submitting.value)
    return

  submitting.value = true
  try {
    await store.applyCustomCover(current.mediaKey, frame.blob, `影片截图 (${frame.label})`)
    toast.success(`已应用影片截图 (${frame.label}) 作为封面`)
    store.closeImagePicker()
  }
  catch {
    toast.error('保存影片截图封面失败')
  }
  finally {
    submitting.value = false
  }
}
</script>
