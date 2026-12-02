import type { CacheValue } from '@115master/shared'
import type { LibraryEntry } from './types'
import { CacheCore } from '@115master/shared'
import { STORE_NAME } from '@/utils/cache/const'
import { isSameAvNumber, normalizeAvNumber } from '@/utils/jav/jav'
import { isMgStageAvNumber } from '@/utils/jav/mgStage'
import { appLogger } from '@/utils/logger'
import { GMRequest } from '@/utils/request/gmRequest'
import { userSettings } from '@/utils/userSettings'
import { resolveTmdbApiBase } from './cinemaScraper'

const logger = appLogger.sub('MediaComments')
const gm = new GMRequest({
  redirect: 'follow',
  timeout: 9000,
})

const COMMENTS_STORE_NAME = 'media_comments_v1'
const COMMENTS_TTL_MS = 7 * 24 * 60 * 60 * 1000
const EMPTY_COMMENTS_TTL_MS = 60 * 60 * 1000
const COMMENT_REQUEST_TIMEOUT_MS = 9000
const CF_CHALLENGE_REGEX
  = /cf-chl-widget|challenge-platform|正在进行安全验证|verify you are human|just a moment/i

export type MediaCommentSource
  = | 'JavDB'
    | 'JavLibrary'
    | 'MGStage'
    | 'FANZA'
    | 'Douban'
    | 'TMDB'

export type MediaCommentSortBy = 'smart' | 'likes' | 'date' | 'rating'

export interface MediaCommentItem {
  id: string
  source: MediaCommentSource
  author?: string
  rating?: number
  title?: string
  content: string
  date?: string
  likes?: number
  sourceUrl?: string
}

export interface MediaCommentSourceStatus {
  source: MediaCommentSource
  status: 'ok' | 'empty' | 'unreachable' | 'skipped'
  count: number
  sourceUrl?: string
  error?: string
}

export interface MediaCommentsBundle {
  mediaKey: string
  items: MediaCommentItem[]
  sources: MediaCommentSourceStatus[]
  fetchedAt: number
}

class MediaCommentsCache extends CacheCore<MediaCommentsBundle> {
  constructor() {
    super({
      name: STORE_NAME,
      storeName: COMMENTS_STORE_NAME,
      enableQuotaManagement: false,
      logger: appLogger.sub('MediaCommentsCache'),
    })
  }
}

export const mediaCommentsCache = new MediaCommentsCache()

function parseDom(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html')
}

function isChallengeHtml(html: string): boolean {
  return CF_CHALLENGE_REGEX.test(html)
}

function cleanText(raw?: string | null): string {
  return raw?.replace(/\s+/g, ' ').trim() ?? ''
}

function cleanMultilineText(raw?: string | null): string {
  if (!raw)
    return ''
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function cleanBbCode(raw: string): string {
  return cleanMultilineText(
    raw
      .replace(/\[quote[^\]]*\][\s\S]*?\[\/quote\]/gi, '')
      .replace(/\[\/?(?:[bisu]|url|img|color|size|spoiler)[^\]]*\]/gi, ''),
  )
}

function extractInteger(raw?: string | null): number | undefined {
  if (!raw)
    return undefined
  const match = raw.match(/\d+/)
  if (!match)
    return undefined
  const val = Number(match[0])
  return Number.isFinite(val) ? val : undefined
}

function clampRating(val: number | undefined): number | undefined {
  if (val === undefined || !Number.isFinite(val) || val <= 0)
    return undefined
  return Math.min(5, Math.max(0.5, Math.round(val * 10) / 10))
}

function extractDateText(raw?: string | null): string | undefined {
  const text = cleanText(raw)
  if (!text)
    return undefined
  const match = text.match(/(\d{4}[-/.]\d{1,2}[-/.]\d{1,2})/)
  if (match)
    return match[1]!.replace(/[/.]/g, '-')
  return text.length <= 24 ? text : undefined
}

function toAbsoluteUrl(raw: string | null | undefined, baseUrl: string): string | undefined {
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

function normalizeContentFingerprint(content: string): string {
  return content
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, '')
    .slice(0, 120)
}

function hasCjk(text: string): boolean {
  return /[\u4E00-\u9FFF\u3040-\u30FF]/.test(text)
}

