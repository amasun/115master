import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { PACKAGE_ROOT } from './config.mjs'
import { aggregateScores, gradeOf } from './aggregate.mjs'
import { scoreGrayFrame } from './cpuScorer.mjs'
import { computeSampleTimes, extractGrayFrame, extractPngFrame, isHdrStream, measureFramesCambi, probeMedia } from './frames.mjs'

function runPython(pythonBin, payload, timeoutMs) {
  return new Promise((resolve, reject) => {
    const script = path.join(PACKAGE_ROOT, 'python', 'topiq_scorer.py')
    const child = spawn(pythonBin, [script], { stdio: ['pipe', 'pipe', 'pipe'] })
    let out = ''
    let err = ''
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      reject(new Error('python scorer timed out'))
    }, timeoutMs)
    child.stdout.on('data', d => (out += d.toString()))
    child.stderr.on('data', d => (err += d.toString()))
    child.on('error', (e) => {
      clearTimeout(timer)
      reject(e)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      const lastLine = out.trim().split(/\r?\n/).pop() ?? ''
      try {
        const parsed = JSON.parse(lastLine)
        if (parsed.error)
          reject(new Error(parsed.error))
        else
          resolve(parsed)
      }
      catch {
        reject(new Error(`python scorer failed (code ${code}): ${err.trim().slice(0, 300) || out.trim().slice(0, 300)}`))
      }
    })
    child.stdin.end(JSON.stringify(payload))
  })
}

/** 探测本机是否具备 TOPIQ 引擎（python + pyiqa） */
export async function detectTopiq(pythonBin = 'python3') {
  try {
    await new Promise((resolve, reject) => {
      const child = spawn(pythonBin, ['-c', 'import pyiqa, torch'], { stdio: 'ignore' })
      child.on('error', reject)
      child.on('close', code => (code === 0 ? resolve() : reject(new Error('no pyiqa'))))
    })
    return true
  }
  catch {
    return false
  }
}

/**
 * 常驻 Python TOPIQ worker（模型只加载一次，后续按 JSONL 串行/排队调用）。
 * 多并发抽帧结束后共享同一个 GPU 推理队列，兼顾显存安全与零冷启动开销。
 */
export function createTopiqWorker({
  pythonBin = 'python3',
  scriptPath = path.join(PACKAGE_ROOT, 'python', 'topiq_scorer.py'),
  startupTimeoutMs = 120_000,
  inferTimeoutMs = 120_000,
} = {}) {
  let child = null
  let readyPromise = null
  let nextId = 1
  const pending = new Map()
  let queue = Promise.resolve()

  function failAllPending(err) {
    for (const entry of pending.values()) {
      clearTimeout(entry.timer)
      entry.reject(err)
    }
    pending.clear()
  }

  function ensureStarted() {
    if (readyPromise)
      return readyPromise
    readyPromise = new Promise((resolve, reject) => {
      const proc = spawn(pythonBin, [scriptPath, '--worker'], { stdio: ['pipe', 'pipe', 'pipe'] })
      child = proc
      let buf = ''
      let errText = ''
      let isReady = false

      const startupTimer = setTimeout(() => {
        if (!isReady) {
          proc.kill('SIGKILL')
          reject(new Error(`python worker startup timed out after ${startupTimeoutMs}ms`))
        }
      }, startupTimeoutMs)

      proc.stdout.on('data', (chunk) => {
        buf += chunk.toString()
        while (true) {
          const nl = buf.indexOf('\n')
          if (nl < 0)
            break
          const line = buf.slice(0, nl).trim()
          buf = buf.slice(nl + 1)
          if (!line)
            continue
          let msg
          try {
            msg = JSON.parse(line)
          }
          catch {
            continue
          }
          if (!isReady && Object.prototype.hasOwnProperty.call(msg, 'ready')) {
            isReady = true
            clearTimeout(startupTimer)
            if (msg.ready)
              resolve({ device: msg.device ?? 'unknown' })
            else
              reject(new Error(msg.error || 'python worker failed to initialize'))
            continue
          }
          const req = msg.id !== undefined ? pending.get(msg.id) : null
          if (req) {
            pending.delete(msg.id)
            clearTimeout(req.timer)
            if (msg.error)
              req.reject(new Error(msg.error))
            else
              req.resolve(msg)
          }
        }
      })

      proc.stderr.on('data', (chunk) => {
        if (errText.length < 2000)
          errText += chunk.toString()
      })

      proc.on('error', (err) => {
        clearTimeout(startupTimer)
        child = null
        readyPromise = null
        if (!isReady)
          reject(err)
        failAllPending(err)
      })

      proc.on('close', (code) => {
        clearTimeout(startupTimer)
        child = null
        readyPromise = null
        const err = new Error(`python worker exited (code ${code}): ${errText.trim().slice(0, 200)}`)
        if (!isReady)
          reject(err)
        failAllPending(err)
      })
    })
    return readyPromise
  }

  function infer(images, metric = 'topiq_nr') {
    const task = queue.then(async () => {
      await ensureStarted()
      if (!child || !child.stdin.writable)
        throw new Error('python worker stdin is not writable')
      const id = nextId++
      return await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id)
          reject(new Error(`python worker infer timed out after ${inferTimeoutMs}ms`))
        }, inferTimeoutMs)
        pending.set(id, { resolve, reject, timer })
        child.stdin.write(`${JSON.stringify({ id, images, metric })}\n`)
      })
    })
    queue = task.catch(() => {})
    return task
  }

  function close() {
    if (child) {
      try {
        child.stdin.end()
      }
      catch {}
      const proc = child
      setTimeout(() => {
        try {
          proc.kill('SIGTERM')
        }
        catch {}
      }, 500).unref?.()
    }
    child = null
    readyPromise = null
  }

  return { ensureStarted, infer, close }
}

