<template>
  <section
    data-playlist-marker-section
    class="border-base-content/10 bg-base-content/[0.04] flex shrink-0 flex-col gap-2 rounded-xl border p-2.5"
  >
    <!-- 折叠标题栏与只播打点开关 -->
    <div class="flex items-center justify-between gap-2">
      <button
        type="button"
        data-playlist-marker-toggle
        class="text-base-content/90 hover:text-base-content flex min-w-0 cursor-pointer items-center gap-1.5 text-left text-xs font-semibold"
        :aria-expanded="expanded"
        @click="expanded = !expanded"
      >
        <Icon :name="I.MARKER" :filled="markers.length > 0" class="text-warning size-3.5 shrink-0" />
        <span class="truncate">当前影片打点</span>
        <span class="text-base-content/55 font-normal tabular-nums">({{ markers.length }})</span>
        <Icon
          :name="I.RIGHT"
          class="text-base-content/55 size-3 shrink-0 transition-transform duration-150"
          :class="expanded ? 'rotate-90' : ''"
        />
      </button>

      <label
        data-playlist-marker-segment-toggle
        class="flex shrink-0 items-center gap-1.5 text-[11px]"
        :class="markers.length === 0 ? 'cursor-not-allowed opacity-45' : 'cursor-pointer'"
        title="单点播 5 分钟 · 出入点完整播"
      >
        <span :class="segmentOnlyMode ? 'text-warning font-medium' : 'text-base-content/65'">只播打点</span>
        <input
          type="checkbox"
          role="switch"
          class="toggle toggle-xs toggle-warning"
          :checked="Boolean(segmentOnlyMode)"
          :disabled="markers.length === 0"
          aria-label="只播放打点片段"
          @change="emit('toggleSegmentOnly')"
        >
      </label>
    </div>

    <template v-if="expanded">
      <!-- 快捷打入/出点操作 -->
      <div class="flex flex-col gap-1">
        <div class="grid grid-cols-2 gap-1.5">
          <Button
            variant="solid"
            color="primary"
            size="xs"
            data-playlist-marker-in
            class="flex items-center justify-center gap-1"
            title="在当前位置打点并作为入点（不设出点即作为普通单打点使用）"
            @click="emit('markIn')"
          >
            <Icon :name="I.PLUS" class="size-3" />
            <span>打点（入点）</span>
          </Button>
          <button
            type="button"
            data-playlist-marker-out
            class="border-base-content/12 bg-base-content/[0.06] text-base-content/90 hover:bg-base-content/12 flex cursor-pointer items-center justify-center gap-1 rounded-lg border px-2 py-1 text-xs transition-colors"
            title="将当前时间标记为出点，闭合最近入点形成区间"
            @click="emit('markOut')"
          >
            <span>标记出点</span>
          </button>
        </div>
        <p class="text-base-content/45 px-0.5 text-[10px] leading-snug">
          可只打入点作为普通打点，出点非必填
        </p>
      </div>

      <!-- 打点列表 -->
      <div v-if="markers.length === 0" class="text-base-content/45 py-3 text-center text-xs">
        暂无打点，按 B 或点击上方按钮打点
      </div>
      <ul
        v-else
        class="flex max-h-72 flex-col gap-1.5 overflow-y-auto pr-0.5"
        :class="scrollbar()"
      >
        <li
          v-for="item in markers"
          :key="item.id"
          data-playlist-marker-item
          class="group bg-base-content/[0.04] hover:bg-base-content/10 flex cursor-pointer items-center gap-2 rounded-lg p-1.5 transition-colors"
          @click="handleSeek(item)"
        >
          <!-- 左侧缩略图 + 时间角标 -->
          <MarkerThumb
            :marker-id="item.id"
            :time="item.time"
            :thumbnails-ready="thumbnailsReady"
            :on-thumbnail-request="onThumbnailRequest"
          >
            <span
              class="app-font-time pointer-events-none absolute right-1 bottom-1 rounded px-1 py-0.5 font-mono text-[10px] leading-none font-medium tabular-nums"
              :class="hasMarkerRange(item)
                ? 'border border-amber-400/45 bg-black/80 text-amber-300'
                : 'bg-black/75 text-white/95'"
            >
              {{ formatMarkerRange(item.time, item.endTime) }}<span v-if="segmentOnlyMode && !hasMarkerRange(item)" class="ml-0.5 opacity-75">+5m</span>
            </span>
          </MarkerThumb>

          <!-- 右侧信息与操作 -->
          <div class="flex min-w-0 flex-1 flex-col gap-1">
            <!-- 行内编辑 -->
            <div v-if="editingId === item.id" class="flex min-w-0 items-center gap-1" @click.stop>
              <input
                :ref="(el) => { if (el) editInputRef = el as HTMLInputElement }"
                v-model="editingLabel"
                type="text"
                class="input input-xs focus:border-primary h-6 min-w-0 flex-1 text-xs"
                placeholder="输入备注..."
                @keydown.stop
                @keydown.enter.stop="saveEdit(item.id)"
                @keydown.esc.stop="cancelEdit"
              >
              <Button
                variant="ghost"
                size="xs"
                shape="circle"
                title="保存"
                @click.stop="saveEdit(item.id)"
              >
                <Icon :name="I.TOAST_SUCCESS" class="text-success size-3.5" />
              </Button>
              <Button
                variant="ghost"
                size="xs"
                shape="circle"
                title="取消"
                @click.stop="cancelEdit"
              >
                <Icon :name="I.CLOSE" class="size-3.5" />
              </Button>
            </div>

            <!-- 正常展示 -->
            <template v-else>
              <div class="truncate text-xs font-medium" :title="item.label || '未命名打点'">
                {{ item.label || '未命名打点' }}
              </div>
              <div class="flex items-center gap-0.5" @click.stop>
                <button
                  type="button"
                  data-playlist-marker-set-in
                  class="text-base-content/65 hover:bg-base-content/15 hover:text-base-content cursor-pointer rounded px-1 py-0.5 text-[10px] transition-colors"
                  title="将当前播放位置设为起点"
                  @click.stop="emit('setStart', item.id)"
                >
                  入
                </button>
                <button
                  type="button"
                  data-playlist-marker-set-out
                  class="text-base-content/65 hover:bg-base-content/15 hover:text-base-content cursor-pointer rounded px-1 py-0.5 text-[10px] transition-colors"
                  title="将当前播放位置设为出点"
                  @click.stop="emit('setEnd', item.id)"
                >
                  出
                </button>
                <Button
                  v-if="hasMarkerRange(item)"
                  variant="ghost"
                  size="xs"
                  shape="circle"
                  title="清除出点（恢复为单点）"
                  data-playlist-marker-clear-out
                  @click.stop="emit('clearEnd', item.id)"
                >
                  <Icon :name="I.RESET_ALL" class="size-3" />
                </Button>
                <Button
                  variant="ghost"
                  size="xs"
                  shape="circle"
                  title="修改备注"
                  data-playlist-marker-edit
                  @click.stop="startEdit(item)"
                >
                  <Icon :name="I.RENAME" class="size-3" />
                </Button>
                <Button
                  variant="ghost"
                  size="xs"
                  shape="circle"
                  title="删除"
                  data-playlist-marker-delete
                  @click.stop="handleDelete(item.id)"
                >
                  <Icon :name="I.DELETE" class="text-error size-3" />
                </Button>
              </div>
            </template>
          </div>
        </li>
      </ul>
    </template>
  </section>
