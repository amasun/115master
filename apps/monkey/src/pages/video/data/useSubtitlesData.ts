import type { ProcessedSubtitle } from '@115master/subtitle-source'
import type { Subtitle } from '@/components/XPlayer/types'
import { FetchRequest } from '@115master/shared'
import { subtitleSource } from '@115master/subtitle-source'
import { string } from '@115master/utils'
import { useAsyncState } from '@vueuse/core'
import { shallowRef } from 'vue'
import { subtitleCache } from '@/utils/cache/subtitleCache'
import { subtitlePreference } from '@/utils/cache/subtitlePreference'
import { drive115 } from '@/utils/drive115Instance'
import { getAvNumber } from '@/utils/getNumber'
import { appLogger } from '@/utils/logger'
import { buildCinemaSearchQueries, parseCinemaTitle } from '@/utils/mediaIndex/cinemaTitleParser'
import { GMRequestInstance } from '@/utils/request/gmRequest'
import { rankSubtitlesByRelevance } from './subtitleRanking'

/* eslint-disable jsdoc/convert-to-jsdoc-comments */

const fetchRequest = new FetchRequest()
const logger = appLogger.sub('SubtitlesData')

const subtitlecat = new subtitleSource.SubtitleCat({
  request: GMRequestInstance,
  extractAvNumber: getAvNumber,
})

const subtitlecatCinema = new subtitleSource.SubtitleCat({
  request: GMRequestInstance,
})

const thunder = new subtitleSource.Thunder({
  request: GMRequestInstance,
  extractAvNumber: getAvNumber,
})

const avsubtitles = new subtitleSource.AvSubtitles({
  request: GMRequestInstance,
  extractAvNumber: getAvNumber,
})

const aiyi = new subtitleSource.Aiyi({
  request: GMRequestInstance,
  extractAvNumber: getAvNumber,
})

