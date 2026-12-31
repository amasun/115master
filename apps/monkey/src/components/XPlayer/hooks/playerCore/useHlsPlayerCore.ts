import type { HlsConfig } from 'hls.js'
import type { PlayerAudioTrack, PlayerCoreMethods, PlayerSubtitleTrack } from './types'
import type { PlayerContext } from '@/components/XPlayer/hooks/usePlayerProvide'
import Hls from 'hls.js'
import { ref, shallowRef } from 'vue'
import { EVENTS } from '@/components/XPlayer/events'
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
  /** 内嵌字幕轨道列表 */
  const subtitleTracks = ref<PlayerSubtitleTrack[]>([])
  /** 当前内嵌字幕轨道 ID */
  const subtitleTrackId = ref<number | null>(null)
  /** 单清晰度 Master 清单 Blob URL */
  let manifestBlobUrl: string | null = null

  const revokeManifestBlobUrl = () => {
    if (manifestBlobUrl) {
      URL.revokeObjectURL(manifestBlobUrl)
      manifestBlobUrl = null
    }
  }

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

    const syncSubtitleTracks = () => {
      const tracks = (hls.subtitleTracks ?? []).map((track, index) => ({
        id: typeof track.id === 'number' ? track.id : index,
        label: track.name || track.lang || `内嵌字幕 ${index + 1}`,
        language: track.lang || undefined,
        supported: true,
      }))
      subtitleTracks.value = tracks
      subtitleTrackId.value = hls.subtitleTrack >= 0 ? hls.subtitleTrack : null
    }

    hls.on(Hls.Events.MANIFEST_PARSED, () => {
      syncAudioTracks()
      syncSubtitleTracks()
    })
    hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, syncAudioTracks)
    hls.on(Hls.Events.AUDIO_TRACK_SWITCHED, (_event, data) => {
      audioTrackId.value = data.id
    })
    hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, syncSubtitleTracks)
    hls.on(Hls.Events.SUBTITLE_TRACK_SWITCH, (_event, data) => {
      subtitleTrackId.value = data.id >= 0 ? data.id : null
    })
    hls.on(Hls.Events.ERROR, (_event, data) => {
      if (data.fatal) {
        const error = data.error instanceof Error
          ? data.error
          : new Error(data.details || `HLS fatal error: ${data.type}`)
        videoNative.loadError.value = error
        ctx.eventMitt.emit(EVENTS.ERROR, [ctx, error])
      }
    })
  }

  /** 切换音轨 */
  function setAudioTrack(id: number) {
    const hls = getHlsRef()
    hls.audioTrack = id
    audioTrackId.value = id
  }

  /** 切换内嵌字幕轨 */
  function setSubtitleTrack(id: number | null) {
    const hls = getHlsRef()
    hls.subtitleTrack = id ?? -1
    hls.subtitleDisplay = id !== null
    subtitleTrackId.value = id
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
      revokeManifestBlobUrl()

      const currentSource = ctx.source?.current?.value
      const masterManifest = currentSource?.url === url ? currentSource.masterManifest : undefined
      if (masterManifest) {
        manifestBlobUrl = URL.createObjectURL(
          new Blob([masterManifest], { type: 'application/vnd.apple.mpegurl' }),
        )
        hls.loadSource(manifestBlobUrl)
      }
      else {
        hls.loadSource(url)
      }

      hls.attachMedia(videoElement)
      videoElement.muted = videoNative.muted.value
      videoElement.volume = videoNative.volume.value / 100
      videoNative.on('loadedmetadata', () => {
        videoNative.setPlaybackRate(videoNative.playbackRate.value)
      }, { once: true })
      return videoNative.loadWithPromise(videoElement, methods.play, lastTime)
    },
    destroy: () => {
      revokeManifestBlobUrl()
      if (hlsRef.value) {
        hlsRef.value.destroy()
        hlsRef.value = null
      }
      stats.value = undefined
      audioTracks.value = []
      audioTrackId.value = null
      subtitleTracks.value = []
      subtitleTrackId.value = null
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
    subtitleTracks,
    subtitleTrackId,
    setSubtitleTrack,
  }
}