</template>

<script setup lang="ts">
import type { MarkerItem, ThumbnailRequest } from '@/components/XPlayer/types'
import { Button, scrollbar } from '@115master/ui'
import { nextTick, ref, shallowRef } from 'vue'
import { I, Icon } from '@/icons'
import { formatMarkerRange } from '@/utils/markers'
import MarkerThumb from './MarkerThumb.vue'

defineProps<{
  markers: MarkerItem[]
  segmentOnlyMode?: boolean
  thumbnailsReady?: boolean
  onThumbnailRequest?: ThumbnailRequest
}>()

const emit = defineEmits<{
  seek: [marker: MarkerItem]
  markIn: []
  markOut: []
  setStart: [id: string]
  setEnd: [id: string]
  clearEnd: [id: string]
  update: [id: string, patch: { label?: string }]
  remove: [id: string]
  toggleSegmentOnly: []
}>()

const expanded = shallowRef(true)
const editingId = shallowRef<string | null>(null)
const editingLabel = ref('')
const editInputRef = ref<HTMLInputElement>()

function hasMarkerRange(item: MarkerItem): boolean {
  return typeof item.endTime === 'number' && Number.isFinite(item.endTime) && item.endTime > item.time
}

function handleSeek(item: MarkerItem) {
  if (editingId.value === item.id)
    return
  emit('seek', item)
}

function startEdit(item: MarkerItem) {
  editingId.value = item.id
  editingLabel.value = item.label
  void nextTick(() => {
    editInputRef.value?.focus()
  })
}

function saveEdit(id: string) {
  emit('update', id, { label: editingLabel.value.trim() })
  editingId.value = null
  editingLabel.value = ''
}

function cancelEdit() {
  editingId.value = null
  editingLabel.value = ''
}

function handleDelete(id: string) {
  if (editingId.value === id)
    cancelEdit()
  emit('remove', id)
}
</script>
