<template>
  <Dialog
    :open="Boolean(store.playlistFormTarget)"
    size="md"
    :title="isEdit ? '编辑片单' : '新建自定义片单'"
    description="跨目录、跨栏目非互斥收藏片单，仅作用于本地影视库，不移动网盘原文件"
    @update:open="handleOpenChange"
  >
    <div class="flex flex-col gap-4 py-1">
      <label class="flex flex-col gap-1 text-xs">
        <span class="text-base-content/75 font-medium">片单名称</span>
        <input
          v-model="nameInput"
          type="text"
          autofocus
          :maxlength="MAX_PLAYLIST_NAME_LENGTH"
          class="input input-sm input-bordered w-full rounded-xl bg-[#121215] text-xs"
          placeholder="例如：周末待看、经典高分、跨库合集..."
          @keydown.enter.prevent="handleSubmit"
        >
      </label>

      <label class="flex flex-col gap-1 text-xs">
        <span class="text-base-content/75 font-medium">片单简介（可选）</span>
        <textarea
          v-model="descriptionInput"
          rows="2"
          :maxlength="MAX_PLAYLIST_DESCRIPTION_LENGTH"
          class="textarea textarea-bordered rounded-xl bg-[#121215] text-xs"
          placeholder="输入片单备注或收藏说明..."
        />
      </label>

      <label class="flex cursor-pointer items-center gap-2.5 text-xs text-[#E4E4E7]">
        <input
          v-model="pinnedInput"
          type="checkbox"
          class="checkbox checkbox-xs checkbox-primary"
        >
        <span>置顶到左侧主栏目区（与物理栏目并列展示）</span>
      </label>

      <!-- 创建模式下预设收录作品提示 -->
      <div
        v-if="!isEdit && initialEntries.length > 0"
        class="rounded-xl border border-[#B6F508]/25 bg-[#B6F508]/10 px-3 py-2 text-xs text-[#E4E4E7]"
      >
        创建后将自动收录 <span class="font-semibold text-[#B6F508]">{{ initialEntries.length }}</span> 部作品（不移动网盘原文件）。
      </div>

      <!-- 编辑模式下管理片单内作品顺序 -->
      <div v-if="isEdit" class="flex flex-col gap-2 text-xs">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span class="text-base-content/75 font-medium">
            片单作品顺序（{{ draftItems.length }} 部）
          </span>
          <div v-if="draftItems.length > 1" class="flex items-center gap-1">
            <button
              type="button"
              class="btn btn-ghost btn-xs rounded-lg text-[11px] font-normal text-[#A1A1AA] hover:text-[#F4F4F5]"
              @click="sortDraftBy('title')"
            >
              按名称
            </button>
            <button
              type="button"
              class="btn btn-ghost btn-xs rounded-lg text-[11px] font-normal text-[#A1A1AA] hover:text-[#F4F4F5]"
              @click="sortDraftBy('mtime')"
            >
              按最新入库
            </button>
            <button
              type="button"
              class="btn btn-ghost btn-xs rounded-lg text-[11px] font-normal text-[#A1A1AA] hover:text-[#F4F4F5]"
              @click="reverseDraft"
            >
              反序
            </button>
          </div>
        </div>

        <div
          v-if="draftItems.length === 0"
          class="rounded-xl border border-dashed border-white/[0.08] bg-[#121215]/50 py-5 text-center text-xs text-[#71717A]"
        >
          该片单暂无作品
        </div>
        <div
          v-else
          class="flex max-h-56 flex-col gap-1 overflow-y-auto rounded-xl border border-white/[0.06] bg-[#121215]/70 p-2"
        >
          <div
            v-for="(row, index) in resolvedDraftRows"
            :key="row.item.mediaKey"
            class="flex items-center justify-between gap-2 rounded-lg bg-[#18181B]/90 px-2.5 py-1.5"
          >
            <div class="flex min-w-0 flex-1 items-center gap-2">
              <span class="w-6 shrink-0 text-[11px] text-[#71717A] tabular-nums">#{{ index + 1 }}</span>
              <span class="truncate text-[#F4F4F5]" :title="row.title">
                {{ row.title }}
              </span>
              <span
                v-if="row.badge"
                class="shrink-0 rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-[#A1A1AA]"
              >
                {{ row.badge }}
              </span>
            </div>
            <div class="flex shrink-0 items-center gap-0.5">
              <button
                type="button"
                class="btn btn-ghost btn-xs btn-square text-[#A1A1AA] hover:text-[#F4F4F5] disabled:opacity-30"
                title="置顶"
                aria-label="置顶"
                :disabled="index === 0"
                @click="pinToTop(index)"
              >
                <Icon :name="I.TOP" class="text-xs" />
              </button>
              <button
                type="button"
                class="btn btn-ghost btn-xs btn-square text-[#A1A1AA] hover:text-[#F4F4F5] disabled:opacity-30"
                title="上移"
                aria-label="上移"
                :disabled="index === 0"
                @click="moveItem(index, -1)"
              >
                ↑
              </button>
              <button
                type="button"
                class="btn btn-ghost btn-xs btn-square text-[#A1A1AA] hover:text-[#F4F4F5] disabled:opacity-30"
                title="下移"
                aria-label="下移"
                :disabled="index === draftItems.length - 1"
                @click="moveItem(index, 1)"
              >
                ↓
              </button>
              <button
                type="button"
                class="btn btn-ghost btn-xs btn-square hover:text-error text-[#A1A1AA]"
                title="移出片单"
                aria-label="移出片单"
                @click="removeItem(index)"
              >
                <Icon :name="I.CLOSE" class="text-xs" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>

    <template #actions>
      <div class="flex w-full items-center justify-between gap-2">
        <div>
          <Button
            v-if="isEdit"
            variant="ghost"
            color="error"
            size="sm"
            class="rounded-full"
            @click="handleDelete"
          >
            删除片单
          </Button>
        </div>
        <div class="flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            class="rounded-full"
            @click="store.closePlaylistFormDialog()"
          >
            取消
          </Button>
          <Button
            color="primary"
            size="sm"
            class="rounded-full px-4"
            :disabled="!nameInput.trim()"
            @click="handleSubmit"
          >
            {{ isEdit ? '保存修改' : '创建片单' }}
          </Button>
        </div>
      </div>
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import type { LibraryEntry, MediaPlaylistItem } from '@/utils/mediaIndex'
import { Button, Dialog } from '@115master/ui'
import { computed, ref, shallowRef, watch } from 'vue'
import { useAppDialog } from '@/app/dialog'
import { useToast } from '@/components'
import { I, Icon } from '@/icons'
import { useMediaLibraryStore } from '@/store/mediaLibrary'
import { MAX_PLAYLIST_DESCRIPTION_LENGTH, MAX_PLAYLIST_NAME_LENGTH } from '@/utils/mediaIndex'

