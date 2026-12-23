<template>
  <Button
    ref="buttonRef"
    variant="ghost"
    shape="circle"
    class="relative"
    :class="styles.btn.root"
    :title="subtitleTip"
    :disabled="subtitles.loading.value || !subtitles.ready.value || (!subtitles.hasSubtitles.value && !rootProps.onSubtitleSearch)"
    @click="toggleMenu"
  >
    <!-- loading -->
    <Icon
      v-if="subtitles.loading.value || !subtitles.ready.value"
      :class="styles.btn.icon"
      :name="I.LOADING"
    />
    <!-- found 字幕 -->
    <Icon
      v-else
      :name="subtitles.current.value ? I.SUBTITLES : I.SUBTITLES_OFF"
      :filled="Boolean(subtitles.current.value)"
      :class="styles.btn.icon"
      :disabled="subtitles.list.value?.length === 0"
    />
    <span
      v-if="subtitles.current.value"
      :class="styles.activeLine"
    />
  </Button>

  <Popup
    v-model:visible="menuVisible"
    :trigger="buttonRef"
    placement="top"
  >
    <div class="flex min-w-72 flex-col gap-1.5">
      <form
        v-if="rootProps.onSubtitleSearch"
        class="flex items-center gap-1.5 px-1.5 pt-1"
        @submit.prevent="handleManualSearch"
        @keydown.stop
        @keyup.stop
        @keypress.stop
      >
        <input
          v-model="searchKeyword"
          type="text"
          placeholder="搜索片名 / 番号 / 关键词..."
          class="input input-xs focus:border-primary h-7 flex-1 border-white/15 bg-white/10 text-xs text-white placeholder:text-white/40 focus:outline-none"
        >
        <Button
          type="submit"
          color="primary"
          variant="solid"
          size="xs"
          class="h-7 shrink-0 px-2.5 text-xs"
          :disabled="Boolean(rootProps.subtitleSearching) || !searchKeyword.trim()"
        >
          {{ rootProps.subtitleSearching ? '搜索中' : '搜索' }}
        </Button>
      </form>

      <ul v-if="subtitles.hasSubtitles.value" :class="styles.menu.root">
        <li
          v-for="item in menuItems"
          :key="item.id"
        >
          <a
            :class="[
              styles.menu.a,
              {
                [styles.menu.active]: item.value?.id === subtitles.current.value?.id,
              },
            ]"
            :title="item.label"
            @click="handleSubtitleSelect(item.value)"
          >
            <Icon v-if="item.icon" :class="styles.menu.icon" :name="item.icon" />
            <template v-if="item.id !== -1">
              <SubtitleDisplay
                :label="item.label"
                :format="item.raw?.format"
                :source="item.value?.source"
                :subtitle-index="item.index"
                :total="subtitles.total.value"
                :show-actions="true"
                :active="item.value?.id === subtitles.current.value?.id"
                @view="viewSubtitle(item.value!)"
                @download="downloadSubtitle(item.value!)"
              />
            </template>
            <template v-else>
              <span :class="styles.menu.label">{{ item.label }}</span>
            </template>
          </a>
        </li>
      </ul>

      <div
        v-else
        class="px-3 py-3 text-center text-xs text-white/55"
      >
        暂无自动匹配字幕，可输入片名或英文名手动搜索
      </div>
    </div>
  </Popup>
</template>

<script setup lang="ts">
import type { Subtitle } from '@/components/XPlayer/types'
import { Button, scrollbar } from '@115master/ui'
import { computed, shallowRef } from 'vue'
import Popup from '@/components/XPlayer/components/Popup/index.vue'
import SubtitleDisplay from '@/components/XPlayer/components/SubtitleDisplay.vue'
import { usePlayerContext } from '@/components/XPlayer/hooks/usePlayerProvide'
import { controlStyles } from '@/components/XPlayer/styles/common'
import { I, Icon } from '@/icons'
import { clsx } from '@/utils/clsx'

const styles = clsx({
  menu: {
    ...controlStyles.menu,
    root: [
      ...scrollbar(),
      controlStyles.menu.root,
      'max-h-80 max-w-xl !flex-nowrap',
      'overflow-x-hidden overflow-y-auto',
    ],
    a: [
      ...controlStyles.menu.a,
      'w-full justify-start gap-2',
    ],
    label: 'line-clamp-1 text-[13px] font-medium text-white/90',
  },
  btn: controlStyles.btn,
  activeLine: 'bg-primary pointer-events-none absolute bottom-1 left-1/2 h-[2.5px] w-4 -translate-x-1/2 rounded-full',
})

const { subtitles, shortcuts, logger, rootProps } = usePlayerContext()
const menuVisible = shallowRef(false)
const buttonRef = shallowRef<HTMLElement>()
const searchKeyword = shallowRef('')

const NAME = '字幕'

const subtitleTip = computed(() => {
  if (!subtitles.list.value?.length) {
    return rootProps.onSubtitleSearch ? '字幕（点击手动搜索）' : '未找到字幕'
  }

  const tip = shortcuts.getShortcutsTip('toggleSubtitle')
  return `${NAME}${tip}`
})

const menuItems = computed(() => {
  return [
    {
      id: -1,
      label: '关闭字幕',
      value: null,
      icon: I.SUBTITLES_OFF,
      raw: undefined,
      index: null,
    },
    ...(subtitles.list.value ?? []).map((item, idx) => ({
      id: item.id || item.url || `sub-${idx}`,
      label: item.label,
      value: item,
      icon: undefined,
      raw: item,
      index: idx + 1,
    })),
  ]
})

/**
 * 创建字幕文件BlobUrl
 */
async function createSubtitleBlobUrl(subtitle: Subtitle): Promise<string> {
  const blob = subtitle.raw
  if (!blob) {
    throw new Error('无法创建字幕文件: 原始字幕数据不存在')
  }
  const blobRe = new Blob([blob], { type: 'text/plain;charset=utf-8' })
  return URL.createObjectURL(blobRe)
}

/**
 * 下载字幕
 */
async function downloadSubtitle(subtitle: Subtitle) {
  const blobUrl = await createSubtitleBlobUrl(subtitle)
  const a = document.createElement('a')
  a.href = blobUrl
  a.download = `${subtitle.label}.${subtitle.format}`
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(blobUrl)
}

/**
 * 查看字幕
 */
async function viewSubtitle(subtitle: Subtitle) {
  const blobUrl = await createSubtitleBlobUrl(subtitle)

  if (!blobUrl) {
    logger.warn('查看字幕失败: 无法创建字幕文件')
    return null
  }

  const newWin = window.open(blobUrl, '_blank')

  if (!newWin) {
    window.location.href = blobUrl
  }
}

function toggleMenu() {
  menuVisible.value = !menuVisible.value
}

function handleSubtitleSelect(subtitle: Subtitle | null) {
  menuVisible.value = false
  subtitles.change(subtitle)
}

function handleManualSearch() {
  const query = searchKeyword.value.trim()
  if (!query || !rootProps.onSubtitleSearch) {
    return
  }
  void rootProps.onSubtitleSearch(query)
}
</script>
