<template>
  <Button
    ref="buttonRef"
    variant="ghost"
    shape="circle"
    class="relative"
    :class="[
      styles.btn.root,
      isSegmentOnly ? 'bg-amber-400/15 text-amber-300 ring-1 ring-amber-400/50' : '',
    ]"
    :disabled="!playerCore?.canplay"
    :title="markerTip"
    @click="toggleMenu"
  >
    <Icon :class="styles.btn.icon" :filled="markerList.length > 0" :name="I.MARKER" />
    <span
      v-if="markerList.length > 0"
      :class="styles.activeDot"
    />
  </Button>
  <Popup
    v-model:visible="menuVisible"
    :trigger="buttonRef"
    placement="top"
  >
    <div :class="styles.popup.container">
      <!-- 顶部添加打点按钮与保存方式提示 -->
      <div :class="styles.popup.header">
        <div :class="styles.popup.storageRow">
          <span class="text-white/55">保存方式</span>
          <span
            class="badge badge-xs rounded-full font-normal"
            :class="storageBadge.badgeClass"
            :title="storageBadge.title"
          >
            {{ storageBadge.label }}
          </span>
        </div>
        <!-- 打点（入点）/ 标记出点 -->
        <div class="grid grid-cols-2 gap-1.5">
          <Button
            variant="solid"
            color="primary"
            size="sm"
            data-marker-mark-in
            class="flex items-center justify-center gap-1"
            title="在当前位置打点并作为入点（不设出点即作为普通单打点使用）"
            @click="handleAddMarker"
          >
            <Icon :name="I.PLUS" class="size-3.5" />
            <span>打点（入点）</span>
            <kbd
              v-if="addMarkerKey"
              class="rounded bg-white/20 px-1 py-0.5 font-mono text-[10px] leading-none"
            >
              {{ addMarkerKey }}
            </kbd>
          </Button>
          <button
            type="button"
            data-marker-mark-out
            class="flex cursor-pointer items-center justify-center gap-1 rounded-lg border border-white/12 bg-white/[0.06] px-2 py-1.5 text-xs text-white/90 transition-colors hover:bg-white/12"
            title="将当前时间标记为出点，闭合最近入点形成区间"
            @click="handleMarkOut"
          >
            <span>标记出点</span>
            <kbd
              v-if="markOutKey"
              class="rounded bg-white/12 px-1 py-0.5 font-mono text-[10px] leading-none text-white/80"
            >
              {{ markOutKey }}
            </kbd>
          </button>
        </div>
        <p class="px-0.5 text-[10px] leading-snug text-white/50">
          可只打入点作为普通打点，出点非必填（设出点后形成片段区间）
        </p>
        <!-- 只播放打点片段开关 -->
        <label
          data-marker-segment-toggle
          class="flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left text-xs transition-colors"
          :class="[
            markerList.length === 0 ? 'cursor-not-allowed opacity-45' : 'cursor-pointer',
            isSegmentOnly
              ? 'border-amber-400/50 bg-amber-400/15 text-amber-200'
              : 'border-white/10 bg-white/[0.04] text-white/80 hover:bg-white/[0.08]',
          ]"
        >
          <span class="flex min-w-0 flex-col">
            <span class="font-medium">{{ isSegmentOnly ? '只播打点片段（已开启）' : '只播放打点片段' }}</span>
            <span class="text-[10px] opacity-65">单点播 5 分钟 · 出入点完整播</span>
          </span>
          <input
            type="checkbox"
            role="switch"
            class="toggle toggle-xs toggle-warning shrink-0"
            :checked="isSegmentOnly"
            :disabled="markerList.length === 0"
            aria-label="只播放打点片段"
            @change="handleToggleSegmentMode"
          >
        </label>
      </div>

      <!-- 打点列表 -->
      <div v-if="markerList.length === 0" :class="styles.popup.empty">
        暂无打点
      </div>
      <ul v-else :class="styles.popup.list">
        <li
          v-for="item in markerList"
          :key="item.id"
          :class="styles.popup.row"
          data-marker-item
          @click="handleSeek(item)"
        >
          <!-- 时间 / 出入点范围 -->
          <span
            :class="[
              styles.popup.time,
              hasMarkerRange(item) ? 'border border-amber-400/35 bg-amber-400/15 text-amber-200' : '',
            ]"
          >
            {{ formatMarkerRange(item.time, item.endTime) }}
            <span
              v-if="isSegmentOnly && !hasMarkerRange(item)"
              class="ml-0.5 text-[10px] text-white/55"
            >+5m</span>
          </span>

          <!-- 行内编辑状态 -->
          <div v-if="editingId === item.id" :class="styles.popup.editBox" @click.stop>
            <input
              :ref="(el) => { if (el) editInputRef = el as HTMLInputElement }"
              v-model="editingLabel"
              type="text"
              :class="styles.popup.input"
              placeholder="输入备注..."
              @keydown.stop
              @keydown.enter.stop="saveEdit(item.id)"
              @keydown.esc.stop="saveEdit(item.id)"
              @blur="saveEdit(item.id)"
            >
            <Button
              variant="ghost"
              size="xs"
              shape="circle"
              title="保存"
              @mousedown.prevent
              @click.stop="saveEdit(item.id)"
            >
              <Icon :name="I.TOAST_SUCCESS" class="text-success size-3.5" />
            </Button>
            <Button
              variant="ghost"
              size="xs"
              shape="circle"
              title="取消"
              @mousedown.prevent
              @click.stop="cancelEdit"
            >
              <Icon :name="I.CLOSE" class="size-3.5" />
            </Button>
          </div>

          <!-- 正常展示状态 -->
          <template v-else>
            <span :class="styles.popup.label" :title="item.label || '未命名打点'">
              {{ item.label || '未命名打点' }}
            </span>
            <div :class="styles.popup.actions" @click.stop>
              <button
                type="button"
                class="cursor-pointer rounded px-1 py-0.5 text-[10px] text-white/70 transition-colors hover:bg-white/15 hover:text-white"
                title="将当前播放位置设为起点"
                data-marker-set-in
                @click.stop="handleSetStart(item.id)"
              >
                入
              </button>
              <button
                type="button"
                class="cursor-pointer rounded px-1 py-0.5 text-[10px] text-white/70 transition-colors hover:bg-white/15 hover:text-white"
                title="将当前播放位置设为出点"
                data-marker-set-out
                @click.stop="handleSetEnd(item.id)"
              >
                出
              </button>
              <Button
                v-if="hasMarkerRange(item)"
                variant="ghost"
                size="xs"
                shape="circle"
                title="清除出点（恢复为单点）"
                data-marker-clear-out
                @click.stop="handleClearEnd(item.id)"
              >
                <Icon :name="I.RESET_ALL" class="size-3" />
              </Button>
              <Button
                variant="ghost"
                size="xs"
                shape="circle"
                title="修改备注"
                data-marker-edit
                @click.stop="startEdit(item)"
              >
                <Icon :name="I.RENAME" class="size-3.5" />
              </Button>
              <Button
                variant="ghost"
                size="xs"
                shape="circle"
                title="删除"
                data-marker-delete
                @click.stop="handleDelete(item.id)"
              >
                <Icon :name="I.DELETE" class="text-error size-3.5" />
              </Button>
            </div>
          </template>
        </li>
      </ul>

      <!-- 快捷键提示 -->
      <div class="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-2 text-[11px] text-white/55">
        <span
          v-for="hint in markerShortcutHints"
          :key="hint.label"
          class="inline-flex items-center gap-1"
        >
          <kbd class="rounded border border-white/15 bg-white/10 px-1.5 py-0.5 font-mono text-[10px] leading-none text-white/85">
            {{ hint.key }}
          </kbd>
          <span>{{ hint.label }}</span>
        </span>
      </div>
    </div>
  </Popup>
