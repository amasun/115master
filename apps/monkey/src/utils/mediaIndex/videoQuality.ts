import type { LibraryEntry } from './types'
import type { VideoMetaMap } from './videoMeta'

/** 画质等级（由 `[115M:VIDEO:v1]` 备注块中的 `q` 无参考画质评分派生，阈值单一来源） */
export type QualityGrade = 'S' | 'A' | 'B' | 'C'

/** 筛选项：四个等级 + 「未评分」 */
export type QualityGradeFilter = QualityGrade | 'unrated'

export const QUALITY_GRADES: readonly QualityGrade[] = ['S', 'A', 'B', 'C']

/** 等级下限（含）：S ≥ 85，A ≥ 75，B ≥ 60，其余为 C */
export const QUALITY_GRADE_MIN_SCORE: Readonly<Record<Exclude<QualityGrade, 'C'>, number>> = {
  S: 85,
  A: 75,
  B: 60,
}

export interface QualityFacetCounts {
  S: number
  A: number
  B: number
  C: number
  unrated: number
  /** 已评分作品总数（`hasQualityScores` 门控依据） */
  scored: number
}

export function getQualityGrade(score: number): QualityGrade {
  if (score >= QUALITY_GRADE_MIN_SCORE.S)
    return 'S'
  if (score >= QUALITY_GRADE_MIN_SCORE.A)
    return 'A'
  if (score >= QUALITY_GRADE_MIN_SCORE.B)
    return 'B'
  return 'C'
}

/** 从视频备注映射中抽取 `fid -> 画质分`；无任何评分时返回空 Map（零侵入门控依据） */
export function buildQualityByFid(videoMetaMap: VideoMetaMap): Map<string, number> {
  const map = new Map<string, number>()
  for (const [fid, meta] of Object.entries(videoMetaMap)) {
    if (typeof meta?.q === 'number' && meta.q > 0)
      map.set(fid, meta.q)
  }
  return map
}

/** 作品代表分：取其所有已评分文件的最高分（代表库内可观看的最佳版本），全无评分返回 undefined */
export function getEntryQualityScore(
  entry: Pick<LibraryEntry, 'files'>,
  qualityByFid: ReadonlyMap<string, number> | undefined,
): number | undefined {
  if (!qualityByFid || qualityByFid.size === 0)
    return undefined
  let best: number | undefined
  for (const file of entry.files) {
    const score = qualityByFid.get(file.fid)
    if (score !== undefined && (best === undefined || score > best))
      best = score
  }
  return best
}

/** 画质筛选匹配：`grades` 为多选（OR 关系），空数组视为不筛选 */
export function matchesQualityFilter(
  score: number | undefined,
  grades: readonly QualityGradeFilter[] | undefined,
): boolean {
  if (!grades || grades.length === 0)
    return true
  if (score === undefined)
    return grades.includes('unrated')
  return grades.includes(getQualityGrade(score))
}

/** 统计一批作品的画质等级分布；`qualityByFid` 为空时直接返回 null（普通用户零开销） */
export function countQualityFacets(
  entries: readonly Pick<LibraryEntry, 'files'>[],
  qualityByFid: ReadonlyMap<string, number>,
): QualityFacetCounts | null {
  if (qualityByFid.size === 0)
    return null
  const counts: QualityFacetCounts = { S: 0, A: 0, B: 0, C: 0, unrated: 0, scored: 0 }
  for (const entry of entries) {
    const score = getEntryQualityScore(entry, qualityByFid)
    if (score === undefined) {
      counts.unrated += 1
      continue
    }
    counts[getQualityGrade(score)] += 1
    counts.scored += 1
  }
  return counts
}

export interface QualityGradeStyle {
  label: string
  range: string
  badgeClass: string
  text: string
  dot: string
}

/** 等级对应的亮度递减视觉规范（S 辉煌金 > A 蓝光铂蓝 > B 哑光钢灰 > C 暗炭灰），双主题通用 */
export const QUALITY_GRADE_STYLE: Readonly<Record<QualityGrade, QualityGradeStyle>> = {
  S: { label: '臻享', range: '≥ 85', badgeClass: 'quality-badge-s', text: 'text-amber-300', dot: 'bg-amber-400' },
  A: { label: '高清', range: '75–84', badgeClass: 'quality-badge-a', text: 'text-sky-300', dot: 'bg-sky-400' },
  B: { label: '标准', range: '60–74', badgeClass: 'quality-badge-b', text: 'text-slate-300', dot: 'bg-slate-400' },
  C: { label: '偏糊', range: '< 60', badgeClass: 'quality-badge-c', text: 'text-zinc-500', dot: 'bg-zinc-600' },
}
