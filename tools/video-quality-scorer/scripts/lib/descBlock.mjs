/**
 * 115 文件备注中的 `[115M:VIDEO:v1]...[/115M]` 视频元数据块读写（与 115master 影视库同格式）。
 * - 只改动本块里的 q / qAt / updatedAt 三行，块内其它键、`[115M:MARKERS:v1]` 打点块与用户手写文字原样保留
 * - 备注总长超过上限时放弃写入（truncated），绝不截断或破坏既有内容
 */
export const VIDEO_META_START = '[115M:VIDEO:v1]'
export const VIDEO_META_END = '[/115M]'
export const MAX_DESC_LENGTH = 2000

const OWNED_KEYS = new Set(['q', 'qAt', 'updatedAt'])

/** 已知键（长键在前），与 115master `videoMeta.ts` 保持一致 */
const KNOWN_KEY_REGEX = /(skipIntro|skipOutro|updatedAt|origGB|encAt|flipX|flipY|codec|rate|keep|vmaf|rot|res|enc|qAt|br|q)=/g

/** 解析块体键值对：兼容换行、`;` 分隔与 115 吞掉换行后的粘连格式 */
export function parsePairs(body) {
  const matches = Array.from(body.matchAll(KNOWN_KEY_REGEX), m => ({
    key: m[1],
    start: m.index ?? 0,
    valueStart: (m.index ?? 0) + m[0].length,
  }))
  return matches.map((item, i) => {
    const end = i + 1 < matches.length ? matches[i + 1].start : body.length
    return [item.key, body.slice(item.valueStart, end).replace(/^[\s;]+|[\s;]+$/g, '')]
  })
}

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
  for (const [key, value] of parsePairs(desc.slice(block.bodyStart, block.bodyEnd))) {
    if (key === 'q' && value !== '' && Number.isFinite(Number(value)))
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
  const keptPairs = []
  if (block) {
    for (const [key, value] of parsePairs(original.slice(block.bodyStart, block.bodyEnd))) {
      if (OWNED_KEYS.has(key) || value === '')
        continue
      keptPairs.push(`${key}=${value}`)
    }
  }

  // 115 会吞掉备注换行，块内统一用 `;` 分隔
  const pairs = [
    ...keptPairs,
    `q=${score}`,
    ...(qAt ? [`qAt=${qAt}`] : []),
    `updatedAt=${Math.floor(now)}`,
  ]
  const newBlock = `${VIDEO_META_START}${pairs.join(';')}${VIDEO_META_END}`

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
