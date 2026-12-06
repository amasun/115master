import type { LibraryFileItem } from '@/utils/mediaIndex'
import { describe, expect, it } from 'vitest'
import { sortAndGroupEpisodeFiles } from '../episodeGrouping'

function makeFile(fid: string, name: string): LibraryFileItem {
  return {
    fid,
    cid: 'tv-dir',
    pickCode: `pc-${fid}`,
    name,
    size: 1024,
    duration: 2400,
    mtime: 1000,
  }
}

describe('episodeGrouping', () => {
  it('按季与集数自然排序并生成多季分组与 SxxExx 角标', () => {
    const files = [
      makeFile('f4', '绝命毒师.S02E02.1080p.mp4'),
      makeFile('f2', '绝命毒师.S01E10.1080p.mp4'),
      makeFile('f3', '绝命毒师.S02E01.1080p.mp4'),
      makeFile('f1', '绝命毒师.S01E02.1080p.mp4'),
      makeFile('f5', '绝命毒师.花絮.mp4'),
    ]

    const res = sortAndGroupEpisodeFiles(files)
    expect(res.hasMultipleSeasons).toBe(true)
    expect(res.orderedFiles.map(f => f.fid)).toEqual(['f1', 'f2', 'f3', 'f4', 'f5'])
    expect(res.groups.map(g => ({ key: g.key, label: g.label, count: g.items.length }))).toEqual([
      { key: 'season-1', label: '第 1 季', count: 2 },
      { key: 'season-2', label: '第 2 季', count: 2 },
      { key: 'season-other', label: '其他剧集', count: 1 },
    ])
    expect(res.groups[0]!.items.map(i => i.label)).toEqual(['S01E02', 'S01E10'])
    expect(res.groups[2]!.items[0]!.label).toBe('#5')
  })

  it('单季或中文分集归入全部剧集并按集数排序', () => {
    const files = [
      makeFile('e3', '三体 第12集 4K.mp4'),
      makeFile('e1', '三体 第02集 4K.mp4'),
      makeFile('e2', '三体 EP09 4K.mp4'),
    ]

    const res = sortAndGroupEpisodeFiles(files)
    expect(res.hasMultipleSeasons).toBe(false)
    expect(res.orderedFiles.map(f => f.fid)).toEqual(['e1', 'e2', 'e3'])
    expect(res.groups).toHaveLength(1)
    expect(res.groups[0]!.items.map(i => i.label)).toEqual(['第 2 集', '第 9 集', '第 12 集'])
  })
})
