/* eslint-disable test/no-import-node-test */
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import {
  appendMp4SpriteToFile,
  buildMp4SpriteBox,
  inspectMp4SpriteFile,
  parseMp4SpriteBox,
  stripMp4SpriteFromFile,
} from '../src/mp4SpriteBox.mjs'

test('mp4SpriteBox (115MTHB1): append, inspect, idempotent replace, and lossless strip', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mp4-sprite-test-'))
  const filePath = path.join(tmpDir, 'sample.mp4')

  try {
    const originalBytes = new Uint8Array([
      0x00,
      0x00,
      0x00,
      0x18,
      0x66,
      0x74,
      0x79,
      0x70,
      0x69,
      0x73,
      0x6F,
      0x6D,
      0x00,
      0x00,
      0x02,
      0x00,
      0x69,
      0x73,
      0x6F,
      0x6D,
      0x69,
      0x73,
      0x6F,
      0x32,
    ])
    await fs.writeFile(filePath, originalBytes)

    /** 未写入前应返回 null */
    assert.equal(await inspectMp4SpriteFile(filePath), null)

    const meta1 = {
      version: 1,
      mime: 'image/webp',
      interval: 10,
      duration: 2809.707,
      count: 281,
      cols: 17,
      rows: 17,
      thumbWidth: 160,
      thumbHeight: 90,
    }
    const img1 = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x11, 0x22, 0x33, 0x44])

    const res1 = await appendMp4SpriteToFile(filePath, meta1, img1)
    assert.equal(res1.boxOffset, originalBytes.byteLength)

    const inspected1 = await inspectMp4SpriteFile(filePath)
    assert.ok(inspected1)
    assert.deepEqual(inspected1.meta, meta1)
    assert.equal(inspected1.imageSize, img1.byteLength)

    /** 再次写入应自动替换旧 Box（幂等不叠加） */
    const meta2 = { ...meta1, interval: 5, count: 562 }
    const img2 = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0xAA, 0xBB])
    const res2 = await appendMp4SpriteToFile(filePath, meta2, img2, { replace: true })
    assert.equal(res2.boxOffset, originalBytes.byteLength)

    const inspected2 = await inspectMp4SpriteFile(filePath)
    assert.ok(inspected2)
    assert.deepEqual(inspected2.meta, meta2)
    assert.equal(inspected2.imageSize, img2.byteLength)

    /** 剥离后应完全还原原始文件字节 */
    const stripRes = await stripMp4SpriteFromFile(filePath)
    assert.equal(stripRes.stripped, true)
    assert.equal(stripRes.newSize, originalBytes.byteLength)

    const restoredBytes = new Uint8Array(await fs.readFile(filePath))
    assert.deepEqual(restoredBytes, originalBytes)
    assert.equal(await inspectMp4SpriteFile(filePath), null)

    /** 直接测试 build + parse 往返 */
    const rawBox = buildMp4SpriteBox(meta2, img2)
    const parsed = parseMp4SpriteBox(rawBox)
    assert.ok(parsed)
    assert.deepEqual(parsed.meta, meta2)
    assert.deepEqual(Array.from(parsed.imageBytes), Array.from(img2))
  }
  finally {
    await fs.rm(tmpDir, { recursive: true, force: true })
  }
})
