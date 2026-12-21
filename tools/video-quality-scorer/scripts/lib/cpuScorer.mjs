/**
 * 纯 JavaScript、零依赖的 CPU 启发式画质评分引擎（仅需 Node + ffmpeg）。
 *
 * 两个分量（均基于原分辨率灰度帧）：
 * - A 绝对锐度：全分辨率平均梯度（对数映射）
 * - D 原生细节比：全分辨率梯度 / 半分辨率梯度。真原生高清约 0.5 左右；
 *   由低清放大而来的「伪 4K / 伪高清」缺乏高频细节，该比值明显偏低。
 *
 * 注意：这是未经大样本校准的启发式模型，常量见 config/scoring.json 的 cpuHeuristic，
 * 批量写入前务必用不同画质的样片做校准；追求更准的结果请使用 `--engine topiq`（Python NR-IQA）。
 */

function meanGradient(img, w, h, rowStep = 1) {
  let sum = 0
  let count = 0
  for (let y = 1; y < h - 1; y += rowStep) {
    const row = y * w
    for (let x = 1; x < w - 1; x += 1) {
      const gx = img[row + x + 1] - img[row + x - 1]
      const gy = img[row + w + x] - img[row - w + x]
      sum += Math.abs(gx) + Math.abs(gy)
      count += 1
    }
  }
  return count > 0 ? sum / (count * 4) : 0
}

function downsample2x(img, w, h) {
  const w2 = Math.floor(w / 2)
  const h2 = Math.floor(h / 2)
  const out = new Float32Array(w2 * h2)
  for (let y = 0; y < h2; y += 1) {
    const r0 = y * 2 * w
    const r1 = r0 + w
    for (let x = 0; x < w2; x += 1) {
      const i = x * 2
      out[y * w2 + x] = (img[r0 + i] + img[r0 + i + 1] + img[r1 + i] + img[r1 + i + 1]) / 4
    }
  }
  return { data: out, w: w2, h: h2 }
}

function lumaStats(img, w, h) {
  let sum = 0
  let sumSq = 0
  let count = 0
  const step = Math.max(1, Math.floor((w * h) / 200_000))
  for (let i = 0; i < w * h; i += step) {
    const v = img[i]
    sum += v
    sumSq += v * v
    count += 1
  }
  const mean = sum / count
  const variance = Math.max(0, sumSq / count - mean * mean)
  return { mean, std: Math.sqrt(variance) }
}

const clamp01 = v => Math.min(1, Math.max(0, v))

/** 对单个灰度帧打分；无效帧（纯黑/过曝/平坦）返回 { valid:false, reason } */
export function scoreGrayFrame(buf, width, height, config) {
  const filter = config.frameFilter
  const cal = config.cpuHeuristic
  const { mean, std } = lumaStats(buf, width, height)
  if (mean < filter.minMeanLuma)
    return { valid: false, reason: 'too_dark' }
  if (mean > filter.maxMeanLuma)
    return { valid: false, reason: 'too_bright' }
  if (std < filter.minLumaStd)
    return { valid: false, reason: 'flat' }

  const rowStep = height > 1500 ? 2 : 1
  const s1 = meanGradient(buf, width, height, rowStep)
  const half = downsample2x(buf, width, height)
  const s2 = meanGradient(half.data, half.w, half.h, 1)
  if (s1 < filter.minGradient || s2 < filter.minGradient)
    return { valid: false, reason: 'no_detail' }

  const sharpness = clamp01((Math.log(s1) - Math.log(cal.a0)) / (Math.log(cal.a1) - Math.log(cal.a0)))
  const hf = s1 / s2
  const nativeDetail = clamp01((hf - cal.d0) / (cal.d1 - cal.d0))
  const raw = (cal.weightSharpness * sharpness + cal.weightNativeDetail * nativeDetail) * 100
  return {
    valid: true,
    score: Math.min(100, Math.max(1, Math.round(raw))),
    metrics: { meanGradient: Number(s1.toFixed(3)), hfRatio: Number(hf.toFixed(3)), luma: Math.round(mean) },
  }
}
