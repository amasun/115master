import type { HlsConfig } from 'hls.js'
import type { PlayerCoreMethods } from './types'
import type { PlayerContext } from '@/components/XPlayer/hooks/usePlayerProvide'
import Hls from 'hls.js'
import { shallowRef } from 'vue'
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

  /** 继承原生驱动 */
  const videoNative = useNativePlayerCore(ctx)

  /** 获取 hls */
  const getHlsRef = () => {
    if (!hlsRef.value) {
      throw new Error('Hls is not initialized')
    }
    return hlsRef.value
  }

  /** 绑定带宽统计事件 */
  function bindBandwidthStats(hls: Hls) {
    hls.on(Hls.Events.FRAG_LOADED, () => {
      const bitsPerSecond = hls.bandwidthEstimate || 0
      if (bitsPerSecond > 0) {
        stats.value = { bandwidth: bitsPerSecond / 8 }
      }
    })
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
      bindBandwidthStats(getHlsRef())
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
      return videoNative.destroy()
    },
  }

  return {
    ...videoNative,
    ...methods,
    type: PlayerCoreType.Hls as const,
    stats,
  }
}
