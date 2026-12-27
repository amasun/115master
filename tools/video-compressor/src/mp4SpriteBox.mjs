import fs from 'node:fs/promises'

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

export const MP4_SPRITE_HEADER_SIZE = 24
export const MP4_SPRITE_FOOTER_SIZE = 16
export const MP4_SPRITE_VERSION = 1
export const MP4_SPRITE_MAX_BOX_SIZE = 20 * 1024 * 1024
export const MP4_SPRITE_MIN_BOX_SIZE = 48

const BOX_OVERHEAD_SIZE = MP4_SPRITE_HEADER_SIZE + 4 + MP4_SPRITE_FOOTER_SIZE
const textEncoder = new TextEncoder()
const textDecoder = new TextDecoder()

function bytesEqual(a, aOffset, b) {
  if (aOffset < 0 || aOffset + b.byteLength > a.byteLength)
    return false
  for (let i = 0; i < b.byteLength; i++) {
    if (a[aOffset + i] !== b[i])
      return false
  }
  return true
}

function isPositiveFinite(n) {
  return typeof n === 'number' && Number.isFinite(n) && n > 0
}

function normalizeMeta(raw) {
  if (!raw || typeof raw !== 'object')
    return null
  const version = raw.version ?? raw.v
  if (version !== 1)
    return null
  if (raw.mime !== 'image/webp' && raw.mime !== 'image/jpeg' && raw.mime !== 'image/png')
    return null

  const thumbWidth = raw.thumbWidth ?? raw.w
  const thumbHeight = raw.thumbHeight ?? raw.h
  if (
    !isPositiveFinite(thumbWidth)
    || !isPositiveFinite(thumbHeight)
    || !isPositiveFinite(raw.cols)
    || !isPositiveFinite(raw.rows)
    || !isPositiveFinite(raw.count)
    || !isPositiveFinite(raw.interval)
  ) {
    return null
  }
  if (typeof raw.duration !== 'number' || !Number.isFinite(raw.duration) || raw.duration < 0)
    return null
  if (raw.times !== undefined) {
    if (!Array.isArray(raw.times) || raw.times.some(t => typeof t !== 'number' || !Number.isFinite(t) || t < 0))
      return null
  }

  return {
    version: 1,
    mime: raw.mime,
    interval: raw.interval,
    duration: raw.duration,
    count: raw.count,
    cols: raw.cols,
    rows: raw.rows,
    thumbWidth,
    thumbHeight,
    ...(raw.times !== undefined ? { times: raw.times } : {}),
  }
}

export function parseMp4SpriteFooter(bytes) {
  if (bytes.byteLength < MP4_SPRITE_FOOTER_SIZE)
    return null

  const offset = bytes.byteLength - MP4_SPRITE_FOOTER_SIZE
  if (!bytesEqual(bytes, offset, MP4_SPRITE_FOOTER_MAGIC))
    return null

  const view = new DataView(bytes.buffer, bytes.byteOffset + offset, MP4_SPRITE_FOOTER_SIZE)
  const boxSizeBig = view.getBigUint64(8, false)
  if (boxSizeBig < BigInt(MP4_SPRITE_MIN_BOX_SIZE) || boxSizeBig > BigInt(MP4_SPRITE_MAX_BOX_SIZE))
    return null

  return { version: 1, boxSize: Number(boxSizeBig) }
}

export function buildMp4SpriteBox(meta, imageBytes) {
  const normalized = normalizeMeta(meta)
  if (!normalized)
    throw new TypeError('无效的 MP4 雪碧图元数据')
  if (!imageBytes || imageBytes.byteLength === 0)
    throw new TypeError('雪碧图图片数据不能为空')

  const metaBytes = textEncoder.encode(JSON.stringify(normalized))
  const boxSize = BOX_OVERHEAD_SIZE + metaBytes.byteLength + imageBytes.byteLength
  if (boxSize > MP4_SPRITE_MAX_BOX_SIZE)
    throw new RangeError(`MP4 雪碧图 Box 体积 ${boxSize} 超过上限 ${MP4_SPRITE_MAX_BOX_SIZE}`)

  const buffer = new ArrayBuffer(boxSize)
  const out = new Uint8Array(buffer)
  const view = new DataView(buffer)

  view.setUint32(0, boxSize, false)
  out[4] = 0x75
  out[5] = 0x75
  out[6] = 0x69
  out[7] = 0x64
  out.set(MP4_SPRITE_UUID, 8)

  view.setUint32(MP4_SPRITE_HEADER_SIZE, metaBytes.byteLength, false)
  const metaStart = MP4_SPRITE_HEADER_SIZE + 4
  out.set(metaBytes, metaStart)
  const imageStart = metaStart + metaBytes.byteLength
  out.set(imageBytes, imageStart)

  const footerStart = boxSize - MP4_SPRITE_FOOTER_SIZE
  out.set(MP4_SPRITE_FOOTER_MAGIC, footerStart)
  view.setBigUint64(footerStart + 8, BigInt(boxSize), false)

  return out
}