</template>

<script setup lang="ts">
import type { MarkerItem } from '@/components/XPlayer/types'
import { Button, scrollbar } from '@115master/ui'
import { computed, nextTick, ref, shallowRef } from 'vue'
import Popup from '@/components/XPlayer/components/Popup/index.vue'
import { usePlayerContext } from '@/components/XPlayer/hooks/usePlayerProvide'
import { controlStyles } from '@/components/XPlayer/styles/common'
import { I, Icon } from '@/icons'
import { clsx } from '@/utils/clsx'
import { formatMarkerRange } from '@/utils/markers'

const styles = clsx({
  btn: controlStyles.btn,
  btnText: controlStyles.btnText,
  activeDot: 'pointer-events-none absolute top-1.5 right-1.5 size-1.5 rounded-full bg-amber-400 shadow-[0_0_4px_rgba(251,191,36,0.9)]',
  popup: {
    container: 'flex max-h-96 w-80 flex-col gap-2 p-2.5 text-white/90',
    header: 'flex shrink-0 flex-col gap-1.5',
    storageRow: 'flex items-center justify-between px-0.5 text-[11px] text-white/60',
    empty: 'py-6 text-center text-xs text-white/45',
    list: [
      'flex max-h-60 flex-col gap-1 overflow-y-auto',
      ...scrollbar(),
    ],
    row: [
      'flex items-center gap-2 rounded-lg px-2 py-1.5',
      'group cursor-pointer transition-colors hover:bg-white/10',
    ],
    time: 'app-font-time shrink-0 rounded bg-white/12 px-1.5 py-0.5 font-mono text-[11px] font-medium text-white/90',
    label: 'flex-1 truncate text-xs text-white/85',
    actions: 'flex shrink-0 items-center gap-0.5 opacity-80 group-hover:opacity-100',
    editBox: 'flex min-w-0 flex-1 items-center gap-1',
    input: 'input input-xs focus:border-primary h-6 min-w-0 flex-1 border-white/20 bg-white/10 text-xs text-white placeholder:text-white/40',
  },
})

