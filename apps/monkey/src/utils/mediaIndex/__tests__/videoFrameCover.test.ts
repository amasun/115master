// @vitest-environment jsdom

import { beforeEach, describe, expect, it } from 'vitest'
import {
  COVER_FRAME_SECONDS_STORAGE_KEY,
  DEFAULT_COVER_FRAME_SECONDS,
  formatTimestampSeconds,
  loadDefaultCoverFrameSeconds,
  parseTimestampInput,
  resolveSafeFrameTimestamp,
  saveDefaultCoverFrameSeconds,
} from '../videoFrameCover'

describe('videoFrameCover', () => {
  beforeEach(() => {
    const store = new Map<string, string>()
    Object.defineProperty(globalThis, 'localStorage', {
      value: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, val: string) => store.set(key, val),
        removeItem: (key: string) => store.delete(key),
      },
      configurable: true,
    })
  })

  it('parses and formats timestamp inputs', () => {
    expect(parseTimestampInput('300')).toBe(300)
    expect(parseTimestampInput('05:00')).toBe(300)
    expect(parseTimestampInput('1:05:30')).toBe(3930)
    expect(parseTimestampInput('5m30s')).toBe(330)
    expect(parseTimestampInput('invalid')).toBeNull()

    expect(formatTimestampSeconds(300)).toBe('05:00')
    expect(formatTimestampSeconds(3930)).toBe('01:05:30')
  })

  it('clamps requested timestamps when video duration is shorter', () => {
    expect(resolveSafeFrameTimestamp(300, 1200)).toEqual({ time: 300, clamped: false })
    expect(resolveSafeFrameTimestamp(300, 120)).toEqual({ time: 30, clamped: true })
    expect(resolveSafeFrameTimestamp(300, 0)).toEqual({ time: 300, clamped: false })
  })

  it('persists and loads default cover frame seconds', () => {
    expect(loadDefaultCoverFrameSeconds()).toBe(DEFAULT_COVER_FRAME_SECONDS)
    saveDefaultCoverFrameSeconds(420)
    expect(localStorage.getItem(COVER_FRAME_SECONDS_STORAGE_KEY)).toBe('420')
    expect(loadDefaultCoverFrameSeconds()).toBe(420)
  })
})
