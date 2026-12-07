<template>
  <Dialog
    :open="store.playlistPickerOpen"
    size="md"
    title="加入自定义片单"
    description="同一部作品可同时加入多个片单，不移动网盘原文件"
    @update:open="handleOpenChange"
  >
    <div class="flex flex-col gap-4 py-1">
      <!-- 目标作品摘要 -->
      <div class="flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-[#121215]/80 px-3 py-2 text-xs">
        <span class="min-w-0 truncate font-medium text-[#F4F4F5]" :title="targetSummary">
          {{ targetSummary }}
        </span>
        <span
          v-if="targetEntries.length > 1"
          class="shrink-0 text-[11px] text-[#71717A] tabular-nums"
        >
          批量操作
        </span>
      </div>

      <!-- 快速新建片单 -->
      <form class="flex items-center gap-2" @submit.prevent="handleQuickCreate">
        <input
          v-model="quickName"
          type="text"
          :maxlength="MAX_PLAYLIST_NAME_LENGTH"
          class="input input-sm input-bordered min-w-0 flex-1 rounded-xl bg-[#121215] text-xs"
          placeholder="输入新片单名称，回车快速创建并勾选..."
        >
        <Button
          type="submit"
          size="sm"
          variant="soft"
          color="primary"
          class="shrink-0 gap-1 rounded-xl px-3 text-xs"
          :disabled="!quickName.trim()"
        >
          <Icon :name="I.PLUS" class="text-xs" />
          <span>新建并勾选</span>
        </Button>
      </form>

      <!-- 已有片单多选列表 -->
      <div class="flex flex-col gap-1.5 text-xs">
        <span class="text-base-content/75 font-medium">
          选择归属片单 ({{ store.playlists.length }})
        </span>
        <div
          v-if="store.playlists.length === 0"
          class="rounded-xl border border-dashed border-white/[0.08] bg-[#121215]/50 py-6 text-center text-xs text-[#71717A]"
        >
          暂无自定义片单，可在上方输入名称直接新建
        </div>
        <div
          v-else
          class="flex max-h-64 flex-col gap-1.5 overflow-y-auto pr-0.5"
        >
          <button
            v-for="playlist in store.playlists"
            :key="playlist.id"
            type="button"
            class="flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl border px-3 py-2 text-left transition-colors"
            :class="draftStates[playlist.id] === 'all'
              ? 'border-[#B6F508]/50 bg-[#B6F508]/[0.08]'
              : draftStates[playlist.id] === 'partial'
                ? 'border-white/20 bg-white/[0.04]'
                : 'border-white/[0.08] bg-[#18181B] hover:bg-white/[0.04]'"
            @click="togglePlaylistState(playlist.id)"
          >
            <span class="flex min-w-0 items-center gap-2.5">
              <span
                class="flex size-4 shrink-0 items-center justify-center rounded border text-[11px] font-bold transition-colors"
                :class="draftStates[playlist.id] === 'all'
                  ? 'border-[#B6F508] bg-[#B6F508] text-[#09090B]'
                  : draftStates[playlist.id] === 'partial'
                    ? 'border-[#B6F508]/70 bg-[#B6F508]/20 text-[#B6F508]'
                    : 'border-white/30 bg-transparent text-transparent'"
              >
                {{ draftStates[playlist.id] === 'partial' ? '—' : '✓' }}
              </span>
              <span class="flex min-w-0 flex-col">
                <span class="truncate font-medium text-[#F4F4F5]">{{ playlist.name }}</span>
                <span
                  v-if="playlist.description"
                  class="truncate text-[11px] text-[#71717A]"
                >
                  {{ playlist.description }}
                </span>
              </span>
            </span>
            <span class="shrink-0 text-[11px] text-[#71717A] tabular-nums">
              {{ store.playlistCounts[playlist.id] ?? 0 }} 部
            </span>
          </button>
        </div>
      </div>
    </div>

    <template #actions>
      <div class="flex items-center justify-end gap-2">
        <Button
          variant="ghost"
          size="sm"
          class="rounded-full"
          @click="store.closeAddToPlaylistDialog()"
        >
          取消
        </Button>
        <Button
          color="primary"
          size="sm"
          class="rounded-full px-4"
          :disabled="store.playlists.length === 0"
          @click="handleSave"
        >
          保存
        </Button>
      </div>
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import type { PlaylistSelectionChange } from '@/utils/mediaIndex'
import { Button, Dialog } from '@115master/ui'
import { computed, reactive, shallowRef, watch } from 'vue'
import { useToast } from '@/components'
import { I, Icon } from '@/icons'
import { useMediaLibraryStore } from '@/store/mediaLibrary'
import { MAX_PLAYLIST_NAME_LENGTH } from '@/utils/mediaIndex'

