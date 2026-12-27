/**
 * MP4 单文件末尾内嵌雪碧图（ISOBMFF `uuid` Box，`115MTHB1` 协议）
 *
 * Box 布局（大端序）：
 * - [0..3]                 uint32be  boxSize（含头部与末尾 16B Footer）
 * - [4..7]                 ASCII     'uuid' (0x75 0x75 0x69 0x64)
 * - [8..23]                16B       UUID: 31 31 35 6D 74 68 62 31 9A 4E 73 70 72 69 74 65 ('115mthb1\x9ANsprite')
 * - [24..27]               uint32be  metaLen
 * - [28..28+metaLen-1]     UTF-8     JSON 元数据 (Mp4EmbeddedSpriteMeta)
 * - [28+metaLen..boxSize-17]         雪碧图图片原始二进制
 * - [boxSize-16..boxSize-1] 16B      Footer:
 *     - [0..7]   8B       固定魔数 '115MTHB1'
 *     - [8..15]  uint64be boxSize
 */

/** 自定义 uuid Box 的 16 字节类型标识：115mthb1\x9ANsprite */
export const MP4_SPRITE_UUID = new Uint8Array([
  0x31,
  0x31,
  0x35,
  0x6D,
  0x74,
  0x68,
  0x62,
  0x31,
  0x9A,
  0x4E,
  0x73,
  0x70,
  0x72,
  0x69,
  0x74,
  0x65,
])

/** 末尾 16 字节 Footer 的 8 字节固定魔数：115MTHB1 */
export const MP4_SPRITE_FOOTER_MAGIC = new Uint8Array([
  0x31,
  0x31,
  0x35,
  0x4D,
  0x54,
  0x48,
  0x42,
  0x31,
])

/** ISOBMFF uuid Box 头部字节数（size + 'uuid' + 16B UUID） */
export const MP4_SPRITE_HEADER_SIZE = 24

/** Footer 固定字节数（8B 魔数 + 8B uint64be boxSize） */
export const MP4_SPRITE_FOOTER_SIZE = 16

/** 协议版本号 */
export const MP4_SPRITE_VERSION = 1

/** 单个雪碧图 Box 最大允许大小（20 MiB） */
export const MP4_SPRITE_MAX_BOX_SIZE = 20 * 1024 * 1024

/** 最小合法 Box 字节数（Header 24 + metaLen 4 + 最小 JSON + 最小图片 + Footer 16） */
export const MP4_SPRITE_MIN_BOX_SIZE = 48

/** 固定结构开销（Header 24 + metaLen 4 + Footer 16） */
const BOX_OVERHEAD_SIZE = MP4_SPRITE_HEADER_SIZE + 4 + MP4_SPRITE_FOOTER_SIZE

const textEncoder = new TextEncoder()
const textDecoder = new TextDecoder()

export interface Mp4EmbeddedSpriteMeta {
  version: 1
  mime: 'image/webp' | 'image/jpeg' | 'image/png'
  interval: number
  duration: number
  count: number
  cols: number
  rows: number
  thumbWidth: number
  thumbHeight: number
  times?: number[]
}

export interface Mp4SpriteFooterInfo {
  version: 1
  boxSize: number
}

export interface SpriteCropRect {
  x: number
  y: number
  width: number
  height: number
}

export interface ParsedMp4SpriteBox {
  meta: Mp4EmbeddedSpriteMeta
  imageBytes: Uint8Array<ArrayBuffer>
  footer: Mp4SpriteFooterInfo
}

function bytesEqual(a: Uint8Array, aOffset: number, b: Uint8Array): boolean {
  if (aOffset < 0 || aOffset + b.byteLength > a.byteLength)
    return false
  for (let i = 0; i < b.byteLength; i++) {
    if (a[aOffset + i] !== b[i])
      return false
  }
  return true
}

function isPositiveFinite(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n) && n > 0
}

