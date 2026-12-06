<template>
  <Dialog
    :open="open"
    size="md"
    title="合并为合集"
    description="将选中的影视聚合为同一张合集卡片（不移动网盘原文件，可随时移出成员或解散恢复）"
    @update:open="emit('update:open', $event)"
  >
    <div class="flex flex-col gap-4 py-1">
      <!-- 模式切换（当当前视图已有手动合集时） -->
      <div
        v-if="existingCollections.length > 0"
        class="inline-flex w-fit items-center gap-1 rounded-full border border-white/[0.08] bg-[#121215] p-1 text-xs"
      >
        <button
          type="button"
          class="rounded-full px-3 py-1 transition-colors"
          :class="mode === 'create' ? 'bg-[#B6F508] font-semibold text-[#09090B]' : 'text-[#A1A1AA] hover:text-[#F4F4F5]'"
          @click="mode = 'create'"
        >
          新建合集
        </button>
        <button
          type="button"
          class="rounded-full px-3 py-1 transition-colors"
          :class="mode === 'append' ? 'bg-[#B6F508] font-semibold text-[#09090B]' : 'text-[#A1A1AA] hover:text-[#F4F4F5]'"
          @click="mode = 'append'"
        >
          加入已有合集 ({{ existingCollections.length }})
        </button>
      </div>

      <!-- 新建合集表单 -->
      <template v-if="mode === 'create'">
        <label class="flex flex-col gap-1 text-xs">
          <span class="text-base-content/75 font-medium">合集名称</span>
          <input
            v-model="titleInput"
            type="text"
            class="input input-sm input-bordered w-full rounded-xl bg-[#121215] text-xs"
            placeholder="输入合集标题..."
          >
        </label>

        <div v-if="coverCandidates.length > 0" class="flex flex-col gap-1.5 text-xs">
          <span class="text-base-content/75 font-medium">选择封面（可选）</span>
          <div class="flex gap-2 overflow-x-auto pb-1">
            <button
              v-for="item in coverCandidates"
              :key="item.url"
              type="button"
              class="relative shrink-0 overflow-hidden rounded-lg border transition-all"
              :class="selectedCoverUrl === item.url
                ? 'border-[#B6F508] ring-2 ring-[#B6F508]/60'
                : 'border-white/10 opacity-75 hover:opacity-100'"
              :title="item.label"
              @click="selectCover(item)"
            >
              <img
                :src="item.url"
                :alt="item.label"
                referrerpolicy="no-referrer"
                class="h-16 w-24 object-cover"
              >
            </button>
          </div>
        </div>

        <label class="flex flex-col gap-1 text-xs">
          <span class="text-base-content/75 font-medium">合集简介（可选）</span>
          <textarea
            v-model="overviewInput"
            rows="2"
            class="textarea textarea-bordered rounded-xl bg-[#121215] text-xs"
            placeholder="输入合集备注或简介..."
          />
        </label>
      </template>

      <!-- 加入已有合集 -->
      <div v-else class="flex flex-col gap-1.5 text-xs">
        <span class="text-base-content/75 font-medium">选择目标合集</span>
        <div class="flex max-h-40 flex-col gap-1.5 overflow-y-auto pr-0.5">
          <label
            v-for="col in existingCollections"
            :key="col.id"
            class="flex cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2 transition-colors"
            :class="targetCollectionId === col.id
              ? 'border-[#B6F508]/50 bg-[#B6F508]/[0.08]'
              : 'border-white/[0.08] bg-[#18181B] hover:bg-white/[0.04]'"
          >
            <span class="flex min-w-0 items-center gap-2">
              <input
                v-model="targetCollectionId"
                type="radio"
                name="target-manual-collection"
                class="radio radio-xs radio-primary shrink-0"
                :value="col.id"
              >
              <span class="truncate font-medium text-[#F4F4F5]">{{ col.title }}</span>
            </span>
            <span class="shrink-0 text-[11px] text-[#71717A] tabular-nums">
              现有 {{ col.fids.length }} 个视频
            </span>
          </label>
        </div>
      </div>

      <!-- 成员作品预览与排序 -->
      <div class="flex flex-col gap-1.5 text-xs">
        <span class="text-base-content/75 font-medium">
          待合并作品（{{ orderedEntries.length }} 部 · {{ totalFilesCount }} 个视频）
        </span>
        <div class="flex max-h-44 flex-col gap-1 overflow-y-auto rounded-xl border border-white/[0.06] bg-[#121215]/70 p-2">
          <div
            v-for="(entry, index) in orderedEntries"
            :key="entry.mediaKey"
            class="flex items-center justify-between gap-2 rounded-lg bg-[#18181B]/90 px-2.5 py-1.5"
          >
            <div class="flex min-w-0 flex-1 items-center gap-2">
              <span class="w-5 shrink-0 text-[11px] text-[#71717A] tabular-nums">#{{ index + 1 }}</span>
              <span class="truncate text-[#F4F4F5]" :title="getEntryTitle(entry)">
                {{ getEntryTitle(entry) }}
              </span>
              <span
                v-if="entry.externalId"
                class="shrink-0 rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-[#A1A1AA]"
              >
                {{ entry.externalId }}
              </span>
              <span class="shrink-0 text-[11px] text-[#71717A] tabular-nums">
                {{ entry.files.length }} 文件
              </span>
            </div>
            <div class="flex shrink-0 items-center gap-0.5">
              <button
                type="button"
                class="btn btn-ghost btn-xs btn-square text-[#A1A1AA] hover:text-[#F4F4F5] disabled:opacity-30"
                title="上移"
                aria-label="上移"
                :disabled="index === 0"
                @click="moveEntry(index, -1)"
              >
                ↑
              </button>
              <button
                type="button"
                class="btn btn-ghost btn-xs btn-square text-[#A1A1AA] hover:text-[#F4F4F5] disabled:opacity-30"
                title="下移"
                aria-label="下移"
                :disabled="index === orderedEntries.length - 1"
                @click="moveEntry(index, 1)"
              >
                ↓
              </button>
              <button
                type="button"
                class="btn btn-ghost btn-xs btn-square hover:text-error text-[#A1A1AA] disabled:opacity-30"
                title="移出列表"
                aria-label="移出列表"
                :disabled="orderedEntries.length <= 1"
                @click="removeEntry(entry.mediaKey)"
              >
                <Icon :name="I.CLOSE" class="text-xs" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>

    <template #actions>
      <div class="flex items-center justify-end gap-2">
        <Button
          variant="ghost"
          size="sm"
          class="rounded-full"
          @click="emit('update:open', false)"
        >
          取消
        </Button>
        <Button
          color="primary"
          size="sm"
          class="rounded-full px-4"
          :disabled="!canSubmit"
          @click="handleSubmit"
        >
          {{ mode === 'create' ? '确认合并为合集' : '确认加入合集' }}
        </Button>
      </div>
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import type { LibraryEntry, ManualCollection, ManualCollectionScope } from '@/utils/mediaIndex'
import { Button, Dialog } from '@115master/ui'
import { computed, ref, shallowRef, watch } from 'vue'
import { useToast } from '@/components'
import { I, Icon } from '@/icons'
import { useMediaLibraryStore } from '@/store/mediaLibrary'

