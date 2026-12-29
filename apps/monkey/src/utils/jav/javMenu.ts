import type { JavInfo } from './jav'
import dayjs from 'dayjs'
import { resolveScrapeLocale } from '@/i18n'
import { cleanActorName } from '@/utils/actressNameMatcher'
import { appLogger } from '@/utils/logger'
import { GMRequest } from '@/utils/request/gmRequest'
import { Jav, JAV_SOURCE } from './jav'

const logger = appLogger.sub('JavMenu')

function toAbsUrl(raw: string | null | undefined, baseUrl: string): string | undefined {
  const trimmed = raw?.trim()
  if (!trimmed)
    return undefined
  try {
    return new URL(trimmed, baseUrl).href
  }
  catch {
    return undefined
  }
}

function resolveJavMenuLocaleSegment(): 'zh' | 'en' | 'ja' {
  const locale = resolveScrapeLocale()
  if (locale === 'en')
    return 'en'
  if (locale === 'ja')
    return 'ja'
  return 'zh'
}

/** JavMenu 番号资料源（收录 XXX-AV 等无码与有码番号）。 */
export class JavMenu extends Jav {
  source = JAV_SOURCE.JAVMENU
  baseUrl = 'https://javmenu.com'
  detailUrl = ''
  searchUrl = ''
  request = new GMRequest({
    redirect: 'follow',
    timeout: 10000,
  })

  private rows = new Map<string, Element>()
  private requestedCode = ''

  async getInfoByAvNumber(avNumber: string): Promise<JavInfo | undefined> {
    const code = avNumber.trim().toUpperCase()
    const lang = resolveJavMenuLocaleSegment()
    this.requestedCode = code
    this.detailUrl = `${this.baseUrl}/${lang}/${encodeURIComponent(code)}`
    this.searchUrl = `${this.baseUrl}/${lang}/search?wd=${encodeURIComponent(code)}`

    logger.info('开始请求 JavMenu 番号资料', avNumber)
    const response = await this.request.get(this.detailUrl, {
      headers: {
        Referer: `${this.baseUrl}/`,
      },
    })

    if (response.status === 404) {
      logger.info('JavMenu 番号资料未找到', avNumber)
      throw new Jav.NotFound()
    }
    if (response.status !== 200 && response.status !== 302) {
      logger.warn('JavMenu 响应异常', avNumber, response.status)
      throw new Jav.PageError()
    }

    const html = await response.text()
    const info = await this.parseInfo(html)
    if (!info?.avNumber && !info?.title) {
      throw new Jav.NotFound()
    }
    return info
  }

  async parseInfoBefore(dom: Document): Promise<Document> {
    this.rows.clear()
    const cardBody = dom.querySelector('.card-body')
    if (!cardBody && !dom.querySelector('h1')) {
      throw new Jav.NotFound()
    }

    cardBody?.querySelectorAll('div.d-flex').forEach((row) => {
      const labelEl = row.querySelector('span')
      const key = labelEl?.textContent?.replace(/[:：\s]+/g, '').trim()
      if (key)
        this.rows.set(key, row)
    })

    return dom
  }

  parseAvNumber(dom: Document): JavInfo['avNumber'] {
    const canonicalHref = dom.querySelector('link[rel="canonical"]')?.getAttribute('href')?.trim()
    if (canonicalHref) {
      const slug = canonicalHref.split('/').filter(Boolean).pop()?.trim()
      if (slug && /^[A-Z0-9]+-[A-Z0-9-]+$/i.test(slug))
        return slug.toUpperCase()
    }
    const ogTitle = dom.querySelector('meta[property="og:title"]')?.getAttribute('content')?.trim()
    const matched = ogTitle?.match(/^([A-Z0-9]+-[A-Z0-9-]+)/i)?.[1]
    if (matched)
      return matched.toUpperCase()
    return this.requestedCode || undefined
  }

  parseTitle(dom: Document): JavInfo['title'] {
    const raw = dom.querySelector('h1')?.textContent?.replace(/\s+/g, ' ').trim()
    if (!raw)
      return undefined
    const avNumber = this.parseAvNumber(dom)
    let cleaned = raw
      .replace(/\s*(?:免费AV在线看|免費AV線上看|Free AV Online|無料AVオンライン視聴)\s*$/i, '')
      .trim()
    if (avNumber) {
      const escaped = avNumber.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      cleaned = cleaned.replace(new RegExp(`^${escaped}\\s*[—–\\-:：]?\\s*`, 'i'), '').trim()
    }
    return cleaned || raw
  }

