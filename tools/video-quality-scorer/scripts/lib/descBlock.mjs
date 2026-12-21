/**
 * 115 文件备注中的 `[115M:VIDEO:v1]...[/115M]` 视频元数据块读写（与 115master 影视库同格式）。
 * - 只改动本块里的 q / qAt / updatedAt 三行，块内其它键、`[115M:MARKERS:v1]` 打点块与用户手写文字原样保留
 * - 备注总长超过上限时放弃写入（truncated），绝不截断或破坏既有内容
 */
export const VIDEO_META_START = '[115M:VIDEO:v1]'
export const VIDEO_META_END = '[/115M]'
export const MAX_DESC_LENGTH = 2000

const OWNED_KEYS = new Set(['q', 'qAt', 'updatedAt'])

function findBlock(desc) {
  const start = desc.indexOf(VIDEO_META_START)
  if (start < 0)
    return null
  const end = desc.indexOf(VIDEO_META_END, start + VIDEO_META_START.length)
  if (end < 0)
    return null
  return { start, end: end + VIDEO_META_END.length, bodyStart: start + VIDEO_META_START.length, bodyEnd: end }
}

/** 读取备注里已有的画质分（无则返回 null） */
export function readQualityFromDesc(desc) {
  const block = desc ? findBlock(desc) : null
  if (!block)
    return null
  let q = null
  let qAt = null
  for (const raw of desc.slice(block.bodyStart, block.bodyEnd).split(/\r?\n/)) {
    const line = raw.trim()
    const eq = line.indexOf('=')
    if (eq <= 0)
      continue
    const key = line.slice(0, eq).trim()
    const value = line.slice(eq + 1).trim()
    if (key === 'q' && Number.isFinite(Number(value)))
      q = Math.round(Number(value))
    else if (key === 'qAt')
      qAt = value
  }
  return q === null ? null : { q, qAt }
}

/** 把画质分无损合并进既有备注，返回新备注文本 */
export function mergeQualityIntoDesc(existingDesc, { q, qAt, now = Date.now(), maxLength = MAX_DESC_LENGTH }) {
  const original = existingDesc ?? ''
  const score = Math.round(Number(q))
  if (!Number.isFinite(score) || score < 1 || score > 100)
    throw new Error(`invalid quality score: ${q}`)

  const block = findBlock(original)
  const keptLines = []
  if (block) {
    for (const raw of original.slice(block.bodyStart, block.bodyEnd).split(/\r?\n/)) {
      const line = raw.trim()
      if (!line)
        continue
      const eq = line.indexOf('=')
      const key = eq > 0 ? line.slice(0, eq).trim() : ''
      if (OWNED_KEYS.has(key))
        continue
      keptLines.push(line)
    }
  }

  const lines = [
    VIDEO_META_START,
    ...keptLines,
    `q=${score}`,
    ...(qAt ? [`qAt=${qAt}`] : []),
    `updatedAt=${Math.floor(now)}`,
    VIDEO_META_END,
  ]
  const newBlock = lines.join('\n')

  let next
  if (block) {
    next = original.slice(0, block.start) + newBlock + original.slice(block.end)
  }
  else {
    const base = original.replace(/\s+$/, '')
    next = base ? `${base}\n\n${newBlock}` : newBlock
  }

  if (next.length > maxLength)
    return { desc: original, truncated: true }
  return { desc: next, truncated: false }
}