const props = defineProps<{
  open: boolean
  entries: LibraryEntry[]
  scope: ManualCollectionScope
  sectionId?: string
  existingCollections: ManualCollection[]
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  'merged': [mediaKey: string]
}>()

const store = useMediaLibraryStore()
const toast = useToast()

const mode = shallowRef<'create' | 'append'>('create')
const titleInput = shallowRef('')
const overviewInput = shallowRef('')
const selectedCoverUrl = shallowRef('')
const selectedCoverReferer = shallowRef('')
const targetCollectionId = shallowRef('')
const orderedEntries = ref<LibraryEntry[]>([])

function getEntryTitle(entry: LibraryEntry): string {
  return entry.meta?.title || entry.externalId || entry.files[0]?.name || '未命名作品'
}

function suggestCollectionTitle(entries: LibraryEntry[]): string {
  if (entries.length === 0)
    return '自定义合集'
  const firstTitle = getEntryTitle(entries[0]!).trim()
  if (entries.length === 1)
    return firstTitle
  const titles = entries.map(item => getEntryTitle(item).trim()).filter(Boolean)
  if (titles.length >= 2) {
    let prefix = titles[0]!
    for (const item of titles.slice(1)) {
      while (prefix && !item.startsWith(prefix))
        prefix = prefix.slice(0, -1)
    }
    const cleanPrefix = prefix.replace(/[\s\-_:：·.]+$/, '').trim()
    if (cleanPrefix.length >= 3)
      return `${cleanPrefix} 合集`
  }
  return `${firstTitle.slice(0, 24)} 等 ${entries.length} 部合集`
}