export function parseMp4SpriteBox(boxBytes) {
  if (boxBytes.byteLength < MP4_SPRITE_MIN_BOX_SIZE || boxBytes.byteLength > MP4_SPRITE_MAX_BOX_SIZE)
    return null

  const footer = parseMp4SpriteFooter(boxBytes)
  if (!footer || footer.boxSize !== boxBytes.byteLength)
    return null

  const view = new DataView(boxBytes.buffer, boxBytes.byteOffset, boxBytes.byteLength)
  if (view.getUint32(0, false) !== boxBytes.byteLength)
    return null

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

  let parsedMeta
  try {
    parsedMeta = JSON.parse(textDecoder.decode(boxBytes.subarray(metaStart, metaEnd)))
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
 * 检测本地 MP4 文件末尾是否包含合法的内嵌雪碧图 Box
 */
export async function inspectMp4SpriteFile(filePath) {
  const fh = await fs.open(filePath, 'r')
  try {
    const stat = await fh.stat()
    if (stat.size < MP4_SPRITE_MIN_BOX_SIZE)
      return null

    const tail = new Uint8Array(MP4_SPRITE_FOOTER_SIZE)
    await fh.read(tail, 0, MP4_SPRITE_FOOTER_SIZE, stat.size - MP4_SPRITE_FOOTER_SIZE)
    const footer = parseMp4SpriteFooter(tail)
    if (!footer || footer.boxSize > stat.size)
      return null

    const boxBuf = new Uint8Array(footer.boxSize)
    await fh.read(boxBuf, 0, footer.boxSize, stat.size - footer.boxSize)
    const parsed = parseMp4SpriteBox(boxBuf)
    if (!parsed)
      return null

    return {
      fileSize: stat.size,
      boxOffset: stat.size - footer.boxSize,
      boxSize: footer.boxSize,
      meta: parsed.meta,
      imageSize: parsed.imageBytes.byteLength,
    }
  }
  finally {
    await fh.close()
  }
}

/**
 * 无损移除 MP4 文件末尾的内嵌雪碧图 Box，还原原始文件体积
 */
export async function stripMp4SpriteFromFile(filePath) {
  const info = await inspectMp4SpriteFile(filePath)
  if (!info)
    return { stripped: false, removedBytes: 0 }

  await fs.truncate(filePath, info.boxOffset)
  return {
    stripped: true,
    removedBytes: info.boxSize,
    newSize: info.boxOffset,
  }
}

/**
 * 将雪碧图 uuid Box 追加到 MP4 文件末尾（0.1s 内完成，不改写原文件索引）。
 * 默认 replace=true：若末尾已存在旧雪碧图 Box，先截断再写入，保证幂等不叠加。
 */
export async function appendMp4SpriteToFile(filePath, meta, imageBytes, options = {}) {
  const { replace = true } = options
  const box = buildMp4SpriteBox(meta, imageBytes)

  if (replace) {
    await stripMp4SpriteFromFile(filePath)
  }

  const fh = await fs.open(filePath, 'a+')
  try {
    const stat = await fh.stat()
    await fh.write(box, 0, box.byteLength, stat.size)
    return {
      fileSize: stat.size + box.byteLength,
      boxOffset: stat.size,
      boxSize: box.byteLength,
      meta,
      imageSize: imageBytes.byteLength,
    }
  }
  finally {
    await fh.close()
  }
}