/** 解析 JavDB 评论页/详情页评论列表 */
export function parseJavDbReviewsHtml(html: string, sourceUrl: string): MediaCommentItem[] {
  const dom = parseDom(html)
  const nodes = Array.from(dom.querySelectorAll('.review-items .review-item, .review-item'))
  const items: MediaCommentItem[] = []

  nodes.forEach((node, index) => {
    const contentEl = node.querySelector('.content, .review-content, p')
    const content = cleanMultilineText(contentEl?.textContent)
    if (!content)
      return

    const author = cleanText(node.querySelector('.review-title strong, .author, .user-name, a[href*="/users/"]')?.textContent) || undefined
    const date = extractDateText(node.querySelector('.time, .date, time, .review-title .has-text-grey')?.textContent)

    let rating: number | undefined
    const starIcons = node.querySelectorAll('.score-stars .icon-star, .score-stars .fa-star, .rating-stars .is-active')
    if (starIcons.length > 0) {
      rating = clampRating(starIcons.length)
    }
    else {
      const scoreText = cleanText(node.querySelector('.score, .rating')?.textContent)
      const numMatch = scoreText.match(/(\d(?:\.\d)?)/)
      if (numMatch)
        rating = clampRating(Number(numMatch[1]))
    }

    const likes = extractInteger(node.querySelector('.likes-count, .like-button, .button.is-small, [data-likes]')?.textContent)
    const link = toAbsoluteUrl(node.querySelector('a[href*="/reviews/"]')?.getAttribute('href'), sourceUrl) ?? sourceUrl

    items.push({
      id: `javdb-${index}-${content.slice(0, 16)}`,
      source: 'JavDB',
      author,
      rating,
      content,
      date,
      likes,
      sourceUrl: link,
    })
  })

  return items
}

/** 解析 JavLibrary 评论与影评列表 */
export function parseJavLibraryCommentsHtml(html: string, sourceUrl: string): MediaCommentItem[] {
  const dom = parseDom(html)
  const nodes = Array.from(dom.querySelectorAll('#video_reviews .comment, #video_comments .comment'))
  const items: MediaCommentItem[] = []

  nodes.forEach((node, index) => {
    const rawText
      = node.querySelector('.t')?.textContent
        || node.querySelector('.text')?.textContent
        || node.querySelector('textarea.hidden')?.textContent
        || ''
    const content = cleanBbCode(rawText)
    if (!content)
      return

    const author = cleanText(node.querySelector('.userid a, .userid, .username a, .username')?.textContent) || undefined
    const date = extractDateText(node.querySelector('.date, .time')?.textContent)
    const likes = extractInteger(node.querySelector('.score, .likes, .upvotes')?.textContent)

    items.push({
      id: `javlibrary-${index}-${content.slice(0, 16)}`,
      source: 'JavLibrary',
      author,
      content,
      date,
      likes,
      sourceUrl,
    })
  })

  return items
}

/** 解析 MGStage 商品详情页用户评价 */
export function parseMgStageReviewsHtml(html: string, sourceUrl: string): MediaCommentItem[] {
  const dom = parseDom(html)
  const nodes = Array.from(dom.querySelectorAll('#user_review .review_box, .user_review_list li, .review_list .review_item'))
  const items: MediaCommentItem[] = []

  nodes.forEach((node, index) => {
    const content = cleanMultilineText(
      node.querySelector('.review_text, .comment, .review_body, p')?.textContent,
    )
    if (!content)
      return

    const title = cleanText(node.querySelector('.review_title, h4, h3')?.textContent) || undefined
    const author = cleanText(node.querySelector('.reviewer, .user_name, .name')?.textContent) || undefined
    const date = extractDateText(node.querySelector('.review_date, .date, time')?.textContent)

    let rating: number | undefined
    const starEl = node.querySelector('[class*="star_"], [class*="rating_"]')
    const starMatch = starEl?.className.match(/(?:star|rating)_(\d+)/)
    if (starMatch) {
      const rawScore = Number(starMatch[1])
      rating = clampRating(rawScore > 5 ? rawScore / 10 : rawScore)
    }
    else {
      const activeStars = node.querySelectorAll('.star.on, .star.active, .icon-star.on').length
      if (activeStars > 0)
        rating = clampRating(activeStars)
    }

    items.push({
      id: `mgstage-${index}-${content.slice(0, 16)}`,
      source: 'MGStage',
      author,
      rating,
      title,
      content,
      date,
      sourceUrl,
    })
  })

  return items
}