const store = useMediaLibraryStore()
const dialog = useAppDialog()
const toast = useToast()

const nameInput = shallowRef('')
const descriptionInput = shallowRef('')
const pinnedInput = shallowRef(false)
const draftItems = ref<MediaPlaylistItem[]>([])
const initialEntries = shallowRef<LibraryEntry[]>([])

const isEdit = computed(() => store.playlistFormTarget?.mode === 'edit')
const editingPlaylist = computed(() => {
  const target = store.playlistFormTarget
  if (!target || target.mode !== 'edit')
    return undefined
  return store.playlists.find(item => item.id === target.playlistId)
})

const fidToEntryMap = computed(() => {
  const map = new Map<string, LibraryEntry>()
  for (const entry of store.entries) {
    for (const file of entry.files) {
      if (file.fid && !map.has(file.fid))
        map.set(file.fid, entry)
    }
  }
  return map
})

function resolveItemEntry(item: MediaPlaylistItem): LibraryEntry | undefined {
  const direct = store.getEntry(item.mediaKey)
  if (direct)
    return direct
  if (item.fids) {
    for (const fid of item.fids) {
      const hit = fidToEntryMap.value.get(fid)
      if (hit)
        return hit
    }
  }
  return undefined
}

const resolvedDraftRows = computed(() =>
  draftItems.value.map((item) => {
    const entry = resolveItemEntry(item)
    const title = entry
      ? (entry.meta?.title || store.libraryIndex.workTitleByMediaKey.get(entry.mediaKey) || entry.externalId || entry.files[0]?.name || item.mediaKey)
      : `已离线 / 未索引 (${item.mediaKey})`
    const badge = entry?.kind === 'movie' || entry?.kind === 'tv'
      ? '院线'
      : entry?.externalId || (entry?.kind === 'collection' ? '合集' : '')
    return {
      item,
      entry,
      title,
      badge,
    }
  }),
)

