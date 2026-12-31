import type { PlayerContext } from '@/components/XPlayer/hooks/usePlayerProvide'
import { syncRef, toReactive } from '@vueuse/core'
import { effectScope } from 'vue'
import { EVENTS } from '@/components/XPlayer/events'
import { PlayerCoreType } from './types'
import { useAvPlayerCore } from './useAvPlayerCore'
import { useHlsPlayerCore } from './useHlsPlayerCore'
import { useNativePlayerCore } from './useNativePlayerCore'

/**
 * 视频核心混合封装
 */
export function usePlayerCoreDecorator(usePlayerCore:
  | typeof useHlsPlayerCore
  | typeof useNativePlayerCore
  | typeof useAvPlayerCore, ctx: PlayerContext) {
  const scope = effectScope(true)
  const { player, syncRefList } = scope.run(() => {
    const core = usePlayerCore(ctx)
    const refs = [
      syncRef(ctx.rootPropsVm.muted, core.muted),
      syncRef(ctx.rootPropsVm.playbackRate, core.playbackRate),
      syncRef(ctx.rootPropsVm.volume, core.volume),
      syncRef(ctx.rootPropsVm.autoPlay, core.autoPlay),
    ]
    return { player: core, syncRefList: refs }
  })!

  const noop = () => {}
  const onCanplay = ctx.rootProps.onCanplay ?? noop
  const onTimeupdate = ctx.rootProps.onTimeupdate ?? noop
  const onSeeking = ctx.rootProps.onSeeking ?? noop
  const onSeeked = ctx.rootProps.onSeeked ?? noop
  const onEnded = ctx.rootProps.onEnded ?? noop
  const onError = ctx.rootProps.onError ?? noop

  ctx.eventMitt.on(EVENTS.CANPLAY, onCanplay)
  ctx.eventMitt.on(EVENTS.TIMEUPDATE, onTimeupdate)
  ctx.eventMitt.on(EVENTS.SEEKING, onSeeking)
  ctx.eventMitt.on(EVENTS.SEEKED, onSeeked)
  ctx.eventMitt.on(EVENTS.ENDED, onEnded)
  ctx.eventMitt.on(EVENTS.ERROR, onError)

  /** 取消同步响应式数据 */
  const unSyncRefList = () => {
    syncRefList.forEach((unSyncRef) => {
      unSyncRef()
    })
  }

  return toReactive({
    ...player,
    /** 调整音量 (相对当前音量) */
    adjustVolume: (delta: number) => {
      const newVolume = Math.min(Math.max(0, player.volume.value + delta), 100)
      player.setVolume(newVolume)
    },
    /** 快进后退 (秒数或百分比浮点数) */
    skip: (value: number, isPercent = false) => {
      const newTime = isPercent
        ? value * player.duration.value
        : player.currentTime.value + value
      const clampedTime = Math.min(Math.max(0, newTime), player.duration.value)
      player.seek(clampedTime)
    },
    /** 销毁 */
    destroy: async () => {
      try {
        unSyncRefList()
        ctx.eventMitt.off(EVENTS.CANPLAY, onCanplay)
        ctx.eventMitt.off(EVENTS.TIMEUPDATE, onTimeupdate)
        ctx.eventMitt.off(EVENTS.SEEKING, onSeeking)
        ctx.eventMitt.off(EVENTS.SEEKED, onSeeked)
        ctx.eventMitt.off(EVENTS.ENDED, onEnded)
        ctx.eventMitt.off(EVENTS.ERROR, onError)
        await player.destroy()
      }
      finally {
        scope.stop()
      }
    },
  })
}

/**
 * 切换播放器核心
 */
export function useSwitchPlayerCore(ctx: PlayerContext) {
  let isSwitching = false
  const logger = ctx.logger.sub('useSwitchPlayerCore')
  const switchDriver = async (videoType: PlayerCoreType) => {
    // 防止重复切换
    if (isSwitching) {
      logger.warn('播放器核心正在切换中，忽略此次请求')
      return
    }

    isSwitching = true

    try {
      // 先销毁现有播放器
      if (ctx.playerCore.value) {
        logger.info('正在销毁现有播放器核心:', ctx.playerCore.value.type)
        await ctx.playerCore.value.destroy()
        ctx.playerCore.value = undefined
      }

      // 等待一个微任务，确保销毁完成
      await new Promise(resolve => setTimeout(resolve, 0))

      logger.log('正在创建新的播放器核心:', videoType)

      // 创建新的驱动实例
      switch (videoType) {
        case PlayerCoreType.Native:
          ctx.playerCore.value = usePlayerCoreDecorator(
            useNativePlayerCore,
            ctx,
          )
          break
        case PlayerCoreType.Hls:
          ctx.playerCore.value = usePlayerCoreDecorator(useHlsPlayerCore, ctx)
          break
        case PlayerCoreType.AvPlayer:
          ctx.playerCore.value = usePlayerCoreDecorator(useAvPlayerCore, ctx)
          break
        default:
          throw new Error(`Unsupported video type: ${videoType}`)
      }
    }
    catch (error) {
      logger.error('切换视频驱动失败:', error)
      throw error
    }
    finally {
      isSwitching = false
    }
  }

  return {
    switchDriver,
  }
}