type SelectionTriState = 'all' | 'partial' | 'none'

const store = useMediaLibraryStore()
const toast = useToast()

const quickName = shallowRef('')
const initialStates = reactive<Record<string, SelectionTriState>>({})
const draftStates = reactive<Record<string, SelectionTriState>>({})

const targetEntries = computed(() => store.playlistPickerEntries)
const targetSummary = computed(() => {
  if (targetEntries.value.length === 0)
    return ''
  if (targetEntries.value.length === 1) {
    const entry = targetEntries.value[0]!
    return entry.meta?.title
      || store.libraryIndex.workTitleByMediaKey.get(entry.mediaKey)
      || entry.externalId
      || entry.files[0]?.name
      || '未命名作品'
  }
  return `已选 ${targetEntries.value.length} 部作品`
})

function computeInitialState(playlistId: string): SelectionTriState {
  if (targetEntries.value.length === 0)
    return 'none'
  const keySet = store.playlistMembership.entryKeysByPlaylistId.get(playlistId)
  if (!keySet || keySet.size === 0)
    return 'none'
  let hitCount = 0
  for (const entry of targetEntries.value) {
    if (keySet.has(entry.mediaKey))
      hitCount += 1
  }
  if (hitCount === 0)
    return 'none'
  if (hitCount === targetEntries.value.length)
    return 'all'
  return 'partial'
}

function resetStateMaps() {
  for (const key of Object.keys(initialStates))
    delete initialStates[key]
  for (const key of Object.keys(draftStates))
    delete draftStates[key]
  for (const playlist of store.playlists) {
    const state = computeInitialState(playlist.id)
    initialStates[playlist.id] = state
    draftStates[playlist.id] = state
  }
}

watch(
  () => [store.playlistPickerOpen, store.playlistPickerEntries] as const,
  ([open]) => {
    if (!open)
      return
    quickName.value = ''
    resetStateMaps()
  },
  { immediate: true },
)

function handleOpenChange(open: boolean) {
  if (!open)
    store.closeAddToPlaylistDialog()
}

function togglePlaylistState(playlistId: string) {
  const current = draftStates[playlistId] ?? 'none'
  draftStates[playlistId] = current === 'all' ? 'none' : 'all'
}

function handleQuickCreate() {
  const name = quickName.value.trim()
  if (!name)
    return
  const created = store.createPlaylist({ name })
  if (!created) {
    toast.error('新建片单失败，请检查名称')
    return
  }
  initialStates[created.id] = 'none'
  draftStates[created.id] = 'all'
  quickName.value = ''
  toast.success(`已新建片单「${created.name}」`)
}

function handleSave() {
  const changes: PlaylistSelectionChange[] = []
  for (const playlist of store.playlists) {
    const prev = initialStates[playlist.id] ?? 'none'
    const next = draftStates[playlist.id] ?? 'none'
    if (prev === next)
      continue
    if (next === 'all')
      changes.push({ playlistId: playlist.id, action: 'add' })
    else if (next === 'none')
      changes.push({ playlistId: playlist.id, action: 'remove' })
  }

  if (changes.length === 0) {
    store.closeAddToPlaylistDialog()
    return
  }

  store.applyPlaylistSelection(targetEntries.value, changes)
  const addCount = changes.filter(item => item.action === 'add').length
  const removeCount = changes.filter(item => item.action === 'remove').length
  if (addCount > 0 && removeCount === 0)
    toast.success(`已加入 ${addCount} 个片单`)
  else if (removeCount > 0 && addCount === 0)
    toast.success(`已从 ${removeCount} 个片单移出`)
  else
    toast.success('已更新片单归属')

  store.closeAddToPlaylistDialog()
}
</script>