const coverCandidates = computed(() => {
  const seen = new Set<string>()
  const list: Array<{ url: string, referer?: string, label: string }> = []
  for (const entry of orderedEntries.value) {
    const url = entry.meta?.coverUrl?.trim()
    if (!url || seen.has(url))
      continue
    seen.add(url)
    list.push({
      url,
      referer: entry.meta?.coverReferer,
      label: getEntryTitle(entry),
    })
  }
  return list
})

const totalFilesCount = computed(() =>
  orderedEntries.value.reduce((sum, item) => sum + item.files.length, 0),
)

const canSubmit = computed(() => {
  if (totalFilesCount.value === 0)
    return false
  if (mode.value === 'append')
    return Boolean(targetCollectionId.value)
  return orderedEntries.value.length >= 2 && Boolean(titleInput.value.trim())
})

watch(
  () => props.open,
  (isOpen) => {
    if (!isOpen)
      return
    orderedEntries.value = [...props.entries]
    const shouldAppend = props.entries.length < 2 && props.existingCollections.length > 0
    mode.value = shouldAppend ? 'append' : 'create'
    titleInput.value = suggestCollectionTitle(orderedEntries.value)
    overviewInput.value = ''
    targetCollectionId.value = props.existingCollections[0]?.id ?? ''
    const firstCover = coverCandidates.value[0]
    selectedCoverUrl.value = firstCover?.url ?? ''
    selectedCoverReferer.value = firstCover?.referer ?? ''
  },
  { immediate: true },
)

function selectCover(item: { url: string, referer?: string }) {
  selectedCoverUrl.value = item.url
  selectedCoverReferer.value = item.referer ?? ''
}

function moveEntry(index: number, delta: -1 | 1) {
  const nextIndex = index + delta
  if (nextIndex < 0 || nextIndex >= orderedEntries.value.length)
    return
  const next = orderedEntries.value.slice()
  const [moved] = next.splice(index, 1)
  if (moved)
    next.splice(nextIndex, 0, moved)
  orderedEntries.value = next
}

function removeEntry(mediaKey: string) {
  if (orderedEntries.value.length <= 1)
    return
  orderedEntries.value = orderedEntries.value.filter(item => item.mediaKey !== mediaKey)
}

function handleSubmit() {
  if (!canSubmit.value)
    return
  const fids = orderedEntries.value.flatMap(entry => entry.files.map(file => file.fid))
  if (fids.length === 0)
    return

  if (mode.value === 'append') {
    const targetId = targetCollectionId.value
    const target = props.existingCollections.find(item => item.id === targetId)
    store.appendToManualCollection(targetId, fids)
    const sectionPrefix = target?.sectionId ? `sec:${target.sectionId}:` : ''
    toast.success(`已将 ${orderedEntries.value.length} 部影视加入合集「${target?.title ?? '目标合集'}」`)
    emit('merged', `${sectionPrefix}collection:manual:${targetId}`)
    emit('update:open', false)
    return
  }

  const created = store.createManualCollection({
    title: titleInput.value.trim(),
    scope: props.scope,
    ...(props.sectionId ? { sectionId: props.sectionId } : {}),
    fids,
    ...(selectedCoverUrl.value ? { coverUrl: selectedCoverUrl.value } : {}),
    ...(selectedCoverReferer.value ? { coverReferer: selectedCoverReferer.value } : {}),
    ...(overviewInput.value.trim() ? { overview: overviewInput.value.trim() } : {}),
  })
  if (!created) {
    toast.error('创建合集失败，请检查名称与所选视频')
    return
  }
  const sectionPrefix = created.sectionId ? `sec:${created.sectionId}:` : ''
  toast.success(`已合并 ${orderedEntries.value.length} 部影视为合集「${created.title}」`)
  emit('merged', `${sectionPrefix}collection:manual:${created.id}`)
  emit('update:open', false)
}
</script>
