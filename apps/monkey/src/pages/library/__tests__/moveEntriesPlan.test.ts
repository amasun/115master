import type { LibraryEntry, LibraryFileItem } from '@/utils/mediaIndex/types'
import { describe, expect, it } from 'vitest'
import {
  buildEntrySubfolderName,
  canReuseExistingSubfolder,
  inferSectionScrapeMode,
  planEntriesMove,
  sanitizeFolderName,
} from '../moveEntriesPlan'

function makeFile(fid: string, name: string): LibraryFileItem {
  return {
    fid,
    cid: 'src-dir',
    pickCode: `pc-${fid}`,
    name,
    size: 1024,
    duration: 1800,
    mtime: 1000,
  }
}

function makeEntry(overrides: Partial<LibraryEntry>): LibraryEntry {
  return {
    mediaKey: 'jav:SSIS001',
    kind: 'jav',
    meta: null,
    files: [makeFile('f1', 'SSIS-001.mp4')],
    latestMtime: 1000,
    markerCount: 0,
    totalSize: 1024,
    maxDuration: 1800,
    starred: false,
    driveLabels: [],
    ...overrides,
  }
}

describe('moveEntriesPlan', () => {
  it('清洗文件夹名称中的非法字符并截断过长名称', () => {
    expect(sanitizeFolderName('  ..A/B\\C:D*E?F"G<H>I|J..  ')).toBe('A B C D E F G H I J')
    expect(sanitizeFolderName('x'.repeat(120)).length).toBe(80)
  })

  it('为 JAV、院线影视与合集生成合理且去重的子文件夹名称', () => {
    const javEntry = makeEntry({
      mediaKey: 'jav:SSIS001',
      kind: 'jav',
      externalId: 'SSIS-001',
      files: [makeFile('j1', 'SSIS-001-cd1.mp4'), makeFile('j2', 'SSIS-001-cd2.mp4')],
      meta: {
        mediaKey: 'jav:SSIS001',
        kind: 'jav',
        externalId: 'SSIS-001',
        title: '新作测试/标题:第一弹',
        directors: [],
        actors: [],
        genres: [],
        source: 'javbus',
        updatedAt: 1,
      },
    })
    expect(buildEntrySubfolderName(javEntry)).toBe('SSIS-001 新作测试 标题 第一弹')

    const tvEntry = makeEntry({
      mediaKey: 'tv:test:2024',
      kind: 'tv',
      files: [makeFile('t1', 'Test.S01E01.mp4'), makeFile('t2', 'Test.S01E02.mp4')],
      meta: {
        mediaKey: 'tv:test:2024',
        kind: 'tv',
        externalId: 'tmdb:tv:1',
        title: '三体',
        year: 2024,
        directors: [],
        actors: [],
        genres: [],
        source: 'tmdb',
        updatedAt: 1,
      },
    })
    expect(buildEntrySubfolderName(tvEntry)).toBe('三体 (2024)')
  })

  it('单文件直接移入目标目录，多文件自动分入独立子文件夹并处理同批重名', () => {
    const single = makeEntry({
      mediaKey: 'jav:ABP001',
      externalId: 'ABP-001',
      files: [makeFile('s1', 'ABP-001.mp4')],
    })
    const multiA = makeEntry({
      mediaKey: 'collection:manual:a',
      kind: 'collection',
      files: [makeFile('a1', 'a1.mp4'), makeFile('a2', 'a2.mp4')],
      meta: {
        mediaKey: 'collection:manual:a',
        kind: 'collection',
        externalId: 'col-a',
        title: '精选合集',
        directors: [],
        actors: [],
        genres: [],
        source: 'manual',
        updatedAt: 1,
      },
    })
    const multiB = makeEntry({
      mediaKey: 'collection:manual:b',
      kind: 'collection',
      files: [makeFile('b1', 'b1.mp4'), makeFile('b2', 'b2.mp4')],
      meta: {
        mediaKey: 'collection:manual:b',
        kind: 'collection',
        externalId: 'col-b',
        title: '精选合集',
        directors: [],
        actors: [],
        genres: [],
        source: 'manual',
        updatedAt: 1,
      },
    })

    const plan = planEntriesMove([single, multiA, multiB])
    expect(plan.totalEntries).toBe(3)
    expect(plan.totalFiles).toBe(5)
    expect(plan.directFiles.map(f => f.fid)).toEqual(['s1'])
    expect(plan.subfolderGroups.map(g => ({
      folderName: g.folderName,
      fids: g.files.map(f => f.fid),
    }))).toEqual([
      { folderName: '精选合集', fids: ['a1', 'a2'] },
      { folderName: '精选合集 (2)', fids: ['b1', 'b2'] },
    ])
  })

  it('根据片单作品主导类型推断新建物理栏目的默认刮削模式', () => {
    expect(inferSectionScrapeMode([])).toBe('jav')
    expect(inferSectionScrapeMode([
      makeEntry({ kind: 'movie' }),
      makeEntry({ kind: 'tv' }),
      makeEntry({ kind: 'jav' }),
    ])).toBe('cinema')
    expect(inferSectionScrapeMode([
      makeEntry({ kind: 'collection' }),
      makeEntry({ kind: 'collection' }),
      makeEntry({ kind: 'jav' }),
    ])).toBe('folder_collection')
    expect(inferSectionScrapeMode([
      makeEntry({ kind: 'unknown' }),
      makeEntry({ kind: 'unknown' }),
    ])).toBe('none')
  })

  it('将同一多集设定或疑似重复组的多个单文件作品归入同一个子文件夹', () => {
    const partA = makeEntry({
      mediaKey: 'file:p1',
      kind: 'unknown',
      files: [makeFile('p1', '深夜访谈_part1.mp4')],
    })
    const partB = makeEntry({
      mediaKey: 'file:p2',
      kind: 'unknown',
      files: [makeFile('p2', '深夜访谈_part2.mp4')],
    })
    const standalone = makeEntry({
      mediaKey: 'jav:IPX001',
      externalId: 'IPX-001',
      files: [makeFile('s1', 'IPX-001.mp4')],
    })

    const dupPlan = planEntriesMove([partA, partB, standalone], {
      duplicateGroups: [{
        id: 'sim:midnight',
        title: '深夜访谈合集',
        files: [partA.files[0]!, partB.files[0]!] as any,
      }],
    })
    expect(dupPlan.directFiles.map(f => f.fid)).toEqual(['s1'])
    expect(dupPlan.subfolderGroups.map(g => ({
      folderName: g.folderName,
      fids: g.files.map(f => f.fid),
    }))).toEqual([
      { folderName: '深夜访谈合集', fids: ['p1', 'p2'] },
    ])

    const singleMoveFromMp = planEntriesMove([partA], {
      manualMultiPartMap: { 'sim:midnight': ['p1', 'p2'] },
    })
    expect(singleMoveFromMp.directFiles).toEqual([])
    expect(singleMoveFromMp.subfolderGroups).toHaveLength(1)
    expect(singleMoveFromMp.subfolderGroups[0]?.files.map(f => f.fid)).toEqual(['p1'])
  })

  it('即使没有预分析重复组，同批移动零散 CD1/CD2 单文件也会自动归入同一子文件夹', () => {
    const cd1 = makeEntry({
      mediaKey: 'file:cd1',
      kind: 'unknown',
      files: [makeFile('cd1', 'DemoMovie-CD1.mp4')],
    })
    const cd2 = makeEntry({
      mediaKey: 'file:cd2',
      kind: 'unknown',
      files: [makeFile('cd2', 'DemoMovie-CD2.mp4')],
    })

    const plan = planEntriesMove([cd1, cd2])
    expect(plan.directFiles).toEqual([])
    expect(plan.subfolderGroups.map(g => ({
      folderName: g.folderName,
      fids: g.files.map(f => f.fid),
    }))).toEqual([
      { folderName: 'DemoMovie', fids: ['cd1', 'cd2'] },
    ])
  })

  it('识别中文上下部/篇/卷分段命名并归入同一个子文件夹', () => {
    const cases: Array<[string, string, string]> = [
      ['某作品上部.mp4', '某作品下部.mp4', '某作品'],
      ['某作品(上).mp4', '某作品(下).mp4', '某作品'],
      ['某作品【上】.mp4', '某作品【下】.mp4', '某作品'],
      ['某作品_上.mp4', '某作品_下.mp4', '某作品'],
    ]
    for (const [nameA, nameB, expectedFolder] of cases) {
      const a = makeEntry({ mediaKey: `file:${nameA}`, kind: 'unknown', files: [makeFile('a', nameA)] })
      const b = makeEntry({ mediaKey: `file:${nameB}`, kind: 'unknown', files: [makeFile('b', nameB)] })
      const plan = planEntriesMove([a, b])
      expect(plan.directFiles).toEqual([])
      expect(plan.subfolderGroups).toHaveLength(1)
      expect(plan.subfolderGroups[0]?.folderName).toBe(expectedFolder)
      expect(plan.subfolderGroups[0]?.files.map(f => f.fid)).toEqual(['a', 'b'])
    }
  })

  it('仅在已有同名子文件夹为空或同作品时才允许复用，避免混杂其他作品', () => {
    const javGroup = {
      entry: makeEntry({
        mediaKey: 'jav:SSIS001',
        externalId: 'SSIS-001',
        files: [makeFile('f1', 'SSIS-001-cd1.mp4')],
      }),
      folderName: 'SSIS-001',
      files: [makeFile('f1', 'SSIS-001-cd1.mp4')],
    }
    expect(canReuseExistingSubfolder({
      folderName: 'SSIS-001',
      existingFileNames: [],
      group: javGroup,
    })).toBe(true)
    expect(canReuseExistingSubfolder({
      folderName: 'SSIS-001',
      existingFileNames: ['SSIS-001-cd2.mp4'],
      group: javGroup,
    })).toBe(true)
    expect(canReuseExistingSubfolder({
      folderName: 'SSIS-001',
      existingFileNames: ['SSIS-001-cd2.mp4', 'ABP-123.mp4'],
      group: javGroup,
    })).toBe(false)

    const partGroup = {
      entry: makeEntry({
        mediaKey: 'file:p1',
        kind: 'unknown',
        files: [makeFile('p1', '深夜访谈_上.mp4')],
      }),
      folderName: '深夜访谈',
      files: [makeFile('p1', '深夜访谈_上.mp4')],
    }
    expect(canReuseExistingSubfolder({
      folderName: '深夜访谈',
      existingFileNames: ['深夜访谈_下.mp4'],
      group: partGroup,
    })).toBe(true)
    expect(canReuseExistingSubfolder({
      folderName: '深夜访谈',
      existingFileNames: ['其他作品.mp4'],
      group: partGroup,
    })).toBe(false)
    expect(canReuseExistingSubfolder({
      folderName: '未命名合集',
      existingFileNames: ['任意文件.mp4'],
      group: partGroup,
    })).toBe(false)
  })
})