/** 解析 FANZA / DMM 作品用户评论 */
export function parseFanzaReviewsHtml(html: string, sourceUrl: string): MediaCommentItem[] {
  const dom = parseDom(html)
  const nodes = Array.from(dom.querySelectorAll('.d-review__list__item, .review__item, [class*="reviewList"] li'))
  const items: MediaCommentItem[] = []

  nodes.forEach((node, index) => {
    const content = cleanMultilineText(
      node.querySelector('.d-review__unit__comment, .review__text, .d-review__comment, p')?.textContent,
    )
    if (!content)
      return

    const title = cleanText(node.querySelector('.d-review__unit__title, .review__title, h4')?.textContent) || undefined
    const author = cleanText(node.querySelector('.d-review__unit__user, .review__author, .d-review__author')?.textContent) || undefined
    const date = extractDateText(node.querySelector('.d-review__unit__postdate, .review__date, time')?.textContent)

    let rating: number | undefined
    const starEl = node.querySelector('[class*="d-rating-"], [class*="star-"]')
    const starMatch = starEl?.className.match(/(?:d-rating-|star-)(\d+)/)
    if (starMatch) {
      const rawScore = Number(starMatch[1])
      rating = clampRating(rawScore > 5 ? rawScore / 10 : rawScore)
    }

    const likes = extractInteger(node.querySelector('.d-review__unit__helpful, .helpful-count')?.textContent)

    items.push({
      id: `fanza-${index}-${content.slice(0, 16)}`,
      source: 'FANZA',
      author,
      rating,
      title,
      content,
      date,
      likes,
      sourceUrl,
    })
  })

  return items
}

/** 解析豆瓣短评页面 HTML */
export function parseDoubanCommentsHtml(html: string, sourceUrl: string): MediaCommentItem[] {
  const dom = parseDom(html)
  const nodes = Array.from(dom.querySelectorAll('#comments .comment-item, .comment-item'))
  const items: MediaCommentItem[] = []

  nodes.forEach((node, index) => {
    const content = cleanMultilineText(node.querySelector('.comment-content .short, .short')?.textContent)
    if (!content)
      return

    const author = cleanText(node.querySelector('.comment-info a')?.textContent) || undefined
    const date = extractDateText(node.querySelector('.comment-time')?.getAttribute('title') || node.querySelector('.comment-time')?.textContent)
    const likes = extractInteger(node.querySelector('.comment-vote .votes, .votes')?.textContent)

    let rating: number | undefined
    const ratingClass = node.querySelector('.rating')?.className ?? ''
    const starMatch = ratingClass.match(/allstar(\d{2})/)
    if (starMatch)
      rating = clampRating(Number(starMatch[1]) / 10)

    items.push({
      id: `douban-${index}-${content.slice(0, 16)}`,
      source: 'Douban',
      author,
      rating,
      content,
      date,
      likes,
      sourceUrl,
    })
  })

  return items
}

interface TmdbReviewPayload {
  results?: Array<{
    id?: string
    author?: string
    author_details?: {
      name?: string
      username?: string
      rating?: number | null
    }
    content?: string
    created_at?: string
    url?: string
  }>
}

/** 解析 TMDB /reviews JSON 响应 */
export function parseTmdbReviewsJson(payload: unknown): MediaCommentItem[] {
  if (!payload || typeof payload !== 'object')
    return []
  const data = payload as TmdbReviewPayload
  if (!Array.isArray(data.results))
    return []

  const items: MediaCommentItem[] = []
  data.results.forEach((row, index) => {
    const content = cleanMultilineText(row.content)
    if (!content)
      return
    const rawRating = row.author_details?.rating
    const rating = typeof rawRating === 'number' && rawRating > 0
      ? clampRating(rawRating / 2)
      : undefined
    const author = cleanText(row.author_details?.name || row.author_details?.username || row.author) || undefined
    const date = extractDateText(row.created_at)

    items.push({
      id: `tmdb-${row.id || index}`,
      source: 'TMDB',
      author,
      rating,
      content,
      date,
      sourceUrl: row.url,
    })
  })
  return items
}

function scoreCommentForSmartSort(item: MediaCommentItem): number {
  let score = 0
  if (hasCjk(item.content))
    score += 100
  if (item.likes && item.likes > 0)
    score += Math.min(80, Math.log2(item.likes + 1) * 14)
  if (item.rating && item.rating > 0)
    score += 15
  if (item.content.length >= 24)
    score += 10
  if (item.date)
    score += 5
  return score
}

