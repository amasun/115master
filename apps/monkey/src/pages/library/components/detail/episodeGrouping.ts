import type { LibraryFileItem } from '@/utils/mediaIndex/types'
import { parseCinemaTitle } from '@/utils/mediaIndex/cinemaTitleParser'

export interface ParsedEpisodeFile {
  file: LibraryFileItem
  season?: number
  episode?: number
  label: string
}

export interface EpisodeSeasonGroup {
  key: string
  season: number | null
  label: string
  items: ParsedEpisodeFile[]
}

const FALLBACK_EPISODE_RE = /(?:^|[\s._-])(?:E|EP|第)\s*0*(\d{1,3})(?:[集话話]|(?=$|[\s._-]))/i
const TRAILING_NUMBER_RE = /(?:^|[\s._-])0*(\d{1,3})(?=\.[^.]+$)/

function parseFallbackEpisode(fileName: string): number | undefined {
  const normalized = fileName.normalize('NFKC')
  const match = normalized.match(FALLBACK_EPISODE_RE)
  if (match) {
    const n = Number(match[1])
    return Number.isFinite(n) && n > 0 ? n : undefined
  }
  const trailing = normalized.match(TRAILING_NUMBER_RE)
  if (trailing) {
    const n = Number(trailing[1])
    // 排除年份如 2024
    if (Number.isFinite(n) && n > 0 && n < 1000)
      return n
  }
  return undefined
}

function formatEpisodeBadge(
  season: number | undefined,
  episode: number | undefined,
  hasMultipleSeasons: boolean,
  fallbackIndex: number,
): string {
  if (hasMultipleSeasons && season !== undefined && episode !== undefined)
    return `S${String(season).padStart(2, '0')}E${String(episode).padStart(2, '0')}`
  if (episode !== undefined)
    return `第 ${episode} 集`
  if (season !== undefined)
    return `第 ${season} 季`
  return `#${fallbackIndex + 1}`
}

/** 解析、排序并按季分组剧集文件列表 */
export function sortAndGroupEpisodeFiles(files: readonly LibraryFileItem[]): {
  orderedFiles: LibraryFileItem[]
  groups: EpisodeSeasonGroup[]
  hasMultipleSeasons: boolean
} {
  const parsed = files.map((file) => {
    const info = parseCinemaTitle(file.name)
    const season = info.season
    const episode = info.episode ?? parseFallbackEpisode(file.name)
    return { file, season, episode }
  })

  parsed.sort((a, b) => {
    const sa = a.season ?? Number.MAX_SAFE_INTEGER
    const sb = b.season ?? Number.MAX_SAFE_INTEGER
    if (sa !== sb)
      return sa - sb
    const ea = a.episode ?? Number.MAX_SAFE_INTEGER
    const eb = b.episode ?? Number.MAX_SAFE_INTEGER
    if (ea !== eb)
      return ea - eb
    return a.file.name.localeCompare(b.file.name, 'zh-CN', { numeric: true })
  })

  const anySeason = parsed.some(item => item.season !== undefined)
  const seasonSet = new Set(parsed.map(item => item.season).filter((s): s is number => s !== undefined))
  const hasMultipleSeasons = seasonSet.size > 1 || (anySeason && parsed.some(item => item.season === undefined))

  const groupMap = new Map<string, EpisodeSeasonGroup>()
  parsed.forEach((item, index) => {
    const key = anySeason
      ? (item.season !== undefined ? `season-${item.season}` : 'season-other')
      : 'all'
    const label = anySeason
      ? (item.season !== undefined ? `第 ${item.season} 季` : '其他剧集')
      : '全部剧集'

    const entry: ParsedEpisodeFile = {
      file: item.file,
      season: item.season,
      episode: item.episode,
      label: formatEpisodeBadge(item.season, item.episode, hasMultipleSeasons, index),
    }

    const existing = groupMap.get(key)
    if (existing) {
      existing.items.push(entry)
    }
    else {
      groupMap.set(key, {
        key,
        season: item.season ?? null,
        label,
        items: [entry],
      })
    }
  })

  return {
    orderedFiles: parsed.map(item => item.file),
    groups: Array.from(groupMap.values()),
    hasMultipleSeasons,
  }
}
