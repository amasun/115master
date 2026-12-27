#!/usr/bin/env node
import { execFile } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { parseArgs, promisify } from 'node:util'
import {
  appendMp4SpriteToFile,
  inspectMp4SpriteFile,
  stripMp4SpriteFromFile,
} from './mp4SpriteBox.mjs'

const execFileAsync = promisify(execFile)

/** WebP 单边像素硬上限为 16383，预留安全边界 */
const WEBP_MAX_DIMENSION = 16000

function printHelp() {
  console.log(`MP4 单文件内嵌雪碧图生成与写入工具

用法:
  pnpm --filter @115master/video-compressor embed-sprite <mp4路径> [选项]
  node tools/video-compressor/src/embedSprite.mjs <mp4路径> [选项]

选项:
  --interval <秒>   基础采样间隔（默认 10 秒；若总帧数超出画布安全上限会自动微调增大）
  --width <像素>    单帧缩略图宽度（默认 240，高度按原片比例自适应为偶数）
  --cols <列数>     雪碧图网格列数（默认 10）
  --quality <0-100> WebP 压缩质量（默认 70）
  --check           仅检测目标 MP4 末尾是否已内嵌雪碧图并打印信息
  --strip           无损移除 MP4 末尾已内嵌的雪碧图 Box，恢复原文件大小
  --json            以 JSON 格式输出结果
  -h, --help        显示帮助信息
`)
}

async function probeVideoInfo(filePath) {
  const { stdout } = await execFileAsync('ffprobe', [
    '-v',
    'error',
    '-select_streams',
    'v:0',
    '-show_entries',
    'stream=width,height:format=duration',
    '-of',
    'json',
    filePath,
  ], { maxBuffer: 4 * 1024 * 1024 })

  const parsed = JSON.parse(stdout)
  const stream = Array.isArray(parsed.streams) ? parsed.streams[0] : null
  const duration = Number(parsed?.format?.duration ?? 0)
  const width = Number(stream?.width ?? 0)
  const height = Number(stream?.height ?? 0)

  if (!Number.isFinite(duration) || duration <= 0 || !width || !height)
    throw new Error(`无法通过 ffprobe 获取视频时长或分辨率: ${filePath}`)

  return { duration, width, height }
}

async function hasFfmpegEncoder(encoderName) {
  try {
    const { stdout } = await execFileAsync('ffmpeg', ['-hide_banner', '-encoders'])
    return stdout.includes(encoderName)
  }
  catch {
    return false
  }
}

/**
 * 计算自适应网格尺寸（保证 WebP 宽高不超 16000px 上限）
 */
export function computeSpriteLayout({
  duration,
  videoWidth,
  videoHeight,
  baseInterval = 10,
  tileWidth = 240,
  cols = 10,
}) {
  const evenTileWidth = Math.max(32, Math.round(tileWidth / 2) * 2)
  const rawTileHeight = Math.round((evenTileWidth * videoHeight) / videoWidth)
  const tileHeight = Math.max(32, Math.round(rawTileHeight / 2) * 2)

  let effectiveCols = Math.max(1, Math.min(Math.floor(cols), Math.floor(WEBP_MAX_DIMENSION / evenTileWidth)))
  const maxRows = Math.max(1, Math.floor(WEBP_MAX_DIMENSION / tileHeight))
  let interval = Math.max(1, baseInterval)

  let count = Math.max(1, Math.ceil(duration / interval))
  let rows = Math.ceil(count / effectiveCols)

  // 若行数超限，先适当加宽列数，再调大采样间隔
  if (rows > maxRows) {
    effectiveCols = Math.max(effectiveCols, Math.floor(WEBP_MAX_DIMENSION / evenTileWidth))
    const maxTiles = effectiveCols * maxRows
    if (count > maxTiles) {
      interval = Math.ceil(duration / maxTiles)
      count = Math.max(1, Math.ceil(duration / interval))
    }
    rows = Math.ceil(count / effectiveCols)
  }

  return {
    w: evenTileWidth,
    h: tileHeight,
    cols: effectiveCols,
    rows,
    count,
    interval,
    duration: Number(duration.toFixed(3)),
  }
}

/**
 * 为本地 MP4 生成并追加内嵌雪碧图 uuid Box
 */
