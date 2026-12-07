<template>
  <Dialog
    :open="store.nonJunkDialogOpen"
    size="lg"
    title="非垃圾视频与目录白名单"
    description="加入白名单的视频文件与目录（含其下全部子目录）将永久排除在疑似广告/垃圾筛选之外，也不会在展示墙被自动隐藏。"
    cancel-text="关闭"
    @update:open="handleOpenChange"
  >
    <div class="flex max-h-[66vh] flex-col gap-3 py-1">
      <!-- 顶部 Tab 与关键词过滤 -->
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label="非垃圾白名单分类"
          class="bg-base-200/70 border-base-content/10 inline-flex items-center gap-1 rounded-full border p-0.5 text-xs"
        >
          <button
            type="button"
            role="tab"
            :aria-selected="activeTab === 'folders'"
            class="cursor-pointer rounded-full px-3 py-1 transition-colors"
            :class="activeTab === 'folders'
              ? 'bg-primary text-primary-content font-medium'
              : 'text-base-content/70 hover:text-base-content'"
            @click="activeTab = 'folders'"
          >
            白名单目录 ({{ store.nonJunkFolders.length }})
          </button>
          <button
            type="button"
            role="tab"
            :aria-selected="activeTab === 'files'"
            class="cursor-pointer rounded-full px-3 py-1 transition-colors"
            :class="activeTab === 'files'
              ? 'bg-primary text-primary-content font-medium'
              : 'text-base-content/70 hover:text-base-content'"
            @click="activeTab = 'files'"
          >
            白名单视频 ({{ store.nonJunkFiles.length }})
          </button>
        </div>

        <input
          v-model="keyword"
          type="text"
          placeholder="搜索目录或文件名..."
          class="input input-xs input-bordered bg-base-100/70 w-52 rounded-full px-3"
        >
      </div>

      <!-- 白名单目录操作栏 -->
      <div v-if="activeTab === 'folders'" class="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span class="text-base-content/60">
          已保护 {{ store.nonJunkFolders.length }} 个目录（自动覆盖嵌套子目录）
        </span>
        <div class="flex items-center gap-2">
          <Button
            size="xs"
            variant="soft"
            color="primary"
            class="gap-1 rounded-full"
            @click="handlePickFolders"
          >
            <Icon :name="I.FOLDER_OPEN" class="text-xs" />
            <span>选择网盘目录…</span>
          </Button>
          <Button
            v-if="store.nonJunkFolders.length > 0"
            size="xs"
            variant="ghost"
            color="error"
            class="rounded-full"
            @click="handleClearFolders"
          >
            清空全部目录
          </Button>
        </div>
      </div>

      <!-- 白名单视频操作栏 -->
      <div v-else class="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span class="text-base-content/60">
          已保护 {{ store.nonJunkFiles.length }} 个视频文件
        </span>
        <Button
          v-if="store.nonJunkFiles.length > 0"
          size="xs"
          variant="ghost"
          color="error"
          class="rounded-full"
          @click="handleClearFiles"
        >
          清空全部视频
        </Button>
      </div>

      <!-- 列表内容区 -->
      <div class="min-h-0 flex-1 overflow-y-auto pr-1">
        <template v-if="activeTab === 'folders'">
          <div
            v-if="filteredFolders.length === 0"
            class="text-base-content/50 flex min-h-40 flex-col items-center justify-center gap-2 rounded-xl border border-white/[0.06] bg-[#121215]/60 p-6 text-xs"
          >
            <span>{{ store.nonJunkFolders.length === 0 ? '暂无白名单目录，点击右上角「选择网盘目录…」或直接在垃圾清理列表中排除目录' : '没有匹配的目录' }}</span>
          </div>

          <div v-else class="flex flex-col gap-1.5">
            <div
              v-for="folder in filteredFolders"
              :key="folder.cid"
              class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-[#18181B] px-3 py-2 text-xs"
            >
              <div class="flex min-w-0 flex-1 flex-col gap-0.5">
                <div class="flex min-w-0 items-center gap-1.5 font-medium text-[#F4F4F5]">
                  <Icon :name="I.FOLDER_OPEN" class="text-primary shrink-0 text-sm" />
                  <span class="truncate">{{ getFolderName(folder.cid, folder.name) }}</span>
                </div>
                <span class="truncate text-[11px] text-[#71717A]" :title="getFolderPath(folder.cid, folder.path)">
                  {{ getFolderPath(folder.cid, folder.path) }}
                </span>
              </div>

              <div class="flex shrink-0 items-center gap-1">
                <Button
                  size="xs"
                  variant="ghost"
                  class="rounded-full"
                  @click="openNativeFolder(folder.cid)"
                >
                  打开目录
                </Button>
                <Button
                  size="xs"
                  variant="ghost"
                  color="error"
                  class="rounded-full"
                  @click="handleRemoveFolder(folder.cid, getFolderName(folder.cid, folder.name))"
                >
                  移除
                </Button>
              </div>
            </div>
          </div>
        </template>

        <template v-else>
          <div
            v-if="filteredFiles.length === 0"
            class="text-base-content/50 flex min-h-40 flex-col items-center justify-center gap-2 rounded-xl border border-white/[0.06] bg-[#121215]/60 p-6 text-xs"
          >
            <span>{{ store.nonJunkFiles.length === 0 ? '暂无白名单视频，可在垃圾清理列表、海报墙或作品详情页右键标记为非垃圾视频' : '没有匹配的视频文件' }}</span>
          </div>

          <div v-else class="flex flex-col gap-1.5">
            <div
              v-for="file in filteredFiles"
              :key="file.fid"
              class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-[#18181B] px-3 py-2 text-xs"
            >
              <div class="flex min-w-0 flex-1 flex-col gap-0.5">
                <span class="truncate font-medium text-[#F4F4F5]" :title="file.name">
                  {{ file.name }}
                </span>
                <span v-if="file.cid" class="truncate text-[11px] text-[#71717A]">
                  所在目录：{{ folderPaths.getLabel(file.cid) }}
                </span>
              </div>

              <div class="flex shrink-0 items-center gap-1">
                <Button
                  v-if="file.cid"
                  size="xs"
                  variant="ghost"
                  class="rounded-full"
                  @click="openNativeFolder(file.cid)"
                >
                  打开目录
                </Button>
                <Button
                  size="xs"
                  variant="ghost"
                  color="error"
                  class="rounded-full"
                  @click="handleRemoveFile(file.fid, file.name)"
                >
                  移除
                </Button>
              </div>
            </div>
          </div>
        </template>
      </div>
    </div>

    <template #actions>
      <div class="flex justify-end">
        <Button size="sm" variant="soft" class="rounded-full" @click="store.closeNonJunkWhitelistDialog()">
          关闭
        </Button>
      </div>
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import { Button, Dialog } from '@115master/ui'
import { computed, ref, watch } from 'vue'
import { useToast } from '@/components'
import { I, Icon } from '@/icons'
import { openNativeFolder } from '@/pages/library/useLibraryFileActions'
import { useMediaLibraryStore } from '@/store/mediaLibrary'
import { useFolderPathLabels } from '@/utils/driveFolderPath'

const store = useMediaLibraryStore()
const toast = useToast()
const folderPaths = useFolderPathLabels()

const activeTab = ref<'folders' | 'files'>('folders')
const keyword = ref('')

watch(
  () => store.nonJunkDialogOpen,
  (open) => {
    if (!open)
      return
    keyword.value = ''
    if (store.nonJunkFolders.length === 0 && store.nonJunkFiles.length > 0)
      activeTab.value = 'files'
    else
      activeTab.value = 'folders'
    const cids = [
      ...store.nonJunkFolders.map(folder => folder.cid),
      ...store.nonJunkFiles.map(file => file.cid).filter((cid): cid is string => Boolean(cid)),
    ]
    if (cids.length > 0)
      folderPaths.prefetch(cids)
  },
)

function getFolderName(cid: string, fallback: string): string {
  return folderPaths.getInfo(cid)?.name || fallback
}

function getFolderPath(cid: string, fallback: string): string {
  return folderPaths.getInfo(cid)?.fullPath || fallback
}

const filteredFolders = computed(() => {
  const kw = keyword.value.trim().toLowerCase()
  if (!kw)
    return store.nonJunkFolders
  return store.nonJunkFolders.filter((folder) => {
    const name = getFolderName(folder.cid, folder.name).toLowerCase()
    const path = getFolderPath(folder.cid, folder.path).toLowerCase()
    return name.includes(kw) || path.includes(kw)
  })
})

const filteredFiles = computed(() => {
  const kw = keyword.value.trim().toLowerCase()
  if (!kw)
    return store.nonJunkFiles
  return store.nonJunkFiles.filter((file) => {
    const name = file.name.toLowerCase()
    const folder = file.cid ? folderPaths.getLabel(file.cid, '').toLowerCase() : ''
    return name.includes(kw) || folder.includes(kw)
  })
})

function handleOpenChange(open: boolean) {
  if (!open)
    store.closeNonJunkWhitelistDialog()
}

async function handlePickFolders() {
  const updated = await store.pickNonJunkFolders()
  if (updated)
    toast.success(`已更新非垃圾目录白名单（共 ${store.nonJunkFolders.length} 个目录）`)
}

function handleRemoveFolder(cid: string, name: string) {
  store.unmarkFoldersAsNonJunk([cid])
  toast.success(`已将目录「${name}」移出白名单`)
}

function handleClearFolders() {
  store.clearAllNonJunkFolders()
  toast.success('已清空全部白名单目录')
}

function handleRemoveFile(fid: string, name: string) {
  store.unmarkFilesAsNonJunk([fid])
  toast.success(`已将「${name}」移出非垃圾白名单`)
}

function handleClearFiles() {
  store.clearAllNonJunkFiles()
  toast.success('已清空全部白名单视频')
}
</script>
