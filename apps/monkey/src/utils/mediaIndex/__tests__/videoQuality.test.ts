import type { LibraryEntry, LibraryFilterState } from '../types'
import { describe, expect, it } from 'vitest'
import { buildLibraryIndex } from '../libraryAggregator'
import { decodeVideoMetaFromDesc, encodeVideoMetaIntoDesc } from '../videoMeta'
import {
  buildQualityByFid,
  countQualityFacets,
  getEntryQualityScore,
  getQualityGrade,
  matchesQualityFilter,
} from '../videoQuality'

function makeEntry(mediaKey: string, fids: string[], latestMtime = 1000, totalSize = 1000): LibraryEntry {
  return {
    mediaKey,
    kind: 'jav',
    externalId: mediaKey.toUpperCase(),
    meta: null,
    files: fids.map(fid => ({
      fid,
      cid: 'c1',
      pickCode: `pc_${fid}`,
      name: `${fid}.mp4`,
      size: Math.floor(totalSize / fids.length),
      duration: 3600,
      mtime: latestMtime,
    })),
    latestMtime,
    markerCount: 0,
    totalSize,
    maxDuration: 3600,
    starred: false,
    driveLabels: [],
  }
}

const baseFilter: LibraryFilterState = {
  view: 'all',
  keyword: '',
  scrapeStatus: 'all',
  onlyStarred: false,
  onlyMarked: false,
  sortBy: 'mtime',
  sortAsc: false,
}

describe('videoQuality', () => {
  it('maps quality scores to S/A/B/C grades accurately', () => {
    expect(getQualityGrade(100)).toBe('S')
    expect(getQualityGrade(85)).toBe('S')
    expect(getQualityGrade(84)).toBe('A')
    expect(getQualityGrade(75)).toBe('A')
    expect(getQualityGrade(74)).toBe('B')
    expect(getQualityGrade(60)).toBe('B')
    expect(getQualityGrade(59)).toBe('C')
    expect(getQualityGrade(1)).toBe('C')
  })

  it('uses max file score for multi-version entries and returns null facets when empty', () => {
    const entries = [makeEntry('k1', ['f1', 'f2']), makeEntry('k2', ['f3'])]
    const emptyMap = buildQualityByFid({})
    expect(emptyMap.size).toBe(0)
    expect(countQualityFacets(entries, emptyMap)).toBeNull()

    const qMap = buildQualityByFid({
      f1: { q: 52 },
      f2: { q: 89 },
    })
    expect(getEntryQualityScore(entries[0], qMap)).toBe(89)
    expect(getEntryQualityScore(entries[1], qMap)).toBeUndefined()
    expect(countQualityFacets(entries, qMap)).toEqual({
      S: 1,
      A: 0,
      B: 0,
      C: 0,
      unrated: 1,
      scored: 1,
    })
  })

  it('matches multi-select grade filters including unrated', () => {
    expect(matchesQualityFilter(undefined, undefined)).toBe(true)
    expect(matchesQualityFilter(50, ['S', 'C'])).toBe(true)
    expect(matchesQualityFilter(80, ['S', 'C'])).toBe(false)
    expect(matchesQualityFilter(undefined, ['unrated'])).toBe(true)
    expect(matchesQualityFilter(80, ['unrated'])).toBe(false)
  })

  it('round-trips q and qAt in [115M:VIDEO:v1] desc block', () => {
    const { desc, truncated } = encodeVideoMetaIntoDesc('用户备注', { q: 88, qAt: '2026-12-21' })
    expect(truncated).toBe(false)
    expect(desc).toContain('q=88')
    expect(desc).toContain('qAt=2026-12-21')
    const decoded = decodeVideoMetaFromDesc(desc)
    expect(decoded?.q).toBe(88)
    expect(decoded?.qAt).toBe('2026-12-21')
  })

  it('filters and sorts by quality with Nulls Last, and stays zero-footprint when qualityByFid is empty', () => {
    const entries = [
      makeEntry('low', ['f_low'], 300),
      makeEntry('unrated', ['f_unrated'], 500),
      makeEntry('high', ['f_high'], 100),
      makeEntry('mid', ['f_mid'], 200),
    ]
    const index = buildLibraryIndex(entries)
    const qualityByFid = buildQualityByFid({
      f_low: { q: 52 },
      f_mid: { q: 78 },
      f_high: { q: 92 },
    })

    /** 未传入 qualityByFid 时完全不影响普通用户 */
    const noQuality = index.query({ ...baseFilter, qualityGrades: ['S'] })
    expect(noQuality.map(e => e.mediaKey)).toEqual(['unrated', 'low', 'mid', 'high'])

    /** 画质降序：高分在前，未评分恒沉底 */
    const descSorted = index.query({ ...baseFilter, sortBy: 'quality', sortAsc: false }, { qualityByFid })
    expect(descSorted.map(e => e.mediaKey)).toEqual(['high', 'mid', 'low', 'unrated'])

    /** 画质升序：低分在前，未评分依然沉底（Nulls Last） */
    const ascSorted = index.query({ ...baseFilter, sortBy: 'quality', sortAsc: true }, { qualityByFid })
    expect(ascSorted.map(e => e.mediaKey)).toEqual(['low', 'mid', 'high', 'unrated'])

    /** 多选筛选：S + unrated */
    const filtered = index.query({ ...baseFilter, qualityGrades: ['S', 'unrated'], sortBy: 'quality', sortAsc: false }, { qualityByFid })
    expect(filtered.map(e => e.mediaKey)).toEqual(['high', 'unrated'])
  })
})