export async function generateAndEmbedMp4Sprite(filePath, options = {}) {
  const {
    interval: baseInterval = 10,
    width: tileWidth = 240,
    cols = 10,
    quality = 70,
  } = options

  const videoInfo = await probeVideoInfo(filePath)
  const layout = computeSpriteLayout({
    duration: videoInfo.duration,
    videoWidth: videoInfo.width,
    videoHeight: videoInfo.height,
    baseInterval,
    tileWidth,
    cols,
  })

  const useWebp = await hasFfmpegEncoder('libwebp')
  const ext = useWebp ? 'webp' : 'jpg'
  const mime = useWebp ? 'image/webp' : 'image/jpeg'
  const tmpFile = path.join(os.tmpdir(), `115m-sprite-${crypto.randomUUID()}.${ext}`)

  try {
    const vf = `fps=1/${layout.interval},scale=${layout.w}:${layout.h},tile=${layout.cols}x${layout.rows}`
    const args = [
      '-y',
      '-v',
      'error',
      '-i',
      filePath,
      '-vf',
      vf,
      '-frames:v',
      '1',
    ]

    if (useWebp) {
      args.push('-c:v', 'libwebp', '-quality', String(quality), '-preset', 'picture')
    }
    else {
      const qscale = Math.max(2, Math.min(31, Math.round(31 - (quality / 100) * 29)))
      args.push('-c:v', 'mjpeg', '-q:v', String(qscale))
    }

    args.push(tmpFile)
    await execFileAsync('ffmpeg', args, { maxBuffer: 8 * 1024 * 1024 })

    const imageBytes = await fs.readFile(tmpFile)
    const meta = {
      version: 1,
      mime,
      interval: layout.interval,
      duration: layout.duration,
      count: layout.count,
      cols: layout.cols,
      rows: layout.rows,
      thumbWidth: layout.w,
      thumbHeight: layout.h,
    }

    return await appendMp4SpriteToFile(filePath, meta, imageBytes, { replace: true })
  }
  finally {
    await fs.rm(tmpFile, { force: true }).catch(() => {})
  }
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      interval: { type: 'string', default: '10' },
      width: { type: 'string', default: '240' },
      cols: { type: 'string', default: '10' },
      quality: { type: 'string', default: '70' },
      check: { type: 'boolean', default: false },
      strip: { type: 'boolean', default: false },
      json: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  })

  if (values.help || positionals.length === 0) {
    printHelp()
    process.exit(values.help ? 0 : 1)
  }

  const targetFile = path.resolve(positionals[0])

  if (values.check) {
    const info = await inspectMp4SpriteFile(targetFile)
    if (values.json) {
      console.log(JSON.stringify({ file: targetFile, embedded: Boolean(info), info }, null, 2))
    }
    else if (!info) {
      console.log(`未检测到内嵌雪碧图: ${targetFile}`)
    }
    else {
      console.log(`✅ 检测到内嵌雪碧图: ${targetFile}`)
      console.log(`   - 格式/尺寸: ${info.meta.mime} | 单帧 ${info.meta.thumbWidth}x${info.meta.thumbHeight} | 网格 ${info.meta.cols}x${info.meta.rows} (${info.meta.count} 帧)`)
      console.log(`   - 采样间隔 : 每 ${info.meta.interval}s (总时长 ${info.meta.duration}s)`)
      console.log(`   - Box 占用 : ${(info.boxSize / 1024).toFixed(1)} KB (offset ${info.boxOffset})`)
    }
    return
  }

  if (values.strip) {
    const res = await stripMp4SpriteFromFile(targetFile)
    if (values.json) {
      console.log(JSON.stringify({ file: targetFile, ...res }, null, 2))
    }
    else if (res.stripped) {
      console.log(`✅ 已无损移除雪碧图 Box (${(res.removedBytes / 1024).toFixed(1)} KB): ${targetFile}`)
    }
    else {
      console.log(`未发现可移除的内嵌雪碧图 Box: ${targetFile}`)
    }
    return
  }

  const startedAt = Date.now()
  const result = await generateAndEmbedMp4Sprite(targetFile, {
    interval: Number(values.interval) || 10,
    width: Number(values.width) || 240,
    cols: Number(values.cols) || 10,
    quality: Number(values.quality) || 70,
  })
  const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(2)

  if (values.json) {
    console.log(JSON.stringify({ file: targetFile, elapsedSec: Number(elapsedSec), ...result }, null, 2))
  }
  else {
    console.log(`✅ 已写入 MP4 内嵌雪碧图 (${elapsedSec}s): ${targetFile}`)
    console.log(`   - 格式/尺寸: ${result.meta.mime} | 单帧 ${result.meta.thumbWidth}x${result.meta.thumbHeight} | 网格 ${result.meta.cols}x${result.meta.rows} (${result.meta.count} 帧)`)
    console.log(`   - 采样间隔 : 每 ${result.meta.interval}s | Box 大小 ${(result.boxSize / 1024).toFixed(1)} KB`)
  }
}

const isCliEntry = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)
if (isCliEntry) {
  main().catch((err) => {
    console.error('❌ 执行失败:', err?.message ?? err)
    process.exit(1)
  })
}
