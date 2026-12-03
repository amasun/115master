import type { GenreGroup } from '../genreGroups'
import type { Tag } from '@/store/tagList'
import type { AutoTagFacetCount, DriveLabelFacetCount } from '@/utils/mediaIndex'
import { describe, expect, it } from 'vitest'
import {
  filterAutoTagFacets,
  filterGenreGroups,
  filterTagRailItems,
  mergeTagRailItems,
  resolveDriveLabelName,
} from '../tagRail'

const BLANK = 'blank'

describe('tagRail helpers', () => {
  const driveTags: Tag[] = [
    { id: 't1', name: '经典收藏', color: '#ff0000', sort: 2 },
    { id: 't2', name: '待看清单', color: '', sort: 1 },
    { id: 't3', name: '空标签', color: '#00ff00', sort: 3 },
  ]

  const libraryLabels: DriveLabelFacetCount[] = [
    { id: 't1', name: '经典收藏', color: '#ff0000', count: 5 },
    { id: 't2', name: '待看清单', count: 12 },
    { id: 't4', name: '仅索引标签', color: '#0000ff', count: 2 },
  ]

  it('merges drive tags with library counts and keeps fallback labels', () => {
    const merged = mergeTagRailItems(driveTags, libraryLabels, BLANK)
    expect(merged).toEqual([
      { id: 't1', name: '经典收藏', color: '#ff0000', sort: 2, count: 5, fromDrive: true },
      { id: 't2', name: '待看清单', color: BLANK, sort: 1, count: 12, fromDrive: true },
      { id: 't3', name: '空标签', color: '#00ff00', sort: 3, count: 0, fromDrive: true },
      { id: 't4', name: '仅索引标签', color: '#0000ff', sort: 0, count: 2, fromDrive: false },
    ])
  })

  it('sorts by works count desc then zero-count tags in filter mode', () => {
    const merged = mergeTagRailItems(driveTags, libraryLabels, BLANK)
    const filtered = filterTagRailItems(merged, { keyword: '', mode: 'filter' })
    expect(filtered.map(item => item.id)).toEqual(['t2', 't1', 't4', 't3'])
  })

  it('filters onlyWithWorks and keyword in filter mode', () => {
    const merged = mergeTagRailItems(driveTags, libraryLabels, BLANK)
    expect(
      filterTagRailItems(merged, { keyword: '', mode: 'filter', onlyWithWorks: true }).map(i => i.id),
    ).toEqual(['t2', 't1', 't4'])

    expect(
      filterTagRailItems(merged, { keyword: '收藏', mode: 'filter' }).map(i => i.id),
    ).toEqual(['t1'])
  })

  it('preserves original order in manage mode', () => {
    const merged = mergeTagRailItems(driveTags, libraryLabels, BLANK)
    const managed = filterTagRailItems(merged, { keyword: '', mode: 'manage' })
    expect(managed.map(item => item.id)).toEqual(['t1', 't2', 't3', 't4'])
  })

  it('resolves drive label name with driveTags priority and fallback', () => {
    expect(resolveDriveLabelName('t1', [{ id: 't1', name: '新名称', color: BLANK, sort: 0 }], libraryLabels)).toBe('新名称')
    expect(resolveDriveLabelName('t4', driveTags, libraryLabels)).toBe('仅索引标签')
    expect(resolveDriveLabelName('unknown-id', driveTags, libraryLabels)).toBe('unknown-id')
  })

  it('filters auto tag facets by label, category, description, or keywords', () => {
    const facets: AutoTagFacetCount[] = [
      {
        id: 'subtitle_zh',
        label: '中文字幕',
        category: 'quality',
        categoryLabel: '画质与字幕',
        dotClass: 'bg-emerald-400',
        description: '文件名含中字/-C标记',
        keywords: ['chs', 'cht'],
        count: 8,
      },
      {
        id: 'res_4k',
        label: '4K 超清',
        category: 'quality',
        categoryLabel: '画质与字幕',
        dotClass: 'bg-violet-400',
        description: '4K / 2160P',
        keywords: ['uhd'],
        count: 3,
      },
    ]

    expect(filterAutoTagFacets(facets, '')).toHaveLength(2)
    expect(filterAutoTagFacets(facets, 'chs').map(f => f.id)).toEqual(['subtitle_zh'])
    expect(filterAutoTagFacets(facets, '2160p').map(f => f.id)).toEqual(['res_4k'])
  })

  it('filters genre groups by group label or item name', () => {
    const groups: GenreGroup[] = [
      {
        key: 'outfit',
        label: '服装',
        items: [
          { name: '黑丝', count: 5 },
          { name: '制服', count: 3 },
        ],
      },
      {
        key: 'role',
        label: '角色',
        items: [
          { name: '女教师', count: 4 },
        ],
      },
    ]

    expect(filterGenreGroups(groups, '服装')).toEqual([groups[0]])
    expect(filterGenreGroups(groups, '丝')).toEqual([
      {
        key: 'outfit',
        label: '服装',
        items: [{ name: '黑丝', count: 5 }],
      },
    ])
  })
})