  parseDate(): JavInfo['date'] {
    const raw = this.getRowValueText(['发佈于', '發布於', '發佈於', '発売日', 'Release', 'Releasedate'])
    const matched = raw?.match(/\d{4}-\d{1,2}-\d{1,2}|\d{4}\/\d{1,2}\/\d{1,2}/)?.[0]
    if (!matched)
      return undefined
    const ts = dayjs(matched).valueOf()
    return Number.isFinite(ts) ? ts : undefined
  }

  parseDuration(): JavInfo['duration'] {
    const raw = this.getRowValueText(['时长', '時長', '収録時間', 'Duration'])
    const matched = raw?.match(/(\d+)/)?.[1]
    if (!matched)
      return undefined
    const minutes = Number(matched)
    return Number.isFinite(minutes) && minutes > 0 ? minutes : undefined
  }

  parseDirector(): JavInfo['director'] {
    return this.getRowLinks(['导演', '導演', '監督', 'Director'])
  }

  parseActor(dom: Document): JavInfo['actors'] {
    const anchors = Array.from(dom.querySelectorAll('.card-body a.actress'))
    if (anchors.length === 0)
      return undefined
    const actors = anchors
      .map((anchor) => {
        const name = cleanActorName(anchor.textContent ?? '')
        if (!name)
          return null
        return {
          name,
          url: toAbsUrl(anchor.getAttribute('href'), this.baseUrl),
          sex: 1 as const,
        }
      })
      .filter((item): item is NonNullable<typeof item> => item !== null)
    return actors.length > 0 ? actors : undefined
  }

  parseStudio(): JavInfo['studio'] {
    return this.getRowLinks(['制作商', '製作商', 'メーカー', 'Maker', 'Studio'])
  }

  parsePublisher(): JavInfo['publisher'] {
    return this.getRowLinks(['发行商', '發行商', 'レーベル', 'Publisher', 'Label'])
  }

  parseCover(dom: Document): JavInfo['cover'] {
    const rawUrl = dom.querySelector('meta[property="og:image"]')?.getAttribute('content')?.trim()
    if (!rawUrl || /logo/i.test(rawUrl))
      return undefined
    const absUrl = toAbsUrl(rawUrl, this.baseUrl)
    if (!absUrl)
      return undefined
    return {
      url: absUrl,
      referer: `${this.baseUrl}/`,
    }
  }

  parseCoverSingle(): JavInfo['coverSingle'] {
    return undefined
  }

  parsePreview(): JavInfo['preview'] {
    return undefined
  }

  parseSeries(): JavInfo['series'] {
    return this.getRowLinks(['系列', 'シリーズ', 'Series'])
  }

  parseCategory(dom: Document): JavInfo['category'] {
    const anchors = Array.from(dom.querySelectorAll('.card-body a.genre'))
    if (anchors.length === 0)
      return undefined
    const items = anchors
      .map((anchor) => {
        const name = anchor.textContent?.replace(/\s+/g, ' ').trim()
        if (!name)
          return null
        return {
          name,
          url: toAbsUrl(anchor.getAttribute('href'), this.baseUrl),
        }
      })
      .filter((item): item is NonNullable<typeof item> => item !== null)
    return items.length > 0 ? items : undefined
  }

  private getRow(keys: string[]): Element | undefined {
    for (const key of keys) {
      const normalized = key.replace(/[:：\s]+/g, '')
      const found = this.rows.get(normalized)
      if (found)
        return found
    }
    return undefined
  }

  private getRowValueText(keys: string[]): string | undefined {
    const row = this.getRow(keys)
    if (!row)
      return undefined
    const spans = Array.from(row.children).slice(1)
    const text = spans.map(el => el.textContent).join(' ').replace(/\s+/g, ' ').trim()
    return text || undefined
  }

  private getRowLinks(keys: string[]): Array<{ name: string, url?: string }> | undefined {
    const row = this.getRow(keys)
    if (!row)
      return undefined
    const items = Array.from(row.querySelectorAll('a'))
      .map((anchor) => {
        const name = anchor.textContent?.replace(/\s+/g, ' ').trim()
        if (!name)
          return null
        return {
          name,
          url: toAbsUrl(anchor.getAttribute('href'), this.baseUrl),
        }
      })
      .filter((item): item is NonNullable<typeof item> => item !== null)
    return items.length > 0 ? items : undefined
  }
}