function normalizeMeta(raw: unknown): Mp4EmbeddedSpriteMeta | null {
  if (!raw || typeof raw !== 'object')
    return null
  const m = raw as Record<string, unknown>

  const version = m.version ?? m.v
  if (version !== 1)
    return null

  if (m.mime !== 'image/webp' && m.mime !== 'image/jpeg' && m.mime !== 'image/png')
    return null

  const thumbWidth = m.thumbWidth ?? m.w
  const thumbHeight = m.thumbHeight ?? m.h
  if (
    !isPositiveFinite(thumbWidth)
    || !isPositiveFinite(thumbHeight)
    || !isPositiveFinite(m.cols)
    || !isPositiveFinite(m.rows)
    || !isPositiveFinite(m.count)
    || !isPositiveFinite(m.interval)
  ) {
    return null
  }

  if (typeof m.duration !== 'number' || !Number.isFinite(m.duration) || m.duration < 0)
    return null

  let times: number[] | undefined
  if (m.times !== undefined) {
    if (!Array.isArray(m.times) || m.times.some(t => typeof t !== 'number' || !Number.isFinite(t) || t < 0))
      return null
    times = m.times as number[]
  }

  return {
    version: 1,
    mime: m.mime,
    interval: m.interval,
    duration: m.duration,
    count: m.count,
    cols: m.cols,
    rows: m.rows,
    thumbWidth,
    thumbHeight,
    ...(times ? { times } : {}),
  }
}

/**
 * 解析 HTTP Content-Range 响应头中的文件总字节数
 * 例：`bytes 100-131/1048576` -> `1048576`；`bytes 0-31/*` -> `null`
 */
export function parseContentRangeTotal(contentRange: string | null): number | null {
  if (!contentRange)
    return null
  const match = /\/\s*(\d+)\s*$/.exec(contentRange.trim())
  if (!match)
    return null
  const total = Number(match[1])
  if (!Number.isSafeInteger(total) || total <= 0)
    return null
  return total
}

/**
 * 从文件末尾缓冲区（至少 16 字节）解析并校验 `115MTHB1` Footer
 */
export function parseMp4SpriteFooter(bytes: Uint8Array): Mp4SpriteFooterInfo | null {
  if (bytes.byteLength < MP4_SPRITE_FOOTER_SIZE)
    return null

  const offset = bytes.byteLength - MP4_SPRITE_FOOTER_SIZE
  if (!bytesEqual(bytes, offset, MP4_SPRITE_FOOTER_MAGIC))
    return null

  const view = new DataView(bytes.buffer, bytes.byteOffset + offset, MP4_SPRITE_FOOTER_SIZE)
  const boxSizeBig = view.getBigUint64(8, false)
  if (boxSizeBig < BigInt(MP4_SPRITE_MIN_BOX_SIZE) || boxSizeBig > BigInt(MP4_SPRITE_MAX_BOX_SIZE))
    return null

  return {
    version: 1,
    boxSize: Number(boxSizeBig),
  }
}

/**
 * 打包完整的 MP4 雪碧图 `uuid` Box（`115MTHB1` 格式）
 */
export function buildMp4SpriteBox(
  meta: Mp4EmbeddedSpriteMeta,
  imageBytes: Uint8Array,
): Uint8Array<ArrayBuffer> {
  const normalized = normalizeMeta(meta)
  if (!normalized)
    throw new TypeError('无效的 MP4 雪碧图元数据')
  if (imageBytes.byteLength === 0)
    throw new TypeError('雪碧图图片数据不能为空')

  const metaBytes = textEncoder.encode(JSON.stringify(normalized))
  const boxSize = BOX_OVERHEAD_SIZE + metaBytes.byteLength + imageBytes.byteLength
  if (boxSize > MP4_SPRITE_MAX_BOX_SIZE)
    throw new RangeError(`MP4 雪碧图 Box 体积 ${boxSize} 超过上限 ${MP4_SPRITE_MAX_BOX_SIZE}`)

  const buffer = new ArrayBuffer(boxSize)
  const out = new Uint8Array(buffer)
  const view = new DataView(buffer)

  /** Header */
  view.setUint32(0, boxSize, false)
  out[4] = 0x75
  out[5] = 0x75
  out[6] = 0x69
  out[7] = 0x64
  out.set(MP4_SPRITE_UUID, 8)

  /** Payload: metaLen + JSON + imageBytes */
  view.setUint32(MP4_SPRITE_HEADER_SIZE, metaBytes.byteLength, false)
  const metaStart = MP4_SPRITE_HEADER_SIZE + 4
  out.set(metaBytes, metaStart)
  const imageStart = metaStart + metaBytes.byteLength
  out.set(imageBytes, imageStart)

  /** Footer (16 bytes: 8B '115MTHB1' + 8B uint64be boxSize) */
  const footerStart = boxSize - MP4_SPRITE_FOOTER_SIZE
  out.set(MP4_SPRITE_FOOTER_MAGIC, footerStart)
  view.setBigUint64(footerStart + 8, BigInt(boxSize), false)

  return out
}