/** 合并去重并按指定维度排序多源评论 */
export function mergeAndSortComments(
  items: MediaCommentItem[],
  sortBy: MediaCommentSortBy = 'smart',
): MediaCommentItem[] {
  const deduped: MediaCommentItem[] = []
  const seen = new Set<string>()

  for (const item of items) {
    const content = cleanMultilineText(item.content)
    if (!content)
      continue
    const fp = normalizeContentFingerprint(content)
    if (!fp || seen.has(fp))
      continue
    seen.add(fp)
    deduped.push({ ...item, content })
  }

  return deduped.sort((a, b) => {
    if (sortBy === 'likes') {
      const diff = (b.likes ?? 0) - (a.likes ?? 0)
      if (diff !== 0)
        return diff
    }
    else if (sortBy === 'date') {
      const diff = (b.date ?? '').localeCompare(a.date ?? '')
      if (diff !== 0)
        return diff
    }
    else if (sortBy === 'rating') {
      const diff = (b.rating ?? 0) - (a.rating ?? 0)
      if (diff !== 0)
        return diff
    }
    else {
      const diff = scoreCommentForSmartSort(b) - scoreCommentForSmartSort(a)
      if (diff !== 0)
        return diff
    }
    return (b.likes ?? 0) - (a.likes ?? 0) || (b.date ?? '').localeCompare(a.date ?? '')
  })
}

async function safeFetchText(
  url: string,
  options?: { headers?: Record<string, string>, params?: Record<string, string>, signal?: AbortSignal },
): Promise<{ ok: true, text: string, finalUrl: string } | { ok: false, error: string }> {
  if (options?.signal?.aborted)
    return { ok: false, error: '请求已取消' }
  try {
    const res = await gm.get(url, {
      params: options?.params,
      headers: options?.headers,
      timeout: COMMENT_REQUEST_TIMEOUT_MS,
      ...(options?.signal ? { signal: options.signal } : {}),
    })
    if (options?.signal?.aborted)
      return { ok: false, error: '请求已取消' }
    if (res.status === 403 || res.status === 429 || res.status === 503) {
      return { ok: false, error: `HTTP ${res.status}` }
    }
    if (res.status !== 200 && res.status !== 302) {
      return { ok: false, error: `HTTP ${res.status}` }
    }
    const text = await res.text()
    if (isChallengeHtml(text)) {
      return { ok: false, error: '触发站点安全验证' }
    }
    return { ok: true, text, finalUrl: res.url || url }
  }
  catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : '请求失败' }
  }
}

interface SourceFetchOutcome {
  source: MediaCommentSource
  status: 'ok' | 'empty' | 'unreachable' | 'skipped'
  items: MediaCommentItem[]
  sourceUrl?: string
  error?: string
}

async function fetchJavDbComments(entry: LibraryEntry, avNumber: string, signal?: AbortSignal): Promise<SourceFetchOutcome> {
  const baseUrl = 'https://javdb.com'
  let detailUrl = entry.meta?.source === 'JavDB' ? entry.meta.detailUrl : undefined

  if (!detailUrl) {
    const searchUrl = `${baseUrl}/search?q=${encodeURIComponent(avNumber)}`
    const searchRes = await safeFetchText(searchUrl, { headers: { Referer: `${baseUrl}/` }, signal })
    if (signal?.aborted)
      return { source: 'JavDB', status: 'skipped', items: [] }
    if (!searchRes.ok) {
      return { source: 'JavDB', status: 'unreachable', items: [], sourceUrl: searchUrl, error: searchRes.error }
    }
    const dom = parseDom(searchRes.text)
    const exactItem = Array.from(dom.querySelectorAll('.movie-list .item')).find((item) => {
      const code = item.querySelector('.video-title strong, .uid, [data-number]')?.textContent?.trim()
      return isSameAvNumber(avNumber, code)
    })
    const href = exactItem?.querySelector('a[href]')?.getAttribute('href')
    detailUrl = toAbsoluteUrl(href, baseUrl)
  }

  if (!detailUrl) {
    return { source: 'JavDB', status: 'empty', items: [] }
  }

  const normalizedDetail = detailUrl.replace(/\/+$/, '')
  const reviewsUrl = `${normalizedDetail}/reviews/lastest`
  const reviewsRes = await safeFetchText(reviewsUrl, { headers: { Referer: detailUrl }, signal })
  if (signal?.aborted)
    return { source: 'JavDB', status: 'skipped', items: [] }
  if (reviewsRes.ok) {
    const parsed = parseJavDbReviewsHtml(reviewsRes.text, reviewsUrl)
    if (parsed.length > 0) {
      return { source: 'JavDB', status: 'ok', items: parsed, sourceUrl: reviewsUrl }
    }
  }

  const detailRes = await safeFetchText(detailUrl, { headers: { Referer: `${baseUrl}/` }, signal })
  if (signal?.aborted)
    return { source: 'JavDB', status: 'skipped', items: [] }
  if (!detailRes.ok) {
    return { source: 'JavDB', status: 'unreachable', items: [], sourceUrl: detailUrl, error: detailRes.error }
  }
  const fallbackParsed = parseJavDbReviewsHtml(detailRes.text, detailUrl)
  return {
    source: 'JavDB',
    status: fallbackParsed.length > 0 ? 'ok' : 'empty',
    items: fallbackParsed,
    sourceUrl: detailUrl,
  }
}

