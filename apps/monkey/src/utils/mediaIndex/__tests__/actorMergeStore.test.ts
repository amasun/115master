import type { LibraryEntry, UnifiedMediaMeta } from '../types'
import { describe, expect, it } from 'vitest'
import {
  mergeActorGroups,
  removeActorMergeGroup,
  removeAliasFromActorMergeGroup,
} from '../actorMergeStore'
import { aggregateLibraryEntries, buildLibraryIndex } from '../libraryAggregator'

function makeEntry(mediaKey: string, title: string, actorNames: string[]): LibraryEntry {
  const meta: UnifiedMediaMeta = {
    mediaKey,
    kind: 'jav',
    externalId: mediaKey.replace('jav:', ''),
    title,
    directors: [],
    actors: actorNames.map(name => ({ name })),
    genres: ['单体作品'],
    source: 'test',
    updatedAt: 100,
  }
  return {
    mediaKey,
    kind: 'jav',
    externalId: meta.externalId,
    meta,
    files: [{
      fid: `fid-${mediaKey}`,
      cid: 'c1',
      pickCode: `pc-${mediaKey}`,
      name: `${meta.externalId}.mp4`,
      size: 1_000_000_000,
      duration: 3600,
      mtime: 1000,
    }],
    latestMtime: 1000,
    markerCount: 0,
    totalSize: 1_000_000_000,
    maxDuration: 3600,
    starred: false,
    driveLabels: [],
  }
}

describe('actorMergeStore & buildLibraryIndex custom merges', () => {
  it('merges 2+ actors, absorbs existing groups, promotes former alias, and supports reversible removal', () => {
    const step1 = mergeActorGroups([], '三上悠亚', ['鬼頭桃菜', '松崎桃菜'], 100)
    expect(step1).toHaveLength(1)
    expect(step1[0].canonical).toBe('三上悠亚')
    expect(step1[0].aliases).toEqual(['鬼頭桃菜', '松崎桃菜'])

    const step2 = mergeActorGroups(step1, '鬼頭桃菜', ['新别名A'], 200)
    expect(step2).toHaveLength(1)
    expect(step2[0].canonical).toBe('鬼頭桃菜')
    expect(step2[0].aliases).toEqual(['新别名A', '三上悠亚', '松崎桃菜'])

    const step3 = removeAliasFromActorMergeGroup(step2, step2[0].id, '新别名A', 300)
    expect(step3[0].aliases).toEqual(['三上悠亚', '松崎桃菜'])

    const dissolved = removeActorMergeGroup(step3, step3[0].id)
    expect(dissolved).toEqual([])
  })

  it('aggregates works, sizes, aliases, and search queries under the user-chosen canonical name', () => {
    const entries = [
      makeEntry('jav:SSIS001', '作品一', ['旧艺名A']),
      makeEntry('jav:SSIS002', '作品二', ['主艺名B']),
      makeEntry('jav:SSIS003', '作品三', ['第三人']),
    ]

    const merges = mergeActorGroups([], '主艺名B', ['旧艺名A'], 500)
    const index = buildLibraryIndex(entries, [], merges)

    const mergedStat = index.actorStats.find(stat => stat.name === '主艺名B')
    expect(mergedStat).toBeDefined()
    expect(mergedStat?.count).toBe(2)
    expect(mergedStat?.totalSize).toBe(2_000_000_000)
    expect(mergedStat?.aliases).toContain('旧艺名A')
    expect(index.actorStats.find(stat => stat.name === '旧艺名A')).toBeUndefined()

    const baseFilter = {
      view: 'all' as const,
      keyword: '',
      scrapeStatus: 'all' as const,
      onlyStarred: false,
      onlyMarked: false,
      sortBy: 'mtime' as const,
      sortAsc: false,
    }

    expect(index.query({ ...baseFilter, actor: '主艺名B' }).map(e => e.mediaKey).sort()).toEqual([
      'jav:SSIS001',
      'jav:SSIS002',
    ])
    expect(index.query({ ...baseFilter, actor: '旧艺名A' }).map(e => e.mediaKey).sort()).toEqual([
      'jav:SSIS001',
      'jav:SSIS002',
    ])
    expect(index.query({ ...baseFilter, keyword: '旧艺名A' }).map(e => e.mediaKey)).toContain('jav:SSIS002')
  })

  it('redirects built-in canonical alias groups when user merges them under a new name', () => {
    const rawEntries = aggregateLibraryEntries(
      [
        {
          fid: 'f1',
          cid: 'c1',
          pickCode: 'p1',
          name: 'SSIS-111.mp4',
          avNumber: 'SSIS-111',
          size: 1000,
          duration: 100,
          mtime: 100,
        },
        {
          fid: 'f2',
          cid: 'c1',
          pickCode: 'p2',
          name: 'SSIS-222.mp4',
          avNumber: 'SSIS-222',
          size: 1000,
          duration: 100,
          mtime: 200,
        },
      ],
      new Map<string, UnifiedMediaMeta>([
        ['jav:SSIS111', makeEntry('jav:SSIS111', 'A', ['森沢かな']).meta!],
        ['jav:SSIS222', makeEntry('jav:SSIS222', 'B', ['自定义别名X']).meta!],
      ]),
      {},
    )

    const merges = mergeActorGroups([], '森泽佳奈自定义', ['森沢かな', '自定义别名X'], 600)
    const index = buildLibraryIndex(rawEntries, [], merges)
    const stat = index.actorStats.find(item => item.name === '森泽佳奈自定义')
    expect(stat?.count).toBe(2)
    expect(stat?.aliases).toEqual(expect.arrayContaining(['森泽佳奈', '森沢かな', '自定义别名X']))
  })

  it('allows promoting a built-in alias (森沢かな) as the primary display name over 森泽佳奈', () => {
    const entries = [
      makeEntry('jav:SSIS333', '作品甲', ['森泽佳奈']),
      makeEntry('jav:SSIS444', '作品乙', ['森沢かな']),
    ]

    const merges = mergeActorGroups(
      [],
      '森沢かな',
      ['森泽佳奈', '森澤佳奈', '森泽加奈', '饭冈佳奈子', '飯岡かなこ'],
      700,
    )
    expect(merges).toHaveLength(1)
    expect(merges[0].canonical).toBe('森沢かな')

    const index = buildLibraryIndex(entries, [], merges)
    const stat = index.actorStats.find(item => item.name === '森沢かな')
    expect(stat).toBeDefined()
    expect(stat?.count).toBe(2)
    expect(stat?.aliases).toContain('森泽佳奈')
    expect(index.actorStats.find(item => item.name === '森泽佳奈')).toBeUndefined()
  })
})
