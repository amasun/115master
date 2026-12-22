import type { PlayerAudioTrack } from '../../hooks/playerCore/types'
import { PlayerCoreType } from '../../hooks/playerCore/types'

interface AudioTrackCore {
  canplay: boolean
  type: PlayerCoreType
  audioTracks?: PlayerAudioTrack[]
  supportsNativeAudioTracks?: boolean
}

/**
 * 音轨入口只有在存在至少两个可用音轨时才提供切换操作。
 */
export function canSwitchAudioTrack(core: AudioTrackCore | undefined) {
  if (!core?.canplay || !core.audioTracks) {
    return false
  }

  return core.audioTracks.filter(track => track.supported).length > 1
}

/**
 * Native 内核且浏览器不支持原生 audioTracks API 时，允许打开弹窗引导切换至 AvPlayer 内核。
 */
export function canSwitchCoreForAudioTrack(core: AudioTrackCore | undefined) {
  return Boolean(
    core?.canplay
    && core.type === PlayerCoreType.Native
    && core.supportsNativeAudioTracks === false,
  )
}

/**
 * 是否允许打开音轨菜单（已有多个可切换音轨，或处于可引导切换 AvPlayer 的 Native 模式）。
 */
export function canOpenAudioTrackMenu(core: AudioTrackCore | undefined) {
  return canSwitchAudioTrack(core) || canSwitchCoreForAudioTrack(core)
}
