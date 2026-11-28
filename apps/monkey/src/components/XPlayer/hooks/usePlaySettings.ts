import type { PlayerContext } from './usePlayerProvide'

/**
 * 预览图设置
 */
export function usePlaySettings(ctx: PlayerContext) {
  /** 切换自动播放 */
  const toggleAutoPlay = () => {
    ctx.rootPropsVm.autoPlay.value = !ctx.rootPropsVm.autoPlay.value
  }

  /** 切换默认开启字幕 */
  const toggleAutoLoadSubtitle = () => {
    if (!ctx.rootPropsVm.autoLoadSubtitle)
      return
    ctx.rootPropsVm.autoLoadSubtitle.value = !(ctx.rootPropsVm.autoLoadSubtitle.value ?? true)
  }

  return {
    // 状态
    autoPlay: ctx.rootPropsVm.autoPlay,
    autoLoadSubtitle: ctx.rootPropsVm.autoLoadSubtitle,
    // 方法
    toggleAutoPlay,
    toggleAutoLoadSubtitle,
  }
}