async function fetchJavLibraryComments(entry: LibraryEntry, avNumber: string, signal?: AbortSignal): Promise<SourceFetchOutcome> {
  const baseUrl = 'https://www.javlibrary.com/cn/'
  let detailUrl = entry.meta?.source === 'JavLibrary' ? entry.meta.detailUrl : undefined

  if (!detailUrl) {
    const searchUrl = `${baseUrl}vl_searchbyid.php?keyword=${encodeURIComponent(avNumber)}`
    const searchRes = await safeFetchText(searchUrl, { headers: { Referer: baseUrl }, signal })
    if (signal?.aborted)
      return { source: 'JavLibrary', status: 'skipped', items: [] }
    if (!searchRes.ok) {
      return { source: 'JavLibrary', status: 'unreachable', items: [], sourceUrl: searchUrl, error: searchRes.error }
    }
    const directItems = parseJavLibraryCommentsHtml(searchRes.text, searchRes.finalUrl)
    if (directItems.length > 0) {
      return { source: 'JavLibrary', status: 'ok', items: directItems, sourceUrl: searchRes.finalUrl }
    }

    const dom = parseDom(searchRes.text)
    if (dom.querySelector('#video_reviews, #video_comments')) {
      return { source: 'JavLibrary', status: 'empty', items: [], sourceUrl: searchRes.finalUrl }
    }

    const matchedLink = Array.from(dom.querySelectorAll('.videos .video a[href]')).find((a) => {
      const idText = a.querySelector('.id')?.textContent?.trim()
      return isSameAvNumber(avNumber, idText)
    })
    detailUrl = toAbsoluteUrl(matchedLink?.getAttribute('href'), searchRes.finalUrl)
  }

  if (!detailUrl) {
    return { source: 'JavLibrary', status: 'empty', items: [] }
  }

  const detailRes = await safeFetchText(detailUrl, { headers: { Referer: baseUrl }, signal })
  if (signal?.aborted)
    return { source: 'JavLibrary', status: 'skipped', items: [] }
  if (!detailRes.ok) {
    return { source: 'JavLibrary', status: 'unreachable', items: [], sourceUrl: detailUrl, error: detailRes.error }
  }
  const items = parseJavLibraryCommentsHtml(detailRes.text, detailUrl)
  return {
    source: 'JavLibrary',
    status: items.length > 0 ? 'ok' : 'empty',
    items,
    sourceUrl: detailUrl,
  }
}

async function fetchMgStageComments(entry: LibraryEntry, avNumber: string, signal?: AbortSignal): Promise<SourceFetchOutcome> {
  const shouldFetch = entry.meta?.source === 'MGStage' || isMgStageAvNumber(avNumber)
  if (!shouldFetch) {
    return { source: 'MGStage', status: 'skipped', items: [] }
  }

  const code = avNumber.trim().toUpperCase()
  const detailUrl = entry.meta?.source === 'MGStage' && entry.meta.detailUrl
    ? entry.meta.detailUrl
    : `https://www.mgstage.com/product/product_detail/${encodeURIComponent(code)}/`
  const res = await safeFetchText(detailUrl, {
    headers: {
      Cookie: 'adc=1',
      Referer: 'https://www.mgstage.com/',
    },
    signal,
  })
  if (signal?.aborted)
    return { source: 'MGStage', status: 'skipped', items: [] }
  if (!res.ok) {
    return { source: 'MGStage', status: 'unreachable', items: [], sourceUrl: detailUrl, error: res.error }
  }
  const items = parseMgStageReviewsHtml(res.text, detailUrl)
  return {
    source: 'MGStage',
    status: items.length > 0 ? 'ok' : 'empty',
    items,
    sourceUrl: detailUrl,
  }
}

