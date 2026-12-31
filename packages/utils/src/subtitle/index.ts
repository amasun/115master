function detectUtf16WithoutBom(bytes: Uint8Array): 'utf-16le' | 'utf-16be' | null {
  const sampleLen = Math.min(bytes.length, 256)
  if (sampleLen < 4)
    return null

  let evenNulls = 0
  let oddNulls = 0
  let evenCount = 0
  let oddCount = 0

  for (let i = 0; i < sampleLen; i++) {
    if (i % 2 === 0) {
      evenCount += 1
      if (bytes[i] === 0)
        evenNulls += 1
    }
    else {
      oddCount += 1
      if (bytes[i] === 0)
        oddNulls += 1
    }
  }

  const evenRatio = evenNulls / evenCount
  const oddRatio = oddNulls / oddCount
  if (oddRatio >= 0.2 && evenRatio < 0.05)
    return 'utf-16le'
  if (evenRatio >= 0.2 && oddRatio < 0.05)
    return 'utf-16be'
  return null
}

function tryDecode(bytes: Uint8Array, encoding: string, fatal: boolean): string | null {
  try {
    return new TextDecoder(encoding, { fatal }).decode(bytes)
  }
  catch {
    return null
  }
}

/**
 * 自动识别字幕字节编码并解码为文本（支持 UTF-8 / UTF-16 / GB18030(GBK) / Big5）
 */
export function decodeSubtitleBytes(bytes: Uint8Array): string {
  if (bytes.byteLength === 0)
    return ''

  let decoded: string | null = null
  if (bytes.length >= 3 && bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) {
    decoded = tryDecode(bytes, 'utf-8', false)
  }
  else if (bytes.length >= 2 && bytes[0] === 0xFF && bytes[1] === 0xFE) {
    decoded = tryDecode(bytes, 'utf-16le', false)
  }
  else if (bytes.length >= 2 && bytes[0] === 0xFE && bytes[1] === 0xFF) {
    decoded = tryDecode(bytes, 'utf-16be', false)
  }
  else {
    const utf16 = detectUtf16WithoutBom(bytes)
    if (utf16) {
      decoded = tryDecode(bytes, utf16, false)
    }
    else {
      for (const encoding of ['utf-8', 'gb18030', 'big5']) {
        decoded = tryDecode(bytes, encoding, true)
        if (decoded !== null)
          break
      }
      decoded ??= tryDecode(bytes, 'gb18030', false) ?? tryDecode(bytes, 'utf-8', false) ?? ''
    }
  }

  return (decoded ?? '').replace(/^\uFEFF/, '')
}

/**
 * 自动识别字幕 Blob 编码并解码为文本
 */
export async function decodeSubtitleBlob(blob: Blob): Promise<string> {
  if (typeof blob.arrayBuffer === 'function') {
    const bytes = new Uint8Array(await blob.arrayBuffer())
    return decodeSubtitleBytes(bytes)
  }
  return (await blob.text()).replace(/^\uFEFF/, '')
}

/**
 * 将 SRT 格式转换为 VTT 格式
 */
export function srtToVtt(srt: string): string {
  let vtt = 'WEBVTT\n\n'

  /** 1.1 统一 Windows、Unix 和旧 Mac 换行，避免时间码行末残留 \r */
  const normalizedSrt = srt.replace(/\r\n?/g, '\n')
  const blocks = normalizedSrt.split(/\n\s*\n/)

  blocks.forEach((block) => {
    if (!block.trim())
      return

    const lines = block.trim().split('\n')
    if (lines.length < 2)
      return

    /** 部分 SRT 不带序号，需遍历查找时间码行 */
    let timeCodeIndex = 0
    for (let i = 0; i < lines.length; i++) {
      if (
        lines[i].match(
          /^\d{2}:\d{2}:\d{2}[,.]\d{3}\s*-->\s*\d{2}:\d{2}:\d{2}[,.]\d{3}$/,
        )
      ) {
        timeCodeIndex = i
        break
      }
    }

    // 找不到时间码则是空块或格式损坏，跳过
    if (
      timeCodeIndex === 0
      && !lines[0].match(
        /^\d{2}:\d{2}:\d{2}[,.]\d{3}\s*-->\s*\d{2}:\d{2}:\d{2}[,.]\d{3}$/,
      )
    ) {
      return
    }

    const vttTimecode = lines[timeCodeIndex].replace(/,/g, '.')
    const text = lines.slice(timeCodeIndex + 1).join('\n')

    if (text.trim()) {
      vtt += `${vttTimecode}\n${text}\n\n`
    }
  })

  return vtt
}

function formatAssTimestamp(raw: string): string | null {
  const match = raw.trim().match(/^(\d{1,2}):(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?$/)
  if (!match)
    return null
  const [, h, m, s, frac = '0'] = match
  const ms = frac.length === 2 ? `${frac}0` : frac.padEnd(3, '0').slice(0, 3)
  return `${h.padStart(2, '0')}:${m.padStart(2, '0')}:${s.padStart(2, '0')}.${ms}`
}

function cleanAssText(raw: string): string {
  return raw
    .replace(/\{[^}]*\}/g, '')
    .replace(/\\n/gi, '\n')
    .replace(/\\h/g, ' ')
    .trim()
}

/**
 * 将 ASS / SSA 格式转换为 WebVTT 格式
 */
export function assToVtt(ass: string): string {
  const lines = ass.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n')
  let inEvents = false
  let hasEventsSection = false
  let formatColumns: string[] | null = null
  const fallbackColumns = ['Layer', 'Start', 'End', 'Style', 'Name', 'MarginL', 'MarginR', 'MarginV', 'Effect', 'Text']
  const cues: string[] = []

  for (const line of lines) {
    const trimmed = line.trim()
    if (/^\[Events\]$/i.test(trimmed)) {
      inEvents = true
      hasEventsSection = true
      continue
    }
    if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
      inEvents = false
      continue
    }
    if (hasEventsSection && !inEvents)
      continue

    if (/^Format:/i.test(trimmed)) {
      formatColumns = trimmed
        .slice(7)
        .split(',')
        .map(col => col.trim().toLowerCase())
      continue
    }

    if (!/^Dialogue:/i.test(trimmed))
      continue

    const columns = formatColumns ?? fallbackColumns.map(col => col.toLowerCase())
    const startIdx = columns.indexOf('start')
    const endIdx = columns.indexOf('end')
    const textIdx = columns.indexOf('text')
    if (startIdx < 0 || endIdx < 0 || textIdx < 0)
      continue

    const payload = trimmed.slice(9).trimStart()
    const parts: string[] = []
    let cursor = 0
    for (let i = 0; i < textIdx; i++) {
      const comma = payload.indexOf(',', cursor)
      if (comma < 0)
        break
      parts.push(payload.slice(cursor, comma).trim())
      cursor = comma + 1
    }
    if (parts.length < textIdx)
      continue
    parts.push(payload.slice(cursor))

    const startTime = formatAssTimestamp(parts[startIdx] ?? '')
    const endTime = formatAssTimestamp(parts[endIdx] ?? '')
    const text = cleanAssText(parts[textIdx] ?? '')
    if (!startTime || !endTime || !text)
      continue

    cues.push(`${startTime} --> ${endTime}\n${text}`)
  }

  return cues.length > 0 ? `WEBVTT\n\n${cues.join('\n\n')}\n\n` : 'WEBVTT\n\n'
}
