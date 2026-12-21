import assert from 'node:assert/strict'
import test from 'node:test'
import { loadScoringConfig } from '../scripts/lib/config.mjs'
import { scoreGrayFrame } from '../scripts/lib/cpuScorer.mjs'

const config = loadScoringConfig()

/** 可复现的伪随机纹理（模拟富含高频细节的画面） */
function texture(w, h, seed = 1) {
  const buf = new Uint8Array(w * h)
  let s = seed
  for (let i = 0; i < buf.length; i += 1) {
    s = (s * 1664525 + 1013904223) >>> 0
    buf[i] = 60 + (s >>> 24) % 140
  }
  return buf
}

function boxBlur(src, w, h, radius) {
  const out = new Uint8Array(w * h)
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      let sum = 0
      let n = 0
      for (let dy = -radius; dy <= radius; dy += 1) {
        for (let dx = -radius; dx <= radius; dx += 1) {
          const yy = y + dy
          const xx = x + dx
          if (yy >= 0 && yy < h && xx >= 0 && xx < w) {
            sum += src[yy * w + xx]
            n += 1
          }
        }
      }
      out[y * w + x] = Math.round(sum / n)
    }
  }
  return out
}

/** 最近邻 2x 放大：模拟由低清片源放大而来的「伪高清」 */
function upscale2x(src, w, h) {
  const w2 = w * 2
  const out = new Uint8Array(w2 * h * 2)
  for (let y = 0; y < h * 2; y += 1) {
    for (let x = 0; x < w2; x += 1)
      out[y * w2 + x] = src[Math.floor(y / 2) * w + Math.floor(x / 2)]
  }
  return out
}

test('平坦 / 纯黑 / 过曝帧被判为无效，避免污染得分', () => {
  const w = 320
  const h = 180
  assert.equal(scoreGrayFrame(new Uint8Array(w * h).fill(0), w, h, config).reason, 'too_dark')
  assert.equal(scoreGrayFrame(new Uint8Array(w * h).fill(255), w, h, config).reason, 'too_bright')
  assert.equal(scoreGrayFrame(new Uint8Array(w * h).fill(128), w, h, config).reason, 'flat')
})

test('原生细节 > 模糊画面：同一内容模糊后得分显著下降', () => {
  const w = 640
  const h = 360
  const sharp = texture(w, h)
  const blurred = boxBlur(sharp, w, h, 1)
  const a = scoreGrayFrame(sharp, w, h, config)
  const b = scoreGrayFrame(blurred, w, h, config)
  assert.equal(a.valid, true)
  assert.equal(b.valid, true)
  assert.ok(a.score > b.score, `sharp ${a.score} should beat blurred ${b.score}`)
})

test('原生分辨率 > 低清放大（伪高清）：同分辨率下原生细节得分更高', () => {
  const nativeW = 640
  const nativeH = 360
  const native = texture(nativeW, nativeH, 7)
  const fake = upscale2x(texture(nativeW / 2, nativeH / 2, 7), nativeW / 2, nativeH / 2)
  const a = scoreGrayFrame(native, nativeW, nativeH, config)
  const b = scoreGrayFrame(fake, nativeW, nativeH, config)
  assert.equal(a.valid, true)
  assert.equal(b.valid, true)
  assert.ok(a.metrics.hfRatio > b.metrics.hfRatio, `native hf ${a.metrics.hfRatio} should exceed upscaled hf ${b.metrics.hfRatio}`)
})