/** 分段线性校准：将深度学习模型原始分（0-100）映射到与 S>=85/A>=75/B>=60 对齐的分数，可选叠加 HDR 色调映射补偿 */
export function calibrateScore(rawScore, anchors, bonus = 0) {
  let mapped = rawScore
  if (Array.isArray(anchors) && anchors.length >= 2) {
    const first = anchors[0]
    const last = anchors[anchors.length - 1]
    if (rawScore <= first[0]) {
      const slope = (anchors[1][1] - first[1]) / (anchors[1][0] - first[0] || 1)
      mapped = first[1] + (rawScore - first[0]) * slope
    }
    else if (rawScore >= last[0]) {
      const prev = anchors[anchors.length - 2]
      const slope = (last[1] - prev[1]) / (last[0] - prev[0] || 1)
      mapped = last[1] + (rawScore - last[0]) * slope
    }
    else {
      for (let i = 0; i < anchors.length - 1; i += 1) {
        const [x0, y0] = anchors[i]
        const [x1, y1] = anchors[i + 1]
        if (rawScore >= x0 && rawScore <= x1) {
          const ratio = x1 === x0 ? 0 : (rawScore - x0) / (x1 - x0)
          mapped = y0 + ratio * (y1 - y0)
          break
        }
      }
    }
  }
  return Math.max(0, Math.min(100, Math.round((mapped + bonus) * 100) / 100))
}

/** 叠加 CAMBI 无参考色带扣分：惩罚低码暗场涂抹/色带，真高清原盘 (CAMBI≈0) 不扣分 */
export function applyCambiPenalty(score, avgCambi, cambiCfg) {
  if (score === null || score === undefined || avgCambi === null || avgCambi === undefined || cambiCfg?.enabled === false)
    return score
  const alpha = cambiCfg?.alpha ?? 1.5
  const maxPenalty = cambiCfg?.maxPenalty ?? 8
  const penalty = Math.min(maxPenalty, Math.max(0, avgCambi * alpha))
  return Math.min(100, Math.max(1, Math.round(score - penalty)))
}

/**
 * 对单个视频（本地文件或 HTTP 直链）抽帧打分。
 * @returns {{ q: number|null, grade?: string, engine: string, status: string, frames: object[], width: number, height: number, duration: number }}
 */
