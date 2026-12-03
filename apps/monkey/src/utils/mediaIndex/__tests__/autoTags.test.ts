// @vitest-environment jsdom
import type { LibraryEntry, LibraryFilterState } from '../types'
import { describe, expect, it } from 'vitest'
import { detectEntryAutoTags, groupAutoTagFacets } from '../autoTags'
import { buildLibraryIndex } from '../libraryAggregator'

function makeEntry(overrides: Partial<LibraryEntry> = {}): LibraryEntry {
  return {
    mediaKey: 'jav:SSIS-001',
    kind: 'jav',
    externalId: 'SSIS-001',
    meta: {
      mediaKey: 'jav:SSIS-001',
      kind: 'jav',
      externalId: 'SSIS-001',
      title: '测试影片',
      directors: [],
      actors: [],
      genres: [],
      source: 'javdb',
      updatedAt: 1,
    },
    files: [
      {
        fid: 'f1',
        cid: 'c1',
        pickCode: 'p1',
        name: 'SSIS-001.mp4',
        size: 1024,
        duration: 3600,
        mtime: 1000,
      },
    ],
    latestMtime: 1000,
    markerCount: 0,
    totalSize: 1024,
    maxDuration: 3600,
    starred: false,
    driveLabels: [],
    ...overrides,
  }
}

function makeBaseFilter(overrides: Partial<LibraryFilterState> = {}): LibraryFilterState {
  return {
    view: 'all',
    keyword: '',
    scrapeStatus: 'all',
    onlyStarred: false,
    onlyMarked: false,
    sortBy: 'mtime',
    sortAsc: false,
    ...overrides,
  }
}

describe('autoTags', () => {
  it('detects subtitle, resolution, bluray, uncensored, format, and status tags', () => {
    const javEntry = makeEntry({
      uncensoredKind: 'ltx',
      markerCount: 2,
      starred: true,
      maxDuration: 7500,
      meta: {
        mediaKey: 'jav:SSIS-001',
        kind: 'jav',
        externalId: 'SSIS-001',
        title: '高分中字4K',
        rating: 4.3,
        directors: [],
        actors: [],
        genres: ['单体作品'],
        source: 'javdb',
        updatedAt: 1,
      },
      files: [
        {
          fid: 'f1',
          cid: 'c1',
          pickCode: 'p1',
          name: 'SSIS-001-C-4K-LTX.mp4',
          size: 2048,
          duration: 7500,
          mtime: 1000,
        },
        {
          fid: 'f2',
          cid: 'c1',
          pickCode: 'p2',
          name: 'SSIS-001.1080P.BluRay.mp4',
          size: 1024,
          duration: 7200,
          mtime: 900,
        },
      ],
    })

    expect(detectEntryAutoTags(javEntry)).toEqual([
      'subtitle_zh',
      'res_4k',
      'res_1080p',
      'bluray',
      'uncensored_ltx',
      'multi_version',
      'long_video',
      'high_rating',
      'marked',
      'starred',
    ])
  })

  it('distinguishes 5-point jav rating vs 10-point cinema rating and collection vs multi_version', () => {
    const cinemaMovie = makeEntry({
      mediaKey: 'movie:dune:2021',
      kind: 'movie',
      maxDuration: 1500,
      meta: {
        mediaKey: 'movie:dune:2021',
        kind: 'movie',
        externalId: 'tmdb:movie:438631',
        title: '沙丘',
        rating: 7.8,
        directors: [],
        actors: [],
        genres: ['中文字幕'],
        source: 'tmdb',
        updatedAt: 1,
      },
    })
    expect(detectEntryAutoTags(cinemaMovie)).toEqual([
      'subtitle_zh',
      'short_video',
      'high_rating',
    ])

    const lowCinema = makeEntry({
      mediaKey: 'movie:low:2021',
      kind: 'movie',
      meta: {
        mediaKey: 'movie:low:2021',
        kind: 'movie',
        externalId: 'tmdb:movie:1',
        title: '普通电影',
        rating: 6.2,
        directors: [],
        actors: [],
        genres: [],
        source: 'tmdb',
        updatedAt: 1,
      },
    })
    expect(detectEntryAutoTags(lowCinema)).not.toContain('high_rating')

    const collection = makeEntry({
      mediaKey: 'collection:c1',
      kind: 'collection',
      meta: null,
      files: [
        { fid: 'f1', cid: 'c1', pickCode: 'p1', name: 'ep1.mp4', size: 10, duration: 1200, mtime: 1 },
        { fid: 'f2', cid: 'c1', pickCode: 'p2', name: 'ep2.mp4', size: 10, duration: 1200, mtime: 2 },
      ],
    })
    expect(detectEntryAutoTags(collection)).toEqual(['collection', 'unscraped'])
  })

  it('indexes autoTags in buildLibraryIndex, isolates query cache, and groups facets', () => {
    const entries: LibraryEntry[] = [
      makeEntry({
        mediaKey: 'jav:ABP-001',
        externalId: 'ABP-001',
        files: [{ fid: '1', cid: 'c1', pickCode: 'p1', name: 'ABP-001-C.mp4', size: 100, duration: 3600, mtime: 1 }],
      }),
      makeEntry({
        mediaKey: 'jav:ABP-002',
        externalId: 'ABP-002',
        meta: null,
        files: [{ fid: '2', cid: 'c1', pickCode: 'p2', name: 'ABP-002.4K.mp4', size: 100, duration: 3600, mtime: 2 }],
      }),
    ]

    const index = buildLibraryIndex(entries)
    expect(index.autoTags.map(item => [item.id, item.count])).toEqual([
      ['subtitle_zh', 1],
      ['res_4k', 1],
      ['unscraped', 1],
    ])

    const subResults = index.query(makeBaseFilter({ autoTag: 'subtitle_zh' }))
    expect(subResults.map(e => e.mediaKey)).toEqual(['jav:ABP-001'])

    const k4Results = index.query(makeBaseFilter({ autoTag: 'res_4k' }))
    expect(k4Results.map(e => e.mediaKey)).toEqual(['jav:ABP-002'])

    const grouped = groupAutoTagFacets(index.autoTags)
    expect(grouped.map(g => g.category)).toEqual(['quality', 'status'])
  })
})
