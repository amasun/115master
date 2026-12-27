import { describe, expect, it } from 'vitest'
import {
  buildMp4SpriteBox,
  MP4_SPRITE_FOOTER_SIZE,
  parseContentRangeTotal,
  parseMp4SpriteBox,
  parseMp4SpriteFooter,
  resolveSpriteTile,
} from '../protocol'

describe('mp4Sprite protocol (115MTHB1)', () => {
  const sampleMeta = {
    version: 1 as const,
    mime: 'image/webp' as const,
    interval: 10,
    duration: 2809.707,
    count: 281,
    cols: 17,
    rows: 17,
    thumbWidth: 160,
    thumbHeight: 90,
  }

  const sampleImage = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x01, 0x02, 0x03, 0x04])

  it('round-trips buildMp4SpriteBox -> parseMp4SpriteFooter -> parseMp4SpriteBox', () => {
    const box = buildMp4SpriteBox(sampleMeta, sampleImage)
    expect(box.byteLength).toBeGreaterThanOrEqual(48)

    const tail = box.subarray(box.byteLength - MP4_SPRITE_FOOTER_SIZE)
    const footer = parseMp4SpriteFooter(tail)
    expect(footer).not.toBeNull()
    expect(footer!.version).toBe(1)
    expect(footer!.boxSize).toBe(box.byteLength)

    const parsed = parseMp4SpriteBox(box)
    expect(parsed).not.toBeNull()
    expect(parsed!.meta).toEqual(sampleMeta)
    expect(Array.from(parsed!.imageBytes)).toEqual(Array.from(sampleImage))
    expect(parsed!.footer).toEqual(footer)
  })

  it('rejects corrupted magic, tampered boxSize, or truncated box', () => {
    const box = buildMp4SpriteBox(sampleMeta, sampleImage)

    const badMagic = box.slice()
    badMagic[badMagic.byteLength - MP4_SPRITE_FOOTER_SIZE] ^= 0xFF
    expect(parseMp4SpriteFooter(badMagic.subarray(badMagic.byteLength - MP4_SPRITE_FOOTER_SIZE))).toBeNull()
    expect(parseMp4SpriteBox(badMagic)).toBeNull()

    const badUuid = box.slice()
    badUuid[10] ^= 0xFF
    expect(parseMp4SpriteBox(badUuid)).toBeNull()

    expect(parseMp4SpriteBox(box.subarray(0, box.byteLength - 1))).toBeNull()
    expect(parseMp4SpriteFooter(new Uint8Array(8))).toBeNull()
  })

  it('parses Content-Range total size accurately', () => {
    expect(parseContentRangeTotal('bytes 100-131/1048576')).toBe(1048576)
    expect(parseContentRangeTotal('bytes 0-31/*')).toBeNull()
    expect(parseContentRangeTotal(null)).toBeNull()
    expect(parseContentRangeTotal('invalid')).toBeNull()
  })

  it('resolves uniform interval tiles and clamps boundaries', () => {
    expect(resolveSpriteTile(sampleMeta, -5)).toEqual({
      index: 0,
      frameTime: 0,
      crop: { x: 0, y: 0, width: 160, height: 90 },
    })

    /** index 19 -> row 1 (19 / 17), col 2 (19 % 17) */
    expect(resolveSpriteTile(sampleMeta, 191)).toEqual({
      index: 19,
      frameTime: 190,
      crop: { x: 320, y: 90, width: 160, height: 90 },
    })

    /** clamp to count - 1 = 280 -> row 16, col 8 */
    expect(resolveSpriteTile(sampleMeta, 9999)).toEqual({
      index: 280,
      frameTime: 2800,
      crop: { x: 1280, y: 1440, width: 160, height: 90 },
    })
  })

  it('resolves custom times array via binary search', () => {
    const customMeta = {
      ...sampleMeta,
      count: 4,
      cols: 2,
      rows: 2,
      times: [0, 8, 25, 60],
    }

    expect(resolveSpriteTile(customMeta, 15)).toEqual({
      index: 1,
      frameTime: 8,
      crop: { x: 160, y: 0, width: 160, height: 90 },
    })
    expect(resolveSpriteTile(customMeta, 45)).toEqual({
      index: 3,
      frameTime: 60,
      crop: { x: 160, y: 90, width: 160, height: 90 },
    })
  })
})