const NAME = '打点'

const { markers, playerCore, shortcuts } = usePlayerContext()
const menuVisible = shallowRef(false)
const buttonRef = ref<HTMLElement>()
const editInputRef = ref<HTMLInputElement>()

const editingId = shallowRef<string | null>(null)
const editingLabel = ref('')

const markerList = computed(() => markers.list.value)
const isSegmentOnly = computed(() => Boolean(markers.segmentOnlyMode?.value))

const storageBadge = computed(() => {
  const mode = markers.storageMode?.value ?? 'local'
  if (mode === 'file_desc') {
    return {
      label: '115 备注保存',
      badgeClass: 'badge-success badge-soft',
      title: '打点会自动同步保存到 115 文件备注，同时保留本地缓存',
    }
  }
  if (mode === 'local_truncated') {
    return {
      label: '本地保存（备注已满）',
      badgeClass: 'badge-warning badge-soft',
      title: '115 文件备注长度已达上限，超出的打点仅保存在本地',
    }
  }
  return {
    label: '本地保存',
    badgeClass: 'badge-ghost',
    title: '当前仅保存在本地浏览器，可在偏好设置中开启「同步打点到 115 文件备注」',
  }
})

const markerTip = computed(() => {
  const tip = shortcuts.getShortcutsTip('addMarker')
  return `${NAME}${tip}`
})

function formatShortcutKey(keys: string[] | undefined, fallback: string): string {
  const first = keys?.[0]?.trim() || fallback
  return first.length === 1 && /^[a-z]$/i.test(first) ? first.toUpperCase() : first
}

const addMarkerKey = computed(() =>
  formatShortcutKey(shortcuts.mergedActionKeyBindings?.value?.addMarker, 'b'),
)
const markOutKey = computed(() =>
  formatShortcutKey(shortcuts.mergedActionKeyBindings?.value?.setMarkerOut, 'n'),
)

const markerShortcutHints = computed(() => [
  { key: addMarkerKey.value, label: '打点/入点' },
  { key: markOutKey.value, label: '出点' },
  { key: formatShortcutKey(shortcuts.mergedActionKeyBindings?.value?.prevMarker, ','), label: '上一个' },
  { key: formatShortcutKey(shortcuts.mergedActionKeyBindings?.value?.nextMarker, '.'), label: '下一个' },
])

function hasMarkerRange(item: MarkerItem): boolean {
  return typeof item.endTime === 'number' && Number.isFinite(item.endTime) && item.endTime > item.time
}

/** 切换菜单 */
function toggleMenu() {
  menuVisible.value = !menuVisible.value
}

/** 当前位置打点（同时作为入点） */
function handleAddMarker() {
  if (markers.markInAtCurrentTime) {
    markers.markInAtCurrentTime()
    return
  }
  markers.addAtCurrentTime()
}

/** 标记出点 */
function handleMarkOut() {
  markers.markOutAtCurrentTime?.()
}

/** 切换只播打点片段 */
function handleToggleSegmentMode() {
  markers.toggleSegmentOnlyMode?.()
}

/** 将指定打点起点设为当前播放位置 */
function handleSetStart(id: string) {
  markers.setMarkerStartAtCurrentTime?.(id)
}

/** 将指定打点出点设为当前播放位置 */
function handleSetEnd(id: string) {
  markers.setMarkerEndAtCurrentTime?.(id)
}

/** 清除指定打点出点 */
function handleClearEnd(id: string) {
  markers.clearMarkerEnd?.(id)
}

/** 跳转到打点 */
function handleSeek(item: MarkerItem) {
  if (editingId.value === item.id) {
    return
  }
  markers.seekTo(item)
}

/** 开始编辑备注 */
function startEdit(item: MarkerItem) {
  editingId.value = item.id
  editingLabel.value = item.label
  void nextTick(() => {
    editInputRef.value?.focus()
  })
}

/** 保存备注编辑 */
function saveEdit(id: string) {
  if (editingId.value !== id)
    return
  markers.update(id, { label: editingLabel.value.trim() })
  editingId.value = null
  editingLabel.value = ''
}

/** 取消编辑 */
function cancelEdit() {
  editingId.value = null
  editingLabel.value = ''
}

/** 删除打点 */
function handleDelete(id: string) {
  if (editingId.value === id) {
    cancelEdit()
  }
  markers.remove(id)
}
</script>
