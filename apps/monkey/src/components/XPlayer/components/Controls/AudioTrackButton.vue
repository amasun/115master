<template>
  <Button
    ref="buttonRef"
    variant="ghost"
    shape="circle"
    :class="styles.btn.root"
    :disabled="!canOpenMenu"
    aria-label="音频轨道"
    :title="buttonTitle"
    @click="toggleVisible"
  >
    <Icon :class="styles.btn.icon" :name="I.AUDIO_TRACK" />
  </Button>

  <Popup
    v-if="playerCore"
    v-model:visible="menuVisible"
    :trigger="buttonRef"
    placement="top"
  >
    <ul v-if="showTrackList" :class="styles.menu.root">
      <li
        v-for="track in playerCore.audioTracks"
        :key="track.id"
      >
        <Button
          variant="ghost"
          size="sm"
          block
          class="h-auto min-h-8 justify-between border-0 bg-transparent shadow-none"
          :class="[styles.menu.a, {
            [styles.menu.active]: playerCore.audioTrackId === track.id,
          }]"
          :disabled="!track.supported"
          @click="selectTrack(track.id)"
        >
          <span :class="styles.menu.label">
            {{ track.id }}. {{ track.label }}
          </span>
          <span v-if="!track.supported" :class="styles.menu.desc">
            不支持
          </span>
          <span v-else-if="track.language" :class="styles.menu.desc">
            {{ track.language }}
          </span>
        </Button>
      </li>
    </ul>

    <div
      v-else-if="canSwitchRaw"
      class="flex max-w-64 flex-col gap-2 p-2 text-xs text-white/80"
    >
      <p class="leading-relaxed">
        当前为 115 转码 HLS 流，仅保留单音轨；切换为「原画 + AvPlayer」可读取影片自带多音轨与声道。
      </p>
      <Button
        color="primary"
        variant="solid"
        size="xs"
        block
        :disabled="source?.isSwitching?.value"
        @click="switchToRawAvPlayer"
      >
        切换原画 + AvPlayer
      </Button>
    </div>

    <div
      v-else-if="canSwitchCore"
      class="flex max-w-60 flex-col gap-2 p-2 text-xs text-white/80"
    >
      <p class="leading-relaxed">
        当前浏览器原生内核不支持读取多音轨，可切换至 AvPlayer 内核以切换音轨。
      </p>
      <Button
        color="primary"
        variant="solid"
        size="xs"
        block
        :disabled="source?.isSwitching?.value || source?.current?.value?.type === 'hls'"
        @click="switchToAvPlayer"
      >
        切换至 AvPlayer 内核
      </Button>
    </div>
  </Popup>
</template>

<script setup lang="ts">
import { Button } from '@115master/ui'
import { computed, shallowRef } from 'vue'
import Popup from '@/components/XPlayer/components/Popup/index.vue'
import { PlayerCoreType } from '@/components/XPlayer/hooks/playerCore/types'
import { usePlayerContext } from '@/components/XPlayer/hooks/usePlayerProvide'
import { controlStyles } from '@/components/XPlayer/styles/common'
import { I, Icon } from '@/icons'
import {
  canOpenAudioTrackMenu,
  canSwitchAudioTrack,
  canSwitchCoreForAudioTrack,
  canSwitchRawForAudioTrack,
} from './audioTrack'

const styles = controlStyles

const { playerCore, source } = usePlayerContext()
const menuVisible = shallowRef(false)
const buttonRef = shallowRef<HTMLElement>()
const hasRawSource = computed(() => Boolean(source?.rawSource?.value))
const canSwitch = computed(() => canSwitchAudioTrack(playerCore.value))
const showTrackList = computed(() =>
  canSwitch.value
  || Boolean(
    playerCore.value?.canplay
    && playerCore.value.type === PlayerCoreType.AvPlayer
    && (playerCore.value.audioTracks?.length ?? 0) > 0,
  ),
)
const canSwitchCore = computed(() => canSwitchCoreForAudioTrack(playerCore.value))
const canSwitchRaw = computed(() => canSwitchRawForAudioTrack(playerCore.value, hasRawSource.value))
const canOpenMenu = computed(() => canOpenAudioTrackMenu(playerCore.value, hasRawSource.value))
const buttonTitle = computed(() => {
  if (canSwitchRaw.value) {
    return '音频轨道（切换原画 + AvPlayer 解锁多音轨）'
  }
  if (canSwitchCore.value && !canSwitch.value) {
    return '音频轨道（可切换 AvPlayer 解锁多音轨）'
  }
  return '音频轨道'
})

function toggleVisible() {
  if (!canOpenMenu.value) {
    return
  }
  menuVisible.value = !menuVisible.value
}

function selectTrack(id: number) {
  const core = playerCore.value
  if (!core) {
    return
  }

  const track = core.audioTracks.find(item => item.id === id)
  if (!track || !track.supported) {
    return
  }

  void core.setAudioTrack(id)
  menuVisible.value = false
}

function switchToAvPlayer() {
  menuVisible.value = false
  void source.switchPlayerCore(PlayerCoreType.AvPlayer)
}

function switchToRawAvPlayer() {
  menuVisible.value = false
  void source.switchToRawAvPlayer()
}
</script>