async function fetchFanzaComments(entry: LibraryEntry, signal?: AbortSignal): Promise<SourceFetchOutcome> {
  const detailUrl = entry.meta?.detailUrl
  const isFanzaMeta = entry.meta?.source === 'FANZA' || Boolean(detailUrl?.includes('dmm.co.jp'))
  if (!isFanzaMeta || (!userSettings.value.enableFanzaSource && entry.meta?.source !== 'FANZA') || !detailUrl) {
    return { source: 'FANZA', status: 'skipped', items: [] }
  }

  const res = await safeFetchText(detailUrl, {
    headers: {
      Cookie: 'age_check_done=1',
      Referer: 'https://www.dmm.co.jp/',
    },
    signal,
  })
  if (signal?.aborted)
    return { source: 'FANZA', status: 'skipped', items: [] }
  if (!res.ok) {
    return { source: 'FANZA', status: 'unreachable', items: [], sourceUrl: detailUrl, error: res.error }
  }
  const items = parseFanzaReviewsHtml(res.text, detailUrl)
  return {
    source: 'FANZA',
    status: items.length > 0 ? 'ok' : 'empty',
    items,
    sourceUrl: detailUrl,
  }
}

async function fetchDoubanComments(entry: LibraryEntry, signal?: AbortSignal): Promise<SourceFetchOutcome> {
  let subjectId = entry.meta?.detailUrl?.match(/movie\.douban\.com\/subject\/(\d+)/)?.[1]
  const title = entry.meta?.title || entry.meta?.originalTitle || ''

  if (!subjectId && title) {
    if (signal?.aborted)
      return { source: 'Douban', status: 'skipped', items: [] }
    try {
      const suggestRes = await gm.get('https://movie.douban.com/j/subject_suggest', {
        params: { q: title },
        headers: { Referer: 'https://movie.douban.com/' },
        timeout: COMMENT_REQUEST_TIMEOUT_MS,
        ...(signal ? { signal } : {}),
      })
      if (signal?.aborted)
        return { source: 'Douban', status: 'skipped', items: [] }
      if (suggestRes.status === 200) {
        const list = await suggestRes.json() as Array<{ id?: string, year?: string }>
        if (Array.isArray(list) && list.length > 0) {
          const year = entry.meta?.year
          const matched = (year ? list.find(item => Number(item.year) === year) : undefined) ?? list[0]
          subjectId = matched?.id
        }
      }
      else if (suggestRes.status === 403 || suggestRes.status === 429) {
        return { source: 'Douban', status: 'unreachable', items: [], error: `HTTP ${suggestRes.status}` }
      }
    }
    catch (error) {
      if (signal?.aborted)
        return { source: 'Douban', status: 'skipped', items: [] }
      return {
        source: 'Douban',
        status: 'unreachable',
        items: [],
        error: error instanceof Error ? error.message : '搜索失败',
      }
    }
  }

  if (!subjectId) {
    return { source: 'Douban', status: 'empty', items: [] }
  }

  const commentsUrl = `https://movie.douban.com/subject/${subjectId}/comments?status=P&sort=new_score`
  const commentsRes = await safeFetchText(commentsUrl, {
    headers: { Referer: `https://movie.douban.com/subject/${subjectId}/` },
    signal,
  })
  if (signal?.aborted)
    return { source: 'Douban', status: 'skipped', items: [] }
  if (commentsRes.ok) {
    const items = parseDoubanCommentsHtml(commentsRes.text, commentsUrl)
    if (items.length > 0) {
      return { source: 'Douban', status: 'ok', items, sourceUrl: commentsUrl }
    }
  }

  // 短评页面受限时回退 subject_abstract 中的精选短评
  try {
    const absRes = await gm.get('https://movie.douban.com/j/subject_abstract', {
      params: { subject_id: subjectId },
      headers: {
        Referer: 'https://movie.douban.com/',
        Accept: 'application/json, text/plain, */*',
      },
      timeout: COMMENT_REQUEST_TIMEOUT_MS,
      ...(signal ? { signal } : {}),
    })
    if (signal?.aborted)
      return { source: 'Douban', status: 'skipped', items: [] }
    if (absRes.status === 200) {
      const absJson = await absRes.json() as {
        subject?: { short_comment?: { content?: string, author?: string } }
      }
      const short = absJson.subject?.short_comment
      const content = cleanMultilineText(short?.content)
      if (content) {
        return {
          source: 'Douban',
          status: 'ok',
          items: [{
            id: `douban-short-${subjectId}`,
            source: 'Douban',
            author: cleanText(short?.author) || undefined,
            content,
            sourceUrl: commentsUrl,
          }],
          sourceUrl: commentsUrl,
        }
      }
    }
  }
  catch {
    // 忽略兜底失败
  }

  if (!commentsRes.ok) {
    return { source: 'Douban', status: 'unreachable', items: [], sourceUrl: commentsUrl, error: commentsRes.error }
  }
  return { source: 'Douban', status: 'empty', items: [], sourceUrl: commentsUrl }
}