/**
 * 解析并校验完整的 MP4 雪碧图 `uuid` Box
 */
export function parseMp4SpriteBox(boxBytes: Uint8Array): ParsedMp4SpriteBox | null {
  if (boxBytes.byteLength < MP4_SPRITE_MIN_BOX_SIZE || boxBytes.byteLength > MP4_SPRITE_MAX_BOX_SIZE)
    return null

  const footer = parseMp4SpriteFooter(boxBytes)
  if (!footer || footer.boxSize !== boxBytes.byteLength)
    return null

  const view = new DataView(boxBytes.buffer, boxBytes.byteOffset, boxBytes.byteLength)
  const headerSize = view.getUint32(0, false)
  if (headerSize !== boxBytes.byteLength)
    return null

  /** 检查 'uuid' 四字节类型 */
  if (
    boxBytes[4] !== 0x75
    || boxBytes[5] !== 0x75
    || boxBytes[6] !== 0x69
    || boxBytes[7] !== 0x64
  ) {
    return null
  }

  if (!bytesEqual(boxBytes, 8, MP4_SPRITE_UUID))
    return null

  const payloadMetaLen = view.getUint32(MP4_SPRITE_HEADER_SIZE, false)
  const metaStart = MP4_SPRITE_HEADER_SIZE + 4
  const metaEnd = metaStart + payloadMetaLen
  const imageEnd = boxBytes.byteLength - MP4_SPRITE_FOOTER_SIZE
  if (payloadMetaLen === 0 || metaEnd >= imageEnd)
    return null

  let parsedMeta: unknown
  try {
    const jsonText = textDecoder.decode(boxBytes.subarray(metaStart, metaEnd))
    parsedMeta = JSON.parse(jsonText)
  }
  catch {
    return null
  }

  const normalized = normalizeMeta(parsedMeta)
  if (!normalized)
    return null

  return {
    meta: normalized,
    imageBytes: boxBytes.slice(metaEnd, imageEnd),
    footer,
  }
}

/**
 * 二分查找最接近目标时间点的帧索引
 */
function findNearestTimeIndex(times: number[], target: number, maxCount: number): number {
  const len = Math.min(times.length, maxCount)
  if (len <= 1)
    return 0

  if (target <= times[0]!)
    return 0
  if (target >= times[len - 1]!)
    return len - 1

  let lo = 0
  let hi = len - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const val = times[mid]!
    if (val === target)
      return mid
    if (val < target)
      lo = mid + 1
    else
      hi = mid - 1
  }

  /** lo 为首个大于 target 的下标，hi = lo - 1 为最后一个小于 target 的下标 */
  const leftDist = Math.abs(target - times[hi]!)
  const rightDist = Math.abs(times[lo]! - target)
  return leftDist <= rightDist ? hi : lo
}

/**
 * 根据播放时间计算对应的雪碧图帧索引、实际帧时间与裁剪矩形
 */
export function resolveSpriteTile(
  meta: Mp4EmbeddedSpriteMeta,
  time: number,
): { index: number, frameTime: number, crop: SpriteCropRect } {
  const clampedTime = Number.isFinite(time) ? Math.max(0, time) : 0
  const maxIndex = Math.max(0, Math.floor(meta.count) - 1)

  let index: number
  let frameTime: number
  if (meta.times && meta.times.length > 0) {
    index = findNearestTimeIndex(meta.times, clampedTime, maxIndex + 1)
    frameTime = meta.times[index] ?? index * meta.interval
  }
  else {
    const rawIndex = Math.round(clampedTime / meta.interval)
    index = Math.max(0, Math.min(maxIndex, rawIndex))
    frameTime = index * meta.interval
  }

  const cols = Math.max(1, Math.floor(meta.cols))
  const col = index % cols
  const row = Math.floor(index / cols)

  return {
    index,
    frameTime,
    crop: {
      x: col * meta.thumbWidth,
      y: row * meta.thumbHeight,
      width: meta.thumbWidth,
      height: meta.thumbHeight,
    },
  }
}