watch(
  () => store.playlistFormTarget,
  (target) => {
    if (!target)
      return
    if (target.mode === 'create') {
      nameInput.value = target.initialName ?? ''
      descriptionInput.value = target.initialDescription ?? ''
      pinnedInput.value = false
      draftItems.value = []
      initialEntries.value = target.initialEntries ? [...target.initialEntries] : []
      return
    }
    initialEntries.value = []
    const existing = store.playlists.find(item => item.id === target.playlistId)
    if (!existing) {
      store.closePlaylistFormDialog()
      return
    }
    nameInput.value = existing.name
    descriptionInput.value = existing.description ?? ''
    pinnedInput.value = Boolean(existing.pinnedToSider)
    draftItems.value = existing.items.map(item => ({
      ...item,
      ...(item.fids ? { fids: [...item.fids] } : {}),
    }))
  },
  { immediate: true },
)

function handleOpenChange(open: boolean) {
  if (!open)
    store.closePlaylistFormDialog()
}

function pinToTop(index: number) {
  if (index <= 0 || index >= draftItems.value.length)
    return
  const next = draftItems.value.slice()
  const [moved] = next.splice(index, 1)
  if (moved)
    next.unshift(moved)
  draftItems.value = next
}

function moveItem(index: number, delta: -1 | 1) {
  const nextIndex = index + delta
  if (nextIndex < 0 || nextIndex >= draftItems.value.length)
    return
  const next = draftItems.value.slice()
  const [moved] = next.splice(index, 1)
  if (moved)
    next.splice(nextIndex, 0, moved)
  draftItems.value = next
}

function removeItem(index: number) {
  draftItems.value = draftItems.value.filter((_, idx) => idx !== index)
}

function sortDraftBy(mode: 'title' | 'mtime') {
  const rows = resolvedDraftRows.value.slice()
  rows.sort((a, b) => {
    if (mode === 'mtime')
      return (b.entry?.latestMtime ?? 0) - (a.entry?.latestMtime ?? 0)
    return a.title.localeCompare(b.title, 'zh-CN', { numeric: true, sensitivity: 'base' })
  })
  draftItems.value = rows.map(row => row.item)
}

function reverseDraft() {
  draftItems.value = draftItems.value.slice().reverse()
}

function handleSubmit() {
  const name = nameInput.value.trim()
  if (!name)
    return

  if (isEdit.value && editingPlaylist.value) {
    store.updatePlaylist(editingPlaylist.value.id, {
      name,
      description: descriptionInput.value,
      pinnedToSider: pinnedInput.value,
      items: draftItems.value,
    })
    toast.success(`已保存片单「${name}」`)
    store.closePlaylistFormDialog()
    return
  }

  const presetEntries = initialEntries.value
  const created = store.createPlaylist({
    name,
    description: descriptionInput.value,
    pinnedToSider: pinnedInput.value,
    ...(presetEntries.length > 0 ? { entries: presetEntries } : {}),
  })
  if (!created) {
    toast.error('创建片单失败')
    return
  }
  if (presetEntries.length > 0) {
    store.setView(`playlist:${created.id}`)
    toast.success(`已创建片单「${created.name}」（收录 ${presetEntries.length} 部作品）`)
  }
  else {
    toast.success(`已创建片单「${created.name}」`)
  }
  store.closePlaylistFormDialog()
}

async function handleDelete() {
  if (!editingPlaylist.value)
    return
  const target = editingPlaylist.value
  const confirmed = await dialog.confirm({
    title: '删除片单',
    content: `确定删除片单「${target.name}」吗？仅移除片单本身，不会删除任何网盘原文件或刮削缓存。`,
    confirmText: '确认删除',
    cancelText: '取消',
  })
  if (!confirmed)
    return
  store.deletePlaylist(target.id)
  toast.success(`已删除片单「${target.name}」`)
  store.closePlaylistFormDialog()
}
</script>
