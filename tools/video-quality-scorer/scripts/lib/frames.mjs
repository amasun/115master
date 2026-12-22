import { spawn } from 'node:child_process'

/** 构造 ffmpeg/ffprobe 的 `-user_agent` 与 `-headers` 参数（115 直链必须带与取链一致的 Cookie 与 User-Agent） */
export function buildMediaInputArgs(headers) {
  if (!headers)
    return []
  const args = []
  const ua = headers['User-Agent'] ?? headers['user-agent']
  if (ua)
    args.push('-user_agent', String(ua))
  const lines = Object.entries(headers)
    .filter(([k, v]) => k.toLowerCase() !== 'user-agent' && v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${k}: ${v}`)
  if (lines.length > 0)
    args.push('-headers', `${lines.join('\r\n')}\r\n`)
  return args
}

export function runBinary(cmd, args, { timeoutMs = 90_000, maxBuffer = 256 * 1024 * 1024 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    const out = []
    let outSize = 0
    let err = ''
    let settled = false
    const timer = setTimeout(() => {
      if (settled)
        return
      settled = true
      child.kill('SIGKILL')
      reject(new Error(`${cmd} timed out after ${timeoutMs}ms`))
    }, timeoutMs)

    child.stdout.on('data', (chunk) => {
      outSize += chunk.length
      if (outSize > maxBuffer) {
        if (!settled) {
          settled = true
          clearTimeout(timer)
          child.kill('SIGKILL')
          reject(new Error(`${cmd} output exceeded ${maxBuffer} bytes`))
        }
        return
      }
      out.push(chunk)
    })
    child.stderr.on('data', (chunk) => {
      if (err.length < 4000)
        err += chunk.toString()
    })
    child.on('error', (e) => {
      if (settled)
        return
      settled = true
      clearTimeout(timer)
      reject(e)
    })
    child.on('close', (code) => {
      if (settled)
        return
      settled = true
      clearTimeout(timer)
      if (code === 0)
        resolve({ stdout: Buffer.concat(out), stderr: err })
      else
        reject(new Error(`${cmd} exited with code ${code}: ${err.trim().slice(0, 400)}`))
    })
  })
}

/** 远程/本地零整片下载探测：时长、分辨率、编码、码率（仅读文件头部，HTTP 走 Range） */
export async function probeMedia(input, { headers, timeoutMs = 60_000 } = {}) {
  const { stdout } = await runBinary('ffprobe', [
    '-v',
    'error',
    '-print_format',
    'json',
    '-show_format',
    '-show_streams',
    '-select_streams',
    'v:0',
    '-analyzeduration',
    '5000000',
    '-probesize',
    '5000000',
    ...buildMediaInputArgs(headers),
    input,
  ], { timeoutMs })
  const json = JSON.parse(stdout.toString('utf8'))
  const stream = json.streams?.[0]
  if (!stream)
    throw new Error('no video stream found')
  const duration = Number(json.format?.duration ?? stream.duration ?? 0)
  return {
    duration: Number.isFinite(duration) ? duration : 0,
    width: Number(stream.width) || 0,
    height: Number(stream.height) || 0,
    codec: String(stream.codec_name ?? ''),
    colorTransfer: String(stream.color_transfer ?? ''),
    colorPrimaries: String(stream.color_primaries ?? ''),
    bitrateKbps: json.format?.bit_rate ? Math.round(Number(json.format.bit_rate) / 1000) : undefined,
    tags: json.format?.tags ?? {},
  }
}

/** 抽取指定时刻的原分辨率灰度帧（8-bit，W×H 字节），用于 CPU 启发式评分 */
export async function extractGrayFrame(input, { t, width, height, headers, timeoutMs = 90_000 }) {
  const { stdout } = await runBinary('ffmpeg', [
    '-hide_banner',
    '-loglevel',
    'error',
    ...buildMediaInputArgs(headers),
    '-ss',
    String(Math.max(0, t)),
    '-i',
    input,
    '-frames:v',
    '1',
    '-vf',
    'format=gray',
    '-f',
    'rawvideo',
    'pipe:1',
  ], { timeoutMs })
  if (stdout.length !== width * height)
    throw new Error(`unexpected frame size ${stdout.length}, expected ${width * height}`)
  return stdout
}

/** 判断视频流是否为 HDR（PQ / HLG） */
export function isHdrStream(probe) {
  const tr = String(probe?.colorTransfer ?? '').toLowerCase()
  return tr === 'smpte2084' || tr === 'arib-std-b67'
}

/** 抽取指定时刻的 PNG 帧到磁盘，用于 Python 深度学习评分引擎（自动缩放到 maxWidth 并在需要时做 HDR→BT.709 色调映射） */
export async function extractPngFrame(input, { t, outPath, headers, maxWidth = 1024, hdr = false, timeoutMs = 90_000 }) {
  const filters = []
  if (hdr)
    filters.push('zscale=t=linear:npl=200,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=mobius:desat=0,zscale=t=bt709:m=bt709:r=tv,format=rgb24')
  if (maxWidth > 0)
    filters.push(`scale='min(${maxWidth},iw)':-2:flags=lanczos`)

  const args = [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    ...buildMediaInputArgs(headers),
    '-ss',
    String(Math.max(0, t)),
    '-i',
    input,
    '-frames:v',
    '1',
  ]
  if (filters.length > 0)
    args.push('-vf', filters.join(','))
  args.push(outPath)

  await runBinary('ffmpeg', args, { timeoutMs })
  return outPath
}

/** 计算采样时间点（短视频使用更少的采样点，避开片头片尾） */
export function computeSampleTimes(duration, config, maxFrames) {
  const points = duration > 0 && duration < config.shortVideoMaxSeconds
    ? config.shortVideoSamplePoints
    : config.samplePoints
  const used = typeof maxFrames === 'number' && maxFrames > 0 ? points.slice(0, maxFrames) : points
  return used.map(p => Math.max(0, Math.floor(duration * p * 100) / 100))
}