/** 字幕数据 */
export function useDataSubtitles() {
  const currentId = shallowRef<string>()
  const currentFilename = shallowRef('')
  const currentKeyword = shallowRef('')
  const currentDurationSeconds = shallowRef<number | undefined>()
  const currentIsCinema = shallowRef(false)
  const isSearching = shallowRef(false)

  const toSubtitle = (
    subtitle: ProcessedSubtitle,
    source = subtitle.source ?? 'Subtitle Cat',
  ): Subtitle => ({
    id: subtitle.id,
    label: subtitle.title,
    srclang: subtitle.targetLanguage,
    source,
    raw: subtitle.raw,
    format: subtitle.format,
    kind: 'subtitles' as const,
    avNumber: subtitle.avNumber,
    sourceScore: subtitle.comment * 100 + Math.log10(subtitle.downloads + 1),
  })

  const getCached = async (
    source: string,
    keyword: string,
    fetcher: () => Promise<ProcessedSubtitle[]>,
  ): Promise<Subtitle[]> => {
    /*
     * ================================================================================
     * 步骤1：读取外部字幕来源
     * ================================================================================
     * 目标：按来源隔离缓存，避免同一番号在多个站点互相覆盖。
     * 数据源：来源名、标准番号和来源客户端。
     * 操作：
     * 1) 优先读取七天缓存
     * 2) 联网成功后缓存完整可播放字幕
     */
    logger.info('开始读取外部字幕来源', source, keyword)

    // 1.1 缓存键包含来源名，保留各站独立结果。
    const key = `${source}:${keyword}`
    const cached = await subtitleCache.getCache(key, 'zh-CN')
    if (cached) {
      const result = cached.map(subtitle => toSubtitle(subtitle, source))
      logger.info('外部字幕来源读取完成，命中缓存', source, result.length)
      return result
    }

    // 1.2 只缓存已经下载并能交给播放器的结果。
    const subtitles = await fetcher()
    if (subtitles.length > 0)
      await subtitleCache.addCache(key, 'zh-CN', subtitles.map(subtitle => ({ ...subtitle })))
    const result = subtitles.map(subtitle => toSubtitle(subtitle, source))
    logger.info('外部字幕来源读取完成', source, result.length)
    return result
  }

  const buildNonAvQueries = (filename: string, cinemaTitle?: string): string[] => {
    const queries: string[] = []
    const seen = new Set<string>()
    const push = (value?: string) => {
      const trimmed = value?.trim()
      if (!trimmed)
        return
      const key = trimmed.toLowerCase()
      if (seen.has(key))
        return
      seen.add(key)
      queries.push(trimmed)
    }

    if (filename) {
      const parsed = parseCinemaTitle(filename)
      const parsedQueries = buildCinemaSearchQueries(parsed)
      if (parsed.season !== undefined && parsed.episode !== undefined && parsedQueries[0]) {
        const seTag = `S${String(parsed.season).padStart(2, '0')}E${String(parsed.episode).padStart(2, '0')}`
        push(`${parsedQueries[0]} ${seTag}`)
      }
      for (const item of parsedQueries) {
        push(item)
      }
    }
    push(cinemaTitle)
    return queries
  }

  /** 通过 subtitleCat 获取字幕（院线模式走纯片名客户端，避免误触发番号匹配） */
  const getFromSubtitlecat = async (
    keyword: string,
    fallbackQueries: string[] = [],
    isCinema = false,
  ): Promise<Subtitle[]> => {
    if (!isCinema && keyword) {
      return getCached(
        'Subtitle Cat',
        keyword,
        () => subtitlecat.fetchSubtitle(keyword, 'zh-CN'),
      )
    }

    const queries = isCinema ? (fallbackQueries.length ? fallbackQueries : (keyword ? [keyword] : [])) : fallbackQueries
    for (const query of queries.slice(0, 2)) {
      const items = await getCached(
        isCinema ? 'Subtitle Cat (Cinema)' : 'Subtitle Cat',
        query,
        () => (isCinema ? subtitlecatCinema : subtitlecat).fetchSubtitle(query, 'zh-CN'),
      ).catch(() => [])
      if (items.length > 0)
        return items.map(item => (isCinema ? { ...item, source: 'Subtitle Cat', avNumber: undefined } : item))
    }
    return []
  }

  /** 通过 AVSubtitles 获取精确番号字幕。 */
  const getFromAvSubtitles = async (keyword: string): Promise<Subtitle[]> => {
    if (!keyword)
      return []
    return getCached(
      'AVSubtitles',
      keyword,
      () => avsubtitles.fetchSubtitle(keyword, 'zh-CN'),
    )
  }

  /** 通过爱译网获取精确番号字幕。 */
  const getFromAiyi = async (keyword: string): Promise<Subtitle[]> => {
    if (!keyword)
      return []
    return getCached(
      '爱译网',
      keyword,
      () => aiyi.fetchSubtitle(keyword, 'zh-CN'),
    )
  }

  /** 通过迅雷获取字幕（文件名未命中时自动回退标准番号或院线片名检索） */
  const getFromThunder = async (
    filename: string,
    keyword?: string,
    fallbackQueries: string[] = [],
    isCinema = false,
  ): Promise<Subtitle[]> => {
    if (!filename && !keyword && fallbackQueries.length === 0) {
      return []
    }
    let res = filename ? await thunder.fetchSubtitle(filename) : []
    if (!isCinema && res.length === 0 && keyword && keyword !== filename) {
      res = await thunder.fetchSubtitle(keyword)
    }
    if (res.length === 0 && (isCinema || !keyword)) {
      for (const query of fallbackQueries.slice(0, 2)) {
        res = await thunder.fetchSubtitle(query).catch(() => [])
        if (res.length > 0)
          break
      }
    }
    const subtitles = res.map(subtitle => ({
      id: subtitle.id,
      label: string.removeFileExtension(subtitle.title),
      srclang: 'zh-CN',
      source: 'Thunder',
      raw: subtitle.raw,
      format: subtitle.format,
      kind: 'subtitles' as const,
      durationMs: subtitle.durationMs,
      sourceScore: subtitle.score,
      fingerprintScore: subtitle.fingerprintScore,
      avNumber: isCinema ? undefined : subtitle.avNumber,
    } satisfies Subtitle))
    return subtitles
  }

  /** 通过 115 获取字幕 */
  const getFrom115 = async (pickcode: string): Promise<Subtitle[]> => {
    const res = await drive115.file.getMoviesSubtitle({
      pickcode,
    })
    const results = await Promise.allSettled(
      res.data.list.map(async (subtitle) => {
        const url = new URL(subtitle.url)
        url.protocol = 'https://'
        const res = await fetchRequest.get(url.href)
        const blob = await res.blob()
        return {
          id: subtitle.sid,
          url: url.href,
          raw: blob,
          label: `${string.removeFileExtension(subtitle.title)}`,
          source: subtitle.file_id ? 'Upload' : 'Built-in',
          srclang: subtitle.language || 'zh-CN',
          format: subtitle.type,
          kind: 'subtitles' as const,
          trustedForVideo: true,
        } satisfies Subtitle
      }),
    )
    return results
      .filter(result => result.status === 'fulfilled')
      .map(result => (result as PromiseFulfilledResult<Subtitle>).value)
  }

  /** 字幕数据 */
  const subtitles = useAsyncState<Subtitle[]>(
    async (
      pickcode: string,
      filename: string,
      keyword: string,
      videoDurationSeconds?: number,
      options?: { isCinema?: boolean, cinemaTitle?: string },
    ): Promise<Subtitle[]> => {
      const isCinema = Boolean(options?.isCinema)
      const effectiveKeyword = isCinema ? '' : keyword
      currentId.value = pickcode
      currentFilename.value = filename
      currentKeyword.value = effectiveKeyword
      currentDurationSeconds.value = videoDurationSeconds
      currentIsCinema.value = isCinema
      const preference = await subtitlePreference.getPreference(pickcode)
      if (currentId.value !== pickcode) {
        return []
      }
      const cinemaQueries = (isCinema || !effectiveKeyword)
        ? buildNonAvQueries(filename, options?.cinemaTitle)
        : []
      /** 并行获取所有来源的字幕（院线影视与 AV 番号源严格隔离） */
      const tasks: Promise<Subtitle[]>[] = [
        getFromSubtitlecat(effectiveKeyword, cinemaQueries, isCinema),
        getFromThunder(filename, effectiveKeyword, cinemaQueries, isCinema),
        getFrom115(pickcode),
      ]
      if (!isCinema && effectiveKeyword) {
        tasks.push(
          getFromAvSubtitles(effectiveKeyword),
          getFromAiyi(effectiveKeyword),
        )
      }
      const results = await Promise.allSettled(tasks)

      if (currentId.value !== pickcode) {
        return []
      }

      const subtitles = results
        .filter(result => result.status === 'fulfilled')
        .map(result => (result as PromiseFulfilledResult<Subtitle[]>).value)
        .flat()
      const rankedSubtitles = rankSubtitlesByRelevance(
        subtitles,
        filename,
        effectiveKeyword,
        videoDurationSeconds,
      )

      return rankedSubtitles
        .map(subtitle => ({
          ...subtitle,
          default: preference ? preference.id === subtitle.id : false,
        }))
    },
    [],
    {
      immediate: false,
    },
  )

  /** 手动搜索外部字幕并合并到当前列表 */
  const searchSubtitles = async (rawQuery: string): Promise<void> => {
    const query = rawQuery.trim()
    const pickcode = currentId.value
    if (!query || !pickcode || isSearching.value) {
      return
    }

    isSearching.value = true
    try {
      const isCinema = currentIsCinema.value
      const avCode = isCinema ? undefined : (getAvNumber(query) ?? undefined)
      const tasks: Promise<Subtitle[]>[] = [
        getFromThunder(query, avCode, isCinema ? [query] : [], isCinema),
        getFromSubtitlecat(avCode || query, isCinema ? [query] : [], isCinema),
      ]
      if (!isCinema && avCode) {
        tasks.push(getFromAvSubtitles(avCode), getFromAiyi(avCode))
      }

      const settled = await Promise.allSettled(tasks)
      if (currentId.value !== pickcode) {
        return
      }

      const fetched = settled
        .filter((item): item is PromiseFulfilledResult<Subtitle[]> => item.status === 'fulfilled')
        .flatMap(item => item.value)

      if (fetched.length === 0) {
        return
      }

      const merged = [...subtitles.state.value, ...fetched]
      const ranked = rankSubtitlesByRelevance(
        merged,
        currentFilename.value || query,
        isCinema ? undefined : (avCode || currentKeyword.value || undefined),
        currentDurationSeconds.value,
      )
      const preference = await subtitlePreference.getPreference(pickcode)
      subtitles.state.value = ranked.map(item => ({
        ...item,
        default: preference ? preference.id === item.id : item.default,
      }))
    }
    finally {
      isSearching.value = false
    }
  }

  const clear = () => {
    subtitles.execute(0, '', '', '')
    currentId.value = undefined
    currentFilename.value = ''
    currentKeyword.value = ''
    currentDurationSeconds.value = undefined
    currentIsCinema.value = false
  }

  return {
    ...subtitles,
    isSearching,
    searchSubtitles,
    clear,
  }
}
