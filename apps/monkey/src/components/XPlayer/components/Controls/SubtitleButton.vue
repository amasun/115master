<template>
  <Button
    ref="buttonRef"
    variant="ghost"
    shape="circle"
    class="relative"
    :class="styles.btn.root"
    :title="subtitleTip"
    :disabled="isButtonDisabled"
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
      :name="isSubtitleActive ? I.SUBTITLES : I.SUBTITLES_OFF"
      :filled="isSubtitleActive"
      :class="styles.btn.icon"
      :disabled="!hasAnySubtitle && !canPromptEmbedded"
    />
    <span
      v-if="isSubtitleActive"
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

      <ul v-if="hasAnySubtitle" :class="styles.menu.root">
        <li>
          <a
            :class="[
              styles.menu.a,
              {
                [styles.menu.active]: !isSubtitleActive,
              },
            ]"
            title="关闭字幕"
            @click="handleSubtitleSelect(null)"
          >
            <Icon :class="styles.menu.icon" :name="I.SUBTITLES_OFF" />
            <span :class="styles.menu.label">关闭字幕</span>
          </a>
        </li>

        <template v-if="embeddedTracks.length > 0">
          <li class="px-3 pt-1.5 pb-0.5 text-[11px] font-medium text-white/45 select-none">
            影片内嵌字幕
          </li>
          <li
            v-for="track in embeddedTracks"
            :key="`embedded-${track.id}`"
          >
            <a
              :class="[
                styles.menu.a,
                {
                  [styles.menu.active]: !subtitles.current.value && activeEmbeddedId === track.id,
                },
              ]"
              :title="track.label"
              @click="handleEmbeddedSelect(track.id)"
            >
              <span class="line-clamp-1 flex-1 text-[13px] font-medium text-white/90">{{ track.label }}</span>
              <span v-if="track.language" class="rounded bg-white/10 px-1.5 py-0.5 text-[11px] text-white/65">
                {{ track.language }}
              </span>
              <span class="bg-primary/20 text-primary rounded px-1.5 py-0.5 text-[11px] font-medium">
                内嵌
              </span>
            </a>
          </li>
        </template>

        <template v-if="subtitles.hasSubtitles.value">
          <li v-if="embeddedTracks.length > 0" class="px-3 pt-1.5 pb-0.5 text-[11px] font-medium text-white/45 select-none">
            外挂 / 在线字幕
          </li>
          <li
            v-for="item in externalMenuItems"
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
            </a>
          </li>
        </template>
      </ul>

      <div
        v-else
        class="px-3 py-3 text-center text-xs text-white/55"
      >
        暂无自动匹配字幕，可输入片名或英文名手动搜索
      </div>

      <div
        v-if="canPromptEmbedded"
        class="flex items-center justify-between gap-2 border-t border-white/10 px-2.5 py-2 text-xs text-white/70"
      >
        <span class="leading-snug">
          {{ isHlsCore ? '当前 HLS 流不含内嵌字幕，切原画 + AvPlayer 可读取' : 'Native 内核未检测到内嵌字幕，可切 AvPlayer 读取' }}
        </span>
        <Button
          color="primary"
          variant="soft"
          size="xs"
          class="shrink-0"
          :disabled="source?.isSwitching?.value"
          @click="switchToEmbeddedCapableCore"
        >
          {{ isHlsCore ? '原画 + AvPlayer' : '切 AvPlayer' }}
        </Button>
      </div>
    </div>
  </Popup>
</template>

<script setup lang="ts">
import type { Subtitle } from '@/components/XPlayer/types'
import { Button, scrollbar } from '@115master/ui'
import { subtitle as subtitleUtil } from '@115master/utils'
import { computed, shallowRef } from 'vue'
import Popup from '@/components/XPlayer/components/Popup/index.vue'
import SubtitleDisplay from '@/components/XPlayer/components/SubtitleDisplay.vue'
import { PlayerCoreType } from '@/components/XPlayer/hooks/playerCore/types'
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

const { subtitles, shortcuts, logger, rootProps, playerCore, source } = usePlayerContext()
const menuVisible = shallowRef(false)
const buttonRef = shallowRef<HTMLElement>()
const searchKeyword = shallowRef('')

const NAME = '字幕'

const embeddedTracks = computed(() => playerCore.value?.subtitleTracks ?? [])
const activeEmbeddedId = computed(() => playerCore.value?.subtitleTrackId ?? null)
const hasAnySubtitle = computed(() => subtitles.hasSubtitles.value || embeddedTracks.value.length > 0)
const isSubtitleActive = computed(() => Boolean(subtitles.current.value) || activeEmbeddedId.value !== null)
const isHlsCore = computed(() => playerCore.value?.type === PlayerCoreType.Hls)
const canPromptEmbedded = computed(() => {
  if (!playerCore.value?.canplay || embeddedTracks.value.length > 0) {
    return false
  }
  if (playerCore.value.type === PlayerCoreType.Hls) {
    return Boolean(source?.rawSource?.value)
  }
  return playerCore.value.type === PlayerCoreType.Native
})
const isButtonDisabled = computed(() =>
  subtitles.loading.value
  || !subtitles.ready.value
  || (!hasAnySubtitle.value && !rootProps.onSubtitleSearch && !canPromptEmbedded.value),
)

const subtitleTip = computed(() => {
  if (!hasAnySubtitle.value) {
    if (canPromptEmbedded.value) {
      return '字幕（点击切换原画/AvPlayer读取内嵌字幕）'
    }
    return rootProps.onSubtitleSearch ? '字幕（点击手动搜索）' : '未找到字幕'
  }

  const tip = shortcuts.getShortcutsTip('toggleSubtitle')
  return `${NAME}${tip}`
})

const externalMenuItems = computed(() => {
  return (subtitles.list.value ?? []).map((item, idx) => ({
    id: item.id || item.url || `sub-${idx}`,
    label: item.label,
    value: item,
    raw: item,
    index: idx + 1,
  }))
})

/**
 * 创建字幕文件BlobUrl
 */
async function createSubtitleBlobUrl(subtitle: Subtitle): Promise<string> {
  const blob = subtitle.raw
  if (!blob) {
    throw new Error('无法创建字幕文件: 原始字幕数据不存在')
  }
  const text = await subtitleUtil.decodeSubtitleBlob(blob)
  const blobRe = new Blob(['\uFEFF', text], { type: 'text/plain;charset=utf-8' })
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

  setTimeout(() => {
    URL.revokeObjectURL(blobUrl)
  }, 60_000)
}

function toggleMenu() {
  menuVisible.value = !menuVisible.value
}

function handleSubtitleSelect(subtitle: Subtitle | null) {
  menuVisible.value = false
  subtitles.change(subtitle)
}

function handleEmbeddedSelect(id: number) {
  menuVisible.value = false
  subtitles.change(null, false, true)
  void playerCore.value?.setSubtitleTrack?.(id)
}

function switchToEmbeddedCapableCore() {
  menuVisible.value = false
  if (isHlsCore.value) {
    void source.switchToRawAvPlayer()
    return
  }
  void source.switchPlayerCore(PlayerCoreType.AvPlayer)
}

function handleManualSearch() {
  const query = searchKeyword.value.trim()
  if (!query || !rootProps.onSubtitleSearch) {
    return
  }
  void rootProps.onSubtitleSearch(query)
}
</script>
