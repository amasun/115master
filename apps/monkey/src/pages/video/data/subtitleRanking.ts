import type { Subtitle } from '@/components/XPlayer/types'
import { array, string } from '@115master/utils'
import { getAvNumber } from '@/utils/getNumber'
import { appLogger } from '@/utils/logger'

/* eslint-disable jsdoc/convert-to-jsdoc-comments */

const logger = appLogger.sub('SubtitleRanking')

export type RankedSubtitle = Subtitle & {
  similarity: number
}

interface SubtitleRank {
  durationDeltaMs: number | null
  exactAvMatch: boolean
  formatRank: number
  index: number
  identityRank: number
  languageRank: number
  similarity: number
  sourceTrustRank: number
  subtitle: Subtitle
}

/** 字幕语言优先级：简体/双语中文 > 繁体中文 > 通用中文 > 其他 */
export function getSubtitleLanguageRank(subtitle: Pick<Subtitle, 'label' | 'srclang'>): number {
  const lang = (subtitle.srclang ?? '').trim().toLowerCase()
  const label = (subtitle.label ?? '').normalize('NFKC').toLowerCase()
  const combined = `${lang} ${label}`

  if (/zh[-_]?(?:cn|hans)|chs|简体|简中|简日|双语|中英|中文字幕/.test(combined))
    return 4
  if (/zh[-_]?(?:tw|hk|hant)|cht|繁体|繁體|繁中/.test(combined))
    return 3
  if (/^zh\b|\bzh\b|中文/.test(combined))
    return 2
  return 1
}

/** 字幕格式优先级：ASS/SSA > SRT/VTT > 其他 */
export function getSubtitleFormatRank(format?: string | null): number {
  const normalized = (format ?? '').trim().toLowerCase()
  if (normalized === 'ass' || normalized === 'ssa')
    return 3
  if (normalized === 'srt' || normalized === 'vtt')
    return 2
  return 1
}

/** 字幕来源可信度：视频绑定 > AVSubtitles / 爱译网 > Thunder > 其他 */
export function getSubtitleSourceTrustRank(
  subtitle: Pick<Subtitle, 'source' | 'trustedForVideo'>,
): number {
  if (subtitle.trustedForVideo)
    return 4
  const source = (subtitle.source ?? '').trim().toLowerCase()
  if (source === 'avsubtitles' || source === '爱译网')
    return 3
  if (source === 'thunder')
    return 2
  return 1
}

function normalizeSubtitleDedupeLabel(label?: string | null): string {
  return (label ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\-_.[\]()【】]+/g, '')
}

/** 按既定排序保留高优先级字幕，去除同 id 或同特征重复项 */
export function dedupeRankedSubtitles<T extends Subtitle>(subtitles: T[]): T[] {
  const result: T[] = []
  const seenIds = new Set<string>()

  for (const item of subtitles) {
    if (item.id && seenIds.has(item.id))
      continue

    const normLabel = normalizeSubtitleDedupeLabel(item.label)
    const normFormat = (item.format ?? '').trim().toLowerCase()
    const langRank = getSubtitleLanguageRank(item)
    const rawSize = item.raw?.size

    const isDuplicate = result.some((existing) => {
      if (normalizeSubtitleDedupeLabel(existing.label) !== normLabel)
        return false
      if ((existing.format ?? '').trim().toLowerCase() !== normFormat)
        return false
      if (getSubtitleLanguageRank(existing) !== langRank)
        return false

      const durA = existing.durationMs
      const durB = item.durationMs
      const durationClose
        = (durA === undefined && durB === undefined)
          || (durA !== undefined && durB !== undefined && Math.abs(durA - durB) <= 5000)
      if (!durationClose)
        return false

      const existingSize = existing.raw?.size
      if (rawSize !== undefined && existingSize !== undefined)
        return rawSize === existingSize
      return rawSize === undefined && existingSize === undefined
    })

    if (isDuplicate)
      continue

    if (item.id)
      seenIds.add(item.id)
    result.push(item)
  }

  return result
}

function normalizeAvIdentity(value?: string | null) {
  return (value ?? '')
    .normalize('NFKC')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
}

function computeSimilarity(label: string, filename: string) {
  const normalize = (value: string) => value.normalize('NFKC').toLowerCase()
  return array.jaccardSimilarity(
    string.splitWords(normalize(label)),
    string.splitWords(normalize(filename)),
  )
}

/**
 * ================================================================================
 * 步骤1：计算字幕与当前视频的相关度
 * ================================================================================
 * 目标：让同番号字幕优先于标题相似但属于其他视频的字幕。
 * 数据源：当前视频文件名、已识别番号和全部字幕名称。
 * 操作：
 * 1) 统一番号的大小写与分隔符
 * 2) 同时计算番号命中状态和文件名相似度
 */
