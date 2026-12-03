import type { LibraryEntry } from './types'

export type AutoTagCategory = 'quality' | 'version' | 'format' | 'status'

export type AutoTagId
  = | 'subtitle_zh'
    | 'res_4k'
    | 'res_1080p'
    | 'bluray'
    | 'uncensored_ltx'
    | 'uncensored_lada'
    | 'uncensored_native'
    | 'uncensored_cracked'
    | 'multi_version'
    | 'collection'
    | 'long_video'
    | 'short_video'
    | 'high_rating'
    | 'marked'
    | 'starred'
    | 'unscraped'

export interface AutoTagDefinition {
  id: AutoTagId
  label: string
  category: AutoTagCategory
  categoryLabel: string
  dotClass: string
  description: string
  keywords: string[]
}

export interface AutoTagFacetCount extends AutoTagDefinition {
  count: number
}

export interface AutoTagGroup {
  category: AutoTagCategory
  label: string
  items: AutoTagFacetCount[]
}

export const SUBTITLE_ZH_RE = /-C(?=[._\-\s[\](]|$)|[-_\s[\](](?:中字|中文|CHS|CHT|SUB)/i
export const RES_4K_RE = /4K|2160P|UHD/i
export const RES_1080P_RE = /1080P|FHD/i
export const BLURAY_RE = /(?:^|[^A-Z0-9])(?:LAFBD|CWPBD|MKBD|SMBD|KIBD|MCBD|S2MBD)[-_\s]?S?\d+|BLU-?RAY|BDMV|BDRIP/i
const GENRE_SUBTITLE_ZH_RE = /中文字幕|中文/

const AUTO_TAG_CATEGORY_ORDER: readonly AutoTagCategory[] = ['quality', 'version', 'format', 'status']

export const AUTO_TAG_DEFINITIONS: readonly AutoTagDefinition[] = [
  {
    id: 'subtitle_zh',
    label: '中文字幕',
    category: 'quality',
    categoryLabel: '画质与字幕',
    dotClass: 'bg-emerald-400',
    description: '文件名含中字/-C标记或题材含中文字幕',
    keywords: ['中字', '中文', '字幕', 'chs', 'cht', 'sub', 'c'],
  },
  {
    id: 'res_4k',
    label: '4K 超清',
    category: 'quality',
    categoryLabel: '画质与字幕',
    dotClass: 'bg-violet-400',
    description: '文件名包含 4K / 2160P / UHD 标记',
    keywords: ['4k', '2160p', 'uhd', '超清', '画质'],
  },
  {
    id: 'res_1080p',
    label: '1080P 高清',
    category: 'quality',
    categoryLabel: '画质与字幕',
    dotClass: 'bg-sky-400',
    description: '文件名包含 1080P / FHD 标记',
    keywords: ['1080p', 'fhd', '高清', '画质'],
  },
  {
    id: 'bluray',
    label: '蓝光原盘',
    category: 'quality',
    categoryLabel: '画质与字幕',
    dotClass: 'bg-blue-400',
    description: '蓝光系列编号或 BluRay / BDMV / BDRip',
    keywords: ['蓝光', 'bluray', 'bdmv', 'bdrip', 'bd'],
  },
  {
    id: 'uncensored_ltx',
    label: 'LTX 去码',
    category: 'version',
    categoryLabel: '去码与版本',
    dotClass: 'bg-fuchsia-400',
    description: '包含 LTX 高级去码版本',
    keywords: ['ltx', '去码', '无码'],
  },
  {
    id: 'uncensored_lada',
    label: 'LADA 去码',
    category: 'version',
    categoryLabel: '去码与版本',
    dotClass: 'bg-cyan-400',
    description: '包含 LADA / Restored 去码版本',
    keywords: ['lada', 'restored', '去码', '无码'],
  },
  {
    id: 'uncensored_native',
    label: '原生无码',
    category: 'version',
    categoryLabel: '去码与版本',
    dotClass: 'bg-emerald-500',
    description: '原生无码片商或无修正编号',
    keywords: ['无码', '原生', '步兵', 'uncensored'],
  },
  {
    id: 'uncensored_cracked',
    label: '破解流出',
    category: 'version',
    categoryLabel: '去码与版本',
    dotClass: 'bg-amber-400',
    description: '破解 / 去码 / 无码流出版本',
    keywords: ['破解', '流出', '去码', '破坏版'],
  },
  {
    id: 'multi_version',
    label: '多版本',
    category: 'format',
    categoryLabel: '形态与时长',
    dotClass: 'bg-indigo-400',
    description: '非合集条目且包含 2 个及以上视频文件',
    keywords: ['多版本', '多文件', '重复'],
  },
  {
    id: 'collection',
    label: '合集作品',
    category: 'format',
    categoryLabel: '形态与时长',
    dotClass: 'bg-teal-400',
    description: '剧集或多集目录聚合合集',
    keywords: ['合集', '剧集', '系列'],
  },
  {
    id: 'long_video',
    label: '超长正片',
    category: 'format',
    categoryLabel: '形态与时长',
    dotClass: 'bg-orange-400',
    description: '单文件最长时长不少于 2 小时',
    keywords: ['长片', '2小时', '时长'],
  },
  {
    id: 'short_video',
    label: '精选短片',
    category: 'format',
    categoryLabel: '形态与时长',
    dotClass: 'bg-lime-400',
    description: '有效时长小于 30 分钟的短视频',
    keywords: ['短片', '30分钟', '时长'],
  },
  {
    id: 'high_rating',
    label: '高分佳作',
    category: 'status',
    categoryLabel: '评价与状态',
    dotClass: 'bg-amber-400',
    description: '番号评分 ≥ 4.0 或院线评分 ≥ 7.5',
    keywords: ['高分', '评分', '佳作', '推荐'],
  },
  {
    id: 'marked',
    label: '已打点',
    category: 'status',
    categoryLabel: '评价与状态',
    dotClass: 'bg-pink-400',
    description: '包含时间轴打点标记',
    keywords: ['打点', '标记', '书签'],
  },
  {
    id: 'starred',
    label: '星标收藏',
    category: 'status',
    categoryLabel: '评价与状态',
    dotClass: 'bg-yellow-400',
    description: '已加星标收藏的作品',
    keywords: ['星标', '收藏', 'star'],
  },
  {
    id: 'unscraped',
    label: '未刮削',
    category: 'status',
    categoryLabel: '评价与状态',
    dotClass: 'bg-zinc-400',
    description: '尚未匹配或刮削元数据的作品',
    keywords: ['未刮削', '待刮削', '无元数据'],
  },
] as const

const AUTO_TAG_DEF_MAP = new Map<AutoTagId, AutoTagDefinition>(
  AUTO_TAG_DEFINITIONS.map(def => [def.id, def]),
)

function isHighRatingEntry(entry: LibraryEntry): boolean {
  const rating = entry.meta?.rating
  if (typeof rating !== 'number' || !Number.isFinite(rating) || rating <= 0)
    return false
  if (entry.kind === 'movie' || entry.kind === 'tv' || rating > 5)
    return rating >= 7.5
  return rating >= 4.0
}

/** 从媒体库条目内容自动提取筛选标签 */
export function detectEntryAutoTags(entry: LibraryEntry): AutoTagId[] {
  let hasSubtitleZh = Boolean(entry.meta?.genres?.some(g => GENRE_SUBTITLE_ZH_RE.test(g)))
  let has4k = false
  let has1080p = false
  let hasBluray = false

  for (const file of entry.files) {
    const name = file.name
    if (!hasSubtitleZh && SUBTITLE_ZH_RE.test(name))
      hasSubtitleZh = true
    if (!has4k && RES_4K_RE.test(name))
      has4k = true
    if (!has1080p && RES_1080P_RE.test(name))
      has1080p = true
    if (!hasBluray && BLURAY_RE.test(name))
      hasBluray = true
    if (hasSubtitleZh && has4k && has1080p && hasBluray)
      break
  }

  const tags: AutoTagId[] = []
  if (hasSubtitleZh)
    tags.push('subtitle_zh')
  if (has4k)
    tags.push('res_4k')
  if (has1080p)
    tags.push('res_1080p')
  if (hasBluray)
    tags.push('bluray')

  if (entry.uncensoredKind === 'ltx')
    tags.push('uncensored_ltx')
  else if (entry.uncensoredKind === 'lada')
    tags.push('uncensored_lada')
  else if (entry.uncensoredKind === 'native')
    tags.push('uncensored_native')
  else if (entry.uncensoredKind === 'cracked')
    tags.push('uncensored_cracked')

  if (entry.kind === 'collection')
    tags.push('collection')
  else if (entry.files.length >= 2)
    tags.push('multi_version')

  if (entry.maxDuration >= 7200)
    tags.push('long_video')
  else if (entry.maxDuration > 0 && entry.maxDuration < 1800)
    tags.push('short_video')

  if (isHighRatingEntry(entry))
    tags.push('high_rating')
  if (entry.markerCount > 0)
    tags.push('marked')
  if (entry.starred)
    tags.push('starred')
  if (entry.meta === null)
    tags.push('unscraped')

  return tags
}

export function getAutoTagDefinition(id: AutoTagId): AutoTagDefinition | undefined {
  return AUTO_TAG_DEF_MAP.get(id)
}

export function getAutoTagLabel(id?: AutoTagId): string {
  if (!id)
    return ''
  return AUTO_TAG_DEF_MAP.get(id)?.label ?? id
}

/** 将自动标签统计按语义分组归类 */
export function groupAutoTagFacets(facets: AutoTagFacetCount[]): AutoTagGroup[] {
  const buckets = new Map<AutoTagCategory, AutoTagFacetCount[]>()
  for (const facet of facets) {
    const list = buckets.get(facet.category)
    if (list)
      list.push(facet)
    else
      buckets.set(facet.category, [facet])
  }

  const groups: AutoTagGroup[] = []
  for (const category of AUTO_TAG_CATEGORY_ORDER) {
    const items = buckets.get(category)
    if (!items || items.length === 0)
      continue
    groups.push({
      category,
      label: items[0].categoryLabel,
      items,
    })
  }
  return groups
}