async function fetchTmdbComments(entry: LibraryEntry, signal?: AbortSignal): Promise<SourceFetchOutcome> {
  const apiKey = userSettings.value.tmdbApiKey.trim()
  const apiBase = resolveTmdbApiBase(userSettings.value.tmdbProxyUrl)
  const isBearer = apiKey.length > 40 || apiKey.startsWith('eyJ')
  const authHeaders: Record<string, string> = {
    Accept: 'application/json',
    ...(isBearer ? { Authorization: `Bearer ${apiKey}` } : {}),
  }
  const authParams: Record<string, string> = apiKey && !isBearer ? { api_key: apiKey } : {}

  let mediaType: 'movie' | 'tv' = entry.kind === 'tv' ? 'tv' : 'movie'
  let tmdbId = ''
  const urlMatch = entry.meta?.detailUrl?.match(/themoviedb\.org\/(movie|tv)\/(\d+)/)
  if (urlMatch) {
    mediaType = urlMatch[1] as 'movie' | 'tv'
    tmdbId = urlMatch[2]!
  }

  if (!tmdbId) {
    const query = entry.meta?.title || entry.meta?.originalTitle || ''
    if (!query)
      return { source: 'TMDB', status: 'empty', items: [] }
    if (signal?.aborted)
      return { source: 'TMDB', status: 'skipped', items: [] }
    try {
      const searchRes = await gm.get(`${apiBase}/search/${mediaType}`, {
        params: {
          ...authParams,
          query,
          language: 'zh-CN',
          include_adult: 'false',
          ...(entry.meta?.year ? { [mediaType === 'tv' ? 'first_air_date_year' : 'year']: String(entry.meta.year) } : {}),
        },
        headers: authHeaders,
        timeout: COMMENT_REQUEST_TIMEOUT_MS,
        ...(signal ? { signal } : {}),
      })
      if (signal?.aborted)
        return { source: 'TMDB', status: 'skipped', items: [] }
      if (searchRes.status !== 200) {
        return { source: 'TMDB', status: 'unreachable', items: [], error: `HTTP ${searchRes.status}` }
      }
      const data = await searchRes.json() as { results?: Array<{ id?: number }> }
      const firstId = data.results?.[0]?.id
      if (firstId)
        tmdbId = String(firstId)
    }
    catch (error) {
      if (signal?.aborted)
        return { source: 'TMDB', status: 'skipped', items: [] }
      return {
        source: 'TMDB',
        status: 'unreachable',
        items: [],
        error: error instanceof Error ? error.message : '搜索失败',
      }
    }
  }

  if (!tmdbId) {
    return { source: 'TMDB', status: 'empty', items: [] }
  }

  const sourceUrl = `https://www.themoviedb.org/${mediaType}/${tmdbId}/reviews`
  const collected: MediaCommentItem[] = []
  try {
    const zhRes = await gm.get(`${apiBase}/${mediaType}/${tmdbId}/reviews`, {
      params: { ...authParams, language: 'zh-CN', page: '1' },
      headers: authHeaders,
      timeout: COMMENT_REQUEST_TIMEOUT_MS,
      ...(signal ? { signal } : {}),
    })
    if (signal?.aborted)
      return { source: 'TMDB', status: 'skipped', items: [] }
    if (zhRes.status !== 200) {
      return { source: 'TMDB', status: 'unreachable', items: [], sourceUrl, error: `HTTP ${zhRes.status}` }
    }
    collected.push(...parseTmdbReviewsJson(await zhRes.json()))

    if (collected.length < 3 && !signal?.aborted) {
      const enRes = await gm.get(`${apiBase}/${mediaType}/${tmdbId}/reviews`, {
        params: { ...authParams, page: '1' },
        headers: authHeaders,
        timeout: COMMENT_REQUEST_TIMEOUT_MS,
        ...(signal ? { signal } : {}),
      })
      if (signal?.aborted)
        return { source: 'TMDB', status: 'skipped', items: [] }
      if (enRes.status === 200) {
        collected.push(...parseTmdbReviewsJson(await enRes.json()))
      }
    }
  }
  catch (error) {
    if (signal?.aborted)
      return { source: 'TMDB', status: 'skipped', items: [] }
    return {
      source: 'TMDB',
      status: 'unreachable',
      items: [],
      sourceUrl,
      error: error instanceof Error ? error.message : '请求失败',
    }
  }

  const deduped = mergeAndSortComments(collected, 'smart')
  return {
    source: 'TMDB',
    status: deduped.length > 0 ? 'ok' : 'empty',
    items: deduped,
    sourceUrl,
  }
}

