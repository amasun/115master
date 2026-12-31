import { describe, expect, it } from 'vitest'
import { PlayerCoreType } from '../../../hooks/playerCore/types'
import {
  canOpenAudioTrackMenu,
  canSwitchAudioTrack,
  canSwitchCoreForAudioTrack,
  canSwitchRawForAudioTrack,
} from '../audioTrack'

const tracks = [
  { id: 1, label: 'Track 1', supported: true },
  { id: 2, label: 'Track 2', supported: true },
]

describe('canSwitchAudioTrack', () => {
  it('requires a playable core with at least two supported audio tracks', () => {
    expect(canSwitchAudioTrack(undefined)).toBe(false)
    expect(canSwitchAudioTrack({
      canplay: false,
      type: PlayerCoreType.AvPlayer,
      audioTracks: tracks,
    })).toBe(false)
    expect(canSwitchAudioTrack({
      canplay: true,
      type: PlayerCoreType.AvPlayer,
      audioTracks: tracks.slice(0, 1),
    })).toBe(false)
    expect(canSwitchAudioTrack({
      canplay: true,
      type: PlayerCoreType.AvPlayer,
      audioTracks: [tracks[0], { ...tracks[1], supported: false }],
    })).toBe(false)
  })

  it('supports AvPlayer, Hls, and Native when multiple tracks are available', () => {
    expect(canSwitchAudioTrack({
      canplay: true,
      type: PlayerCoreType.AvPlayer,
      audioTracks: tracks,
    })).toBe(true)
    expect(canSwitchAudioTrack({
      canplay: true,
      type: PlayerCoreType.Hls,
      audioTracks: tracks,
    })).toBe(true)
    expect(canSwitchAudioTrack({
      canplay: true,
      type: PlayerCoreType.Native,
      audioTracks: tracks,
      supportsNativeAudioTracks: true,
    })).toBe(true)
  })

  it('allows opening menu on Native core without native audioTracks API to switch to AvPlayer', () => {
    const nativeFallback = {
      canplay: true,
      type: PlayerCoreType.Native,
      audioTracks: [],
      supportsNativeAudioTracks: false,
    }
    expect(canSwitchAudioTrack(nativeFallback)).toBe(false)
    expect(canSwitchCoreForAudioTrack(nativeFallback)).toBe(true)
    expect(canOpenAudioTrackMenu(nativeFallback)).toBe(true)
  })

  it('allows opening menu on Hls core when raw source is available', () => {
    const hlsCore = {
      canplay: true,
      type: PlayerCoreType.Hls,
      audioTracks: [{ id: 0, label: '默认', supported: true }],
    }
    expect(canSwitchRawForAudioTrack(hlsCore, false)).toBe(false)
    expect(canOpenAudioTrackMenu(hlsCore, false)).toBe(false)
    expect(canSwitchRawForAudioTrack(hlsCore, true)).toBe(true)
    expect(canOpenAudioTrackMenu(hlsCore, true)).toBe(true)
  })
})