export async function scoreVideo(input, { config, headers, engine = 'cpu', frames, pythonBin = 'python3', topiqWorker = null, duration: knownDuration, refreshUrl } = {}) {
  const timeoutMs = config.network.ffmpegTimeoutMs
  let currentInput = input
  const probe = await probeMedia(currentInput, { headers, timeoutMs: 60_000 })
  const duration = probe.duration > 0 ? probe.duration : (knownDuration ?? 0)
  if (!duration || !probe.width || !probe.height)
    throw new Error('cannot determine duration/resolution')

  const times = computeSampleTimes(duration, config, frames)
  const frameResults = []

  // 115 CDN 签名直链通常带 uc=10（单链请求次数上限），遇 403 / moov 缺失时刷新一次直链并重试当前帧
  async function withUrlRefresh(fn) {
    try {
      return await fn(currentInput)
    }
    catch (error) {
      if (!refreshUrl)
        throw error
      currentInput = await refreshUrl()
      return await fn(currentInput)
    }
  }

  let avgCambi = null
  if (engine === 'topiq') {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vqs-'))
    const topiqCfg = config.topiq ?? {}
    const maxWidth = topiqCfg.maxWidth ?? 1024
    const hdr = topiqCfg.hdrTonemap !== false && isHdrStream(probe)
    const metric = topiqCfg.model ?? 'topiq_nr'
    const anchors = topiqCfg.calibrationAnchors
    try {
      const files = []
      for (const [i, t] of times.entries()) {
        const file = path.join(tmpDir, `f${i}.png`)
        try {
          await withUrlRefresh(url => extractPngFrame(url, { t, outPath: file, headers, maxWidth, hdr, timeoutMs }))
          files.push({ t, file })
        }
        catch (error) {
          frameResults.push({ t, valid: false, reason: `extract_failed: ${error.message.slice(0, 80)}` })
        }
      }
      if (files.length > 0) {
        const res = topiqWorker
          ? await topiqWorker.infer(files.map(f => f.file), metric)
          : await runPython(pythonBin, { images: files.map(f => f.file), metric }, 300_000)
        files.forEach((f, i) => {
          const raw = res.scores[i]
          const hdrBonus = hdr ? (topiqCfg.hdrBonus ?? 0) : 0
          const calibrated = calibrateScore(raw, anchors, hdrBonus)
          frameResults.push({ t: f.t, valid: true, score: calibrated, raw })
        })
        if (topiqCfg.cambi?.enabled !== false)
          avgCambi = await measureFramesCambi(files.map(f => f.file))
      }
    }
    finally {
      fs.rmSync(tmpDir, { recursive: true, force: true })
    }
  }
  else {
    for (const t of times) {
      try {
        const buf = await withUrlRefresh(url => extractGrayFrame(url, { t, width: probe.width, height: probe.height, headers, timeoutMs }))
        const r = scoreGrayFrame(buf, probe.width, probe.height, config)
        frameResults.push({ t, ...r })
      }
      catch (error) {
        frameResults.push({ t, valid: false, reason: `extract_failed: ${error.message.slice(0, 80)}` })
      }
    }
  }

  const rawQ = aggregateScores(
    frameResults.filter(f => f.valid).map(f => f.score),
    {
      minValid: config.minValidFrames,
      dropLowestAt: config.dropLowestWhenAtLeast,
      topK: engine === 'topiq' ? (config.topiq?.topK ?? 3) : 0,
    },
  )
  const q = engine === 'topiq' ? applyCambiPenalty(rawQ, avgCambi, config.topiq?.cambi) : rawQ
  return {
    q,
    ...(q !== null ? { grade: gradeOf(q, config.grades) } : {}),
    ...(avgCambi !== null ? { cambi: avgCambi } : {}),
    engine,
    status: q !== null ? 'ok' : 'insufficient_frames',
    frames: frameResults,
    width: probe.width,
    height: probe.height,
    duration,
    codec: probe.codec,
    ...(probe.tags?.videoai ? { videoai: String(probe.tags.videoai) } : {}),
  }
}
