import type { HlsConfig } from 'hls.js'
import type { PlayerAudioTrack, PlayerCoreMethods } from './types'
import type { PlayerContext } from '@/components/XPlayer/hooks/usePlayerProvide'
import Hls from 'hls.js'
import { ref, shallowRef } from 'vue'
import { PlayerCoreType } from './types'
import { useNativePlayerCore } from './useNativePlayerCore'

/**
 * 默认配置
 */
const DEFAULT_CONFIG: Partial<HlsConfig> = {
  // 自动开始加载
  autoStartLoad: true,
  // 最大缓冲区长度
  maxBufferLength: 1200,
  // 低延迟模式
  lowLatencyMode: true,
  // 开始位置
  startPosition: -1,
  // 调试
  debug: false,
}

/**
 * HLS 播放器核心
 */
export function useHlsPlayerCore(ctx: PlayerContext) {
  const hlsRef = shallowRef<Hls | null>(null)

  /**
   * 加载统计（与 AvPlayer 的 stats.bandwidth 对齐）
   * hls.js 的 bandwidthEstimate 单位为 bits/s，换算为 bytes/s
   */
  const stats = shallowRef<{ bandwidth: number } | undefined>(undefined)

  /** 音频轨道列表 */
  const audioTracks = ref<PlayerAudioTrack[]>([])
  /** 当前音频轨道 ID */
  const audioTrackId = ref<number | null>(null)

  /** 继承原生驱动 */
  const videoNative = useNativePlayerCore(ctx)

  /** 获取 hls */
  const getHlsRef = () => {
    if (!hlsRef.value) {
      throw new Error('Hls is not initialized')
    }
    return hlsRef.value
  }

  /** 绑定带宽与音轨统计事件 */
  function bindHlsEvents(hls: Hls) {
    hls.on(Hls.Events.FRAG_LOADED, () => {
      const bitsPerSecond = hls.bandwidthEstimate || 0
      if (bitsPerSecond > 0) {
        stats.value = { bandwidth: bitsPerSecond / 8 }
      }
    })

    const syncAudioTracks = () => {
      const tracks = (hls.audioTracks ?? []).map((track, index) => ({
        id: typeof track.id === 'number' ? track.id : index,
        label: track.name || track.lang || `音轨 ${index + 1}`,
        language: track.lang || undefined,
        supported: true,
      }))
      audioTracks.value = tracks
      audioTrackId.value = hls.audioTrack >= 0 ? hls.audioTrack : (tracks[0]?.id ?? null)
    }

    hls.on(Hls.Events.MANIFEST_PARSED, syncAudioTracks)
    hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, syncAudioTracks)
    hls.on(Hls.Events.AUDIO_TRACK_SWITCHED, (_event, data) => {
      audioTrackId.value = data.id
    })
  }

  /** 切换音轨 */
  function setAudioTrack(id: number) {
    const hls = getHlsRef()
    hls.audioTrack = id
    audioTrackId.value = id
  }

  /** 方法 */
  const methods: PlayerCoreMethods = {
    ...videoNative,
    init: async (
      container: HTMLDivElement,
      config: Partial<HlsConfig> = {},
    ) => {
      await videoNative.init(container)
      hlsRef.value = new Hls({
        ...DEFAULT_CONFIG,
        ...ctx.rootProps.hlsConfig,
        ...config,
      })
      bindHlsEvents(getHlsRef())
    },
    load: (url: string, lastTime?: number) => {
      const videoElement = videoNative.getRenderElement() as HTMLVideoElement
      const hls = getHlsRef()
      stats.value = undefined
      hls.loadSource(url)
      hls.attachMedia(videoElement)
      videoElement.muted = videoNative.muted.value
      videoElement.playbackRate = videoNative.playbackRate.value
      videoElement.volume = videoNative.volume.value / 100
      return videoNative.loadWithPromise(videoElement, methods.play, lastTime)
    },
    destroy: () => {
      if (hlsRef.value) {
        hlsRef.value.destroy()
        hlsRef.value = null
      }
      stats.value = undefined
      audioTracks.value = []
      audioTrackId.value = null
      return videoNative.destroy()
    },
  }

  return {
    ...videoNative,
    ...methods,
    type: PlayerCoreType.Hls as const,
    stats,
    audioTracks,
    audioTrackId,
    setAudioTrack,
  }
}