export function rankSubtitlesByRelevance(
  subtitles: Subtitle[],
  filename: string,
  avNumber?: string | null,
  videoDurationSeconds?: number | null,
): RankedSubtitle[] {
  logger.info('开始计算字幕相关度', {
    avNumber,
    subtitleCount: subtitles.length,
    videoDurationSeconds,
  })

  // 1.1 生成可跨连字符、下划线和空格比较的番号标识。
  const avIdentity = normalizeAvIdentity(avNumber)
  const canMatchAvNumber = avIdentity.length >= 4

  // 1.2 为每条字幕记录番号命中、相似度和原始位置。
  const videoDurationMs = Number.isFinite(videoDurationSeconds)
    ? Number(videoDurationSeconds) * 1000
    : null
  const ranks: SubtitleRank[] = subtitles.map((subtitle, index) => {
    const subtitleDurationMs = subtitle.durationMs
    const candidateAvIdentity = normalizeAvIdentity(
      subtitle.avNumber ?? getAvNumber(subtitle.label),
    )
    const exactAvMatch
      = canMatchAvNumber && candidateAvIdentity === avIdentity
    const conflict
      = canMatchAvNumber
        && candidateAvIdentity.length >= 4
        && candidateAvIdentity !== avIdentity
        && !subtitle.trustedForVideo
    return {
      durationDeltaMs:
        videoDurationMs !== null && Number.isFinite(subtitleDurationMs)
          ? Math.abs(videoDurationMs - Number(subtitleDurationMs))
          : null,
      exactAvMatch,
      formatRank: getSubtitleFormatRank(subtitle.format),
      index,
      identityRank: conflict
        ? 0
        : subtitle.trustedForVideo || exactAvMatch
          ? 2
          : 1,
      languageRank: getSubtitleLanguageRank(subtitle),
      similarity: computeSimilarity(subtitle.label, filename),
      sourceTrustRank: getSubtitleSourceTrustRank(subtitle),
      subtitle,
    }
  }).filter(rank => rank.identityRank > 0)
  logger.info('字幕相关度计算完成', {
    exactMatchCount: ranks.filter(rank => rank.exactAvMatch).length,
    rejectedConflictCount: subtitles.length - ranks.length,
    subtitleCount: ranks.length,
  })

  /*
   * ================================================================================
   * 步骤2：按相关度生成播放器字幕顺序
   * ================================================================================
   * 目标：先展示同番号字幕，再展示其他候选字幕。
   * 数据源：步骤1生成的字幕相关度。
   * 操作：
   * 1) 番号命中优先，再比较视频时长和文件名相似度
   * 2) 同分时比较来源质量分，最后保留原始顺序
   */
  logger.info('开始排序播放器字幕', {
    subtitleCount: ranks.length,
  })

  // 2.1 按番号命中、来源可信度、视频时长差、语言、格式、相似度、指纹/来源分和原始位置排序。
  ranks.sort((a, b) => {
    if (a.identityRank !== b.identityRank)
      return b.identityRank - a.identityRank
    if (a.sourceTrustRank !== b.sourceTrustRank)
      return b.sourceTrustRank - a.sourceTrustRank
    if (a.durationDeltaMs !== null && b.durationDeltaMs !== null) {
      if (a.durationDeltaMs !== b.durationDeltaMs)
        return a.durationDeltaMs - b.durationDeltaMs
    }
    else if (a.durationDeltaMs !== b.durationDeltaMs) {
      return a.durationDeltaMs === null ? 1 : -1
    }
    if (a.languageRank !== b.languageRank)
      return b.languageRank - a.languageRank
    if (a.formatRank !== b.formatRank)
      return b.formatRank - a.formatRank
    if (a.similarity !== b.similarity)
      return b.similarity - a.similarity
    if ((a.subtitle.fingerprintScore ?? 0) !== (b.subtitle.fingerprintScore ?? 0))
      return (b.subtitle.fingerprintScore ?? 0) - (a.subtitle.fingerprintScore ?? 0)
    if ((a.subtitle.sourceScore ?? 0) !== (b.subtitle.sourceScore ?? 0))
      return (b.subtitle.sourceScore ?? 0) - (a.subtitle.sourceScore ?? 0)
    return a.index - b.index
  })

  // 2.2 去重后只把播放器需要的字幕字段和相似度传给后续流程。
  const rankedSubtitles = dedupeRankedSubtitles(
    ranks.map(({ similarity, subtitle }) => ({
      ...subtitle,
      similarity,
    })),
  )
  logger.info('播放器字幕排序完成', {
    firstSubtitle: rankedSubtitles[0]?.label ?? null,
    subtitleCount: rankedSubtitles.length,
  })

  return rankedSubtitles
}