/** 从缓存读取或并发从可达资源站拉取影片多源评论 */
export async function fetchMediaComments(
  entry: LibraryEntry,
  options?: { forceRefresh?: boolean, signal?: AbortSignal },
): Promise<MediaCommentsBundle> {
  const signal = options?.signal
  if (signal?.aborted) {
    return { mediaKey: entry.mediaKey, items: [], sources: [], fetchedAt: Date.now() }
  }

  if (!options?.forceRefresh) {
    try {
      const cached = await mediaCommentsCache.storage.getItem<CacheValue<MediaCommentsBundle>>(entry.mediaKey)
      if (signal?.aborted)
        return { mediaKey: entry.mediaKey, items: [], sources: [], fetchedAt: Date.now() }
      if (cached?.value) {
        const age = Date.now() - cached.value.fetchedAt
        const ttl = cached.value.items.length > 0 ? COMMENTS_TTL_MS : EMPTY_COMMENTS_TTL_MS
        if (age < ttl) {
          return cached.value
        }
      }
    }
    catch (error) {
      logger.warn('读取评论缓存失败', error)
    }
  }

  const tasks: Array<Promise<SourceFetchOutcome>> = []
  if (entry.kind === 'jav') {
    const avNumber = normalizeAvNumber(entry.externalId || entry.meta?.externalId || '')
    if (avNumber) {
      tasks.push(
        fetchJavDbComments(entry, avNumber, signal),
        fetchJavLibraryComments(entry, avNumber, signal),
        fetchMgStageComments(entry, avNumber, signal),
        fetchFanzaComments(entry, signal),
      )
    }
  }
  else if (entry.kind === 'movie' || entry.kind === 'tv') {
    tasks.push(
      fetchDoubanComments(entry, signal),
      fetchTmdbComments(entry, signal),
    )
  }

  const settled = await Promise.allSettled(tasks)
  if (signal?.aborted) {
    return { mediaKey: entry.mediaKey, items: [], sources: [], fetchedAt: Date.now() }
  }

  const allItems: MediaCommentItem[] = []
  const sources: MediaCommentSourceStatus[] = []

  for (const result of settled) {
    if (result.status === 'fulfilled') {
      const outcome = result.value
      if (outcome.status === 'skipped')
        continue
      allItems.push(...outcome.items)
      sources.push({
        source: outcome.source,
        status: outcome.status,
        count: outcome.items.length,
        sourceUrl: outcome.sourceUrl,
        error: outcome.error,
      })
    }
  }

  const bundle: MediaCommentsBundle = {
    mediaKey: entry.mediaKey,
    items: mergeAndSortComments(allItems, 'smart'),
    sources,
    fetchedAt: Date.now(),
  }

  try {
    await mediaCommentsCache.set(entry.mediaKey, bundle)
  }
  catch (error) {
    logger.warn('写入评论缓存失败', error)
  }

  return bundle
}
