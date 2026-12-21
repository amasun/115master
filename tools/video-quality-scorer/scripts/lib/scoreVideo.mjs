import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { PACKAGE_ROOT } from './config.mjs'
import { aggregateScores, gradeOf } from './aggregate.mjs'
import { scoreGrayFrame } from './cpuScorer.mjs'
import { computeSampleTimes, extractGrayFrame, extractPngFrame, probeMedia } from './frames.mjs'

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
 * 对单个视频（本地文件或 HTTP 直链）抽帧打分。
 * @returns {{ q: number|null, grade?: string, engine: string, status: string, frames: object[], width: number, height: number, duration: number }}
 */
export async function scoreVideo(input, { config, headers, engine = 'cpu', frames, pythonBin = 'python3', duration: knownDuration, refreshUrl } = {}) {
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

  if (engine === 'topiq') {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vqs-'))
    try {
      const files = []
      for (const [i, t] of times.entries()) {
        const file = path.join(tmpDir, `f${i}.png`)
        try {
          await withUrlRefresh(url => extractPngFrame(url, { t, outPath: file, headers, timeoutMs }))
          files.push({ t, file })
        }
        catch (error) {
          frameResults.push({ t, valid: false, reason: `extract_failed: ${error.message.slice(0, 80)}` })
        }
      }
      if (files.length > 0) {
        const res = await runPython(pythonBin, { images: files.map(f => f.file), metric: 'topiq_nr' }, 300_000)
        files.forEach((f, i) => frameResults.push({ t: f.t, valid: true, score: res.scores[i] }))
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

  const q = aggregateScores(
    frameResults.filter(f => f.valid).map(f => f.score),
    { minValid: config.minValidFrames, dropLowestAt: config.dropLowestWhenAtLeast },
  )
  return {
    q,
    ...(q !== null ? { grade: gradeOf(q, config.grades) } : {}),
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
