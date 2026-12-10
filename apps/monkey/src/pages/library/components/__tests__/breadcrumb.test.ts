import { describe, expect, it } from 'vitest'
import { buildLibraryBreadcrumbs, resolveDetailBreadcrumbLabel } from '../breadcrumb'

describe('buildLibraryBreadcrumbs', () => {
  it('renders single current root on all works wall', () => {
    expect(buildLibraryBreadcrumbs({
      routeName: 'library',
      view: 'all',
      count: 120,
    })).toEqual([
      {
        key: 'root',
        label: '番号影视',
        current: true,
        count: 120,
      },
    ])
  })

  it('uses wall target for root when entering detail directly from all works', () => {
    expect(buildLibraryBreadcrumbs({
      routeName: 'library-detail',
      view: 'all',
      detailLabel: 'SSIS-001',
      count: 120,
    })).toEqual([
      {
        key: 'root',
        label: '番号影视',
        current: false,
        target: { kind: 'wall' },
      },
      {
        key: 'detail',
        label: 'SSIS-001',
        title: 'SSIS-001',
        current: true,
      },
    ])
  })

  it('builds breadcrumbs for actors wall and standalone tags page', () => {
    expect(buildLibraryBreadcrumbs({
      routeName: 'library-actors',
      view: 'all',
      count: 42,
    })).toEqual([
      { key: 'actors', label: '演员', count: 42, current: true },
    ])

    expect(buildLibraryBreadcrumbs({
      routeName: 'library-tags',
      view: 'all',
      count: 9,
    })).toEqual([
      { key: 'root', label: '番号影视', current: false, target: { kind: 'root' } },
      { key: 'tags', label: '标签管理', count: 9, current: true },
    ])

    expect(buildLibraryBreadcrumbs({
      routeName: 'library-cleanup',
      view: 'all',
      count: 4,
    })).toEqual([
      { key: 'root', label: '番号影视', current: false, target: { kind: 'root' } },
      { key: 'cleanup', label: '去重与清理', count: 4, current: true },
    ])

    expect(buildLibraryBreadcrumbs({
      routeName: 'library',
      view: 'history',
      count: 6,
    })).toEqual([
      { key: 'root', label: '番号影视', current: false, target: { kind: 'root' } },
      { key: 'view:history', label: '观看历史', count: 6, current: true },
    ])
  })

  it('builds breadcrumbs for actor wall and actor detail', () => {
    expect(buildLibraryBreadcrumbs({
      routeName: 'library',
      view: 'all',
      actor: '三上悠亚',
      count: 18,
    })).toEqual([
      { key: 'root', label: '番号影视', current: false, target: { kind: 'root' } },
      { key: 'actor:三上悠亚', label: '三上悠亚', title: '演员：三上悠亚', count: 18, current: true },
    ])

    expect(buildLibraryBreadcrumbs({
      routeName: 'library-detail',
      view: 'all',
      actor: '三上悠亚',
      detailLabel: 'SSIS-001',
    })).toEqual([
      { key: 'root', label: '番号影视', current: false, target: { kind: 'root' } },
      {
        key: 'actor:三上悠亚',
        label: '三上悠亚',
        title: '演员：三上悠亚',
        current: false,
        target: { kind: 'scope', keep: ['actor'] },
      },
      { key: 'detail', label: 'SSIS-001', title: 'SSIS-001', current: true },
    ])

    expect(buildLibraryBreadcrumbs({
      routeName: 'library',
      view: 'all',
      breadcrumbOrigin: 'actors',
      actor: '三上悠亚',
      count: 18,
    })).toEqual([
      { key: 'actors', label: '演员', current: false, target: { kind: 'actors' } },
      { key: 'actor:三上悠亚', label: '三上悠亚', title: '演员：三上悠亚', count: 18, current: true },
    ])

    expect(buildLibraryBreadcrumbs({
      routeName: 'library-detail',
      view: 'all',
      breadcrumbOrigin: 'actors',
      actor: '三上悠亚',
      detailLabel: 'SSIS-001',
    })).toEqual([
      { key: 'actors', label: '演员', current: false, target: { kind: 'actors' } },
      {
        key: 'actor:三上悠亚',
        label: '三上悠亚',
        title: '演员：三上悠亚',
        current: false,
        target: { kind: 'scope', keep: ['actor'] },
      },
      { key: 'detail', label: 'SSIS-001', title: 'SSIS-001', current: true },
    ])
  })

  it('builds breadcrumbs for tag and view filters into detail', () => {
    expect(buildLibraryBreadcrumbs({
      routeName: 'library-detail',
      view: 'all',
      driveLabelId: 't1',
      driveLabelName: '经典收藏',
      detailLabel: 'SSIS-001',
    })).toEqual([
      { key: 'root', label: '番号影视', current: false, target: { kind: 'root' } },
      {
        key: 'driveLabel:t1',
        label: '经典收藏',
        title: '标签：经典收藏',
        current: false,
        target: { kind: 'scope', keep: ['driveLabel'] },
      },
      { key: 'detail', label: 'SSIS-001', title: 'SSIS-001', current: true },
    ])

    expect(buildLibraryBreadcrumbs({
      routeName: 'library-detail',
      view: 'starred',
      detailLabel: 'SSIS-001',
    })).toEqual([
      { key: 'root', label: '番号影视', current: false, target: { kind: 'root' } },
      {
        key: 'view:starred',
        label: '星标收藏',
        current: false,
        target: { kind: 'scope', keep: ['view'] },
      },
      { key: 'detail', label: 'SSIS-001', title: 'SSIS-001', current: true },
    ])
  })

  it('preserves cumulative scope keep arrays when multiple filters are active', () => {
    expect(buildLibraryBreadcrumbs({
      routeName: 'library-detail',
      view: 'starred',
      driveLabelId: 't1',
      driveLabelName: '经典收藏',
      actor: '三上悠亚',
      detailLabel: 'SSIS-001',
    })).toEqual([
      { key: 'root', label: '番号影视', current: false, target: { kind: 'root' } },
      {
        key: 'view:starred',
        label: '星标收藏',
        current: false,
        target: { kind: 'scope', keep: ['view'] },
      },
      {
        key: 'driveLabel:t1',
        label: '经典收藏',
        title: '标签：经典收藏',
        current: false,
        target: { kind: 'scope', keep: ['view', 'driveLabel'] },
      },
      {
        key: 'actor:三上悠亚',
        label: '三上悠亚',
        title: '演员：三上悠亚',
        current: false,
        target: { kind: 'scope', keep: ['view', 'driveLabel', 'actor'] },
      },
      { key: 'detail', label: 'SSIS-001', title: 'SSIS-001', current: true },
    ])
  })

  it('uses 院线影视 as root breadcrumb in cinema view', () => {
    expect(buildLibraryBreadcrumbs({
      routeName: 'library',
      view: 'cinema',
      count: 45,
    })).toEqual([
      {
        key: 'view:cinema',
        label: '院线影视',
        current: true,
        count: 45,
      },
    ])

    expect(buildLibraryBreadcrumbs({
      routeName: 'library-detail',
      view: 'cinema',
      detailLabel: 'Dune',
    })).toEqual([
      {
        key: 'view:cinema',
        label: '院线影视',
        current: false,
        target: { kind: 'wall' },
      },
      {
        key: 'detail',
        label: 'Dune',
        title: 'Dune',
        current: true,
      },
    ])

    expect(buildLibraryBreadcrumbs({
      routeName: 'library-detail',
      view: 'cinema',
      genre: '科幻',
      detailLabel: 'Dune',
    })).toEqual([
      {
        key: 'view:cinema',
        label: '院线影视',
        current: false,
        target: { kind: 'scope', keep: ['view'] },
      },
      {
        key: 'genre:科幻',
        label: '科幻',
        title: '题材：科幻',
        current: false,
        target: { kind: 'scope', keep: ['view', 'genre'] },
      },
      {
        key: 'detail',
        label: 'Dune',
        title: 'Dune',
        current: true,
      },
    ])
  })

  it('prefers movie/tv title over raw tmdb/douban externalId in detail breadcrumb', () => {
    expect(resolveDetailBreadcrumbLabel({
      kind: 'movie',
      externalId: 'tmdb:movie:438631',
      meta: { title: '沙丘' } as never,
      files: [{ name: 'Dune.2021.mp4' } as never],
    })).toBe('沙丘')

    expect(resolveDetailBreadcrumbLabel({
      kind: 'tv',
      externalId: 'douban:3001114',
      meta: null,
      files: [{ name: 'Breaking.Bad.S01E01.mp4' } as never],
    })).toBe('Breaking.Bad.S01E01.mp4')

    expect(resolveDetailBreadcrumbLabel({
      kind: 'jav',
      externalId: 'SSIS-001',
      meta: { title: '标题' } as never,
      files: [{ name: 'SSIS-001.mp4' } as never],
    })).toBe('SSIS-001')
  })

  it('builds breadcrumb for autoTag filter', () => {
    expect(buildLibraryBreadcrumbs({
      routeName: 'library',
      view: 'all',
      autoTag: 'uncensored_ltx',
      count: 15,
    })).toEqual([
      { key: 'root', label: '番号影视', current: false, target: { kind: 'root' } },
      {
        key: 'autoTag:uncensored_ltx',
        label: 'LTX 去码',
        title: '智能标签：LTX 去码',
        current: true,
        count: 15,
      },
    ])
  })

  it('builds breadcrumb for custom playlist view', () => {
    expect(buildLibraryBreadcrumbs({
      routeName: 'library',
      view: 'playlist:pl_1',
      playlistName: '周末待看',
      count: 6,
    })).toEqual([
      { key: 'root', label: '番号影视', current: false, target: { kind: 'root' } },
      {
        key: 'view:playlist:pl_1',
        label: '片单：周末待看',
        current: true,
        count: 6,
      },
    ])
  })
})
