import type { LibraryEntry } from '../types'
import { describe, expect, it } from 'vitest'
import {
  addEntriesToMediaPlaylist,
  applyBatchPlaylistSelection,
  buildPlaylistMembershipIndex,
  clearMediaPlaylistItemsRecord,
  createMediaPlaylistRecord,
  deleteMediaPlaylistRecord,
  mergeMediaPlaylists,
  parsePlaylistViewId,
  removeEntriesFromMediaPlaylist,
  sanitizeMediaPlaylists,
  toggleMediaPlaylistPinned,
  updateMediaPlaylistRecord,
} from '../playlistStore'

function makeEntry(mediaKey: string, fids: string[]): LibraryEntry {
  return {
    mediaKey,
    kind: mediaKey.startsWith('movie:') ? 'movie' : 'jav',
    meta: null,
    files: fids.map(fid => ({
      fid,
      cid: 'c1',
      pickCode: `pk_${fid}`,
      name: `${mediaKey}.mp4`,
      size: 1000,
      duration: 600,
      mtime: 100,
    })),
    latestMtime: 100,
    markerCount: 0,
    totalSize: 1000,
    maxDuration: 600,
    starred: false,
    driveLabels: [],
  }
}

describe('playlistStore', () => {
  it('parses playlist view id safely', () => {
    expect(parsePlaylistViewId('playlist:pl_1')).toBe('pl_1')
    expect(parsePlaylistViewId('playlist:   ')).toBeNull()
    expect(parsePlaylistViewId('section:sec_1')).toBeNull()
    expect(parsePlaylistViewId('all')).toBeNull()
  })

  it('supports non-exclusive multi-playlist membership and CRUD lifecycle', () => {
    const e1 = makeEntry('jav:SSIS-001', ['f1'])
    const e2 = makeEntry('movie:tmdb:100', ['f2'])

    const res1 = createMediaPlaylistRecord([], { name: '周末待看', description: '跨库片单', entries: [e1] }, 1000)
    const res2 = createMediaPlaylistRecord(res1.playlists, { name: '精选高分', entries: [e1, e2] }, 2000)

    expect(res1.created).not.toBeNull()
    expect(res2.created).not.toBeNull()
    expect(res2.playlists).toHaveLength(2)

    const p1 = res2.playlists[0]!
    const p2 = res2.playlists[1]!
    const membership = buildPlaylistMembershipIndex(res2.playlists, [e1, e2])
    expect(membership.playlistsByMediaKey.get('jav:SSIS-001')?.map(p => p.id)).toEqual([p1.id, p2.id])
    expect(membership.resolvedEntriesByPlaylistId.get(p2.id)?.map(e => e.mediaKey)).toEqual([
      'jav:SSIS-001',
      'movie:tmdb:100',
    ])

    const updated = updateMediaPlaylistRecord(res2.playlists, p1.id, { name: '新片单名', description: '' }, 3000)
    expect(updated[0]?.name).toBe('新片单名')
    expect(updated[0]?.description).toBeUndefined()

    const cleared = clearMediaPlaylistItemsRecord(updated, p1.id, 4000)
    expect(cleared[0]?.items).toEqual([])

    const deleted = deleteMediaPlaylistRecord(cleared, p1.id)
    expect(deleted.map(p => p.id)).toEqual([p2.id])
  })

  it('recovers entry membership by fid fallback when mediaKey changes after scraping or rebinding', () => {
    const unscraped = makeEntry('file:f100', ['f100'])
    const { playlists, created } = createMediaPlaylistRecord([], {
      name: '待刮削收藏',
      entries: [unscraped],
    }, 1000)
    expect(created).not.toBeNull()

    const scraped = makeEntry('jav:SSIS-001', ['f100'])
    const membership = buildPlaylistMembershipIndex(playlists, [scraped])
    expect(membership.entryKeysByPlaylistId.get(created!.id)?.has('jav:SSIS-001')).toBe(true)
    expect(membership.playlistsByMediaKey.get('jav:SSIS-001')?.map(p => p.id)).toEqual([created!.id])

    const reAdded = addEntriesToMediaPlaylist(playlists, created!.id, [scraped], 2000)
    expect(reAdded.addedCount).toBe(0)
    expect(reAdded.playlists[0]?.items).toHaveLength(1)
    expect(reAdded.playlists[0]?.items[0]?.mediaKey).toBe('jav:SSIS-001')

    const removed = removeEntriesFromMediaPlaylist(reAdded.playlists, created!.id, [scraped], 3000)
    expect(removed.removedCount).toBe(1)
    expect(removed.playlists[0]?.items).toEqual([])
  })

  it('applies batch selection changes across multiple playlists', () => {
    const e1 = makeEntry('jav:SSIS-001', ['f1'])
    const e2 = makeEntry('jav:SSIS-002', ['f2'])
    const r1 = createMediaPlaylistRecord([], { name: 'P1', entries: [e1] }, 1000)
    const r2 = createMediaPlaylistRecord(r1.playlists, { name: 'P2', entries: [e1, e2] }, 2000)
    const p1Id = r2.playlists[0]!.id
    const p2Id = r2.playlists[1]!.id

    const next = applyBatchPlaylistSelection(
      r2.playlists,
      [e1, e2],
      [
        { playlistId: p1Id, action: 'add' },
        { playlistId: p2Id, action: 'remove' },
      ],
      3000,
    )
    expect(next[0]?.items.map(i => i.mediaKey)).toEqual(['jav:SSIS-001', 'jav:SSIS-002'])
    expect(next[1]?.items).toEqual([])
  })

  it('merges local and incoming playlists losslessly without duplicating items', () => {
    const local = sanitizeMediaPlaylists([
      {
        id: 'pl_shared',
        name: '旧名',
        items: [{ mediaKey: 'jav:A-1', fids: ['f1'], addedAt: 100 }],
        createdAt: 100,
        updatedAt: 200,
      },
      {
        id: 'pl_local',
        name: '本地片单',
        items: [{ mediaKey: 'jav:B-1', addedAt: 120 }],
        createdAt: 120,
        updatedAt: 120,
      },
    ])
    const incoming = sanitizeMediaPlaylists([
      {
        id: 'pl_shared',
        name: '新名',
        description: '同步说明',
        items: [
          { mediaKey: 'jav:A-1', fids: ['f2'], addedAt: 150 },
          { mediaKey: 'movie:tmdb:99', fids: ['f9'], addedAt: 300 },
        ],
        createdAt: 100,
        updatedAt: 500,
      },
      {
        id: 'pl_remote',
        name: '远端片单',
        items: [{ mediaKey: 'jav:C-1', addedAt: 400 }],
        createdAt: 400,
        updatedAt: 400,
      },
    ])

    const merged = mergeMediaPlaylists(local, incoming)
    expect(merged.map(p => p.id)).toEqual(['pl_shared', 'pl_local', 'pl_remote'])
    expect(merged[0]?.name).toBe('新名')
    expect(merged[0]?.description).toBe('同步说明')
    expect(merged[0]?.items).toEqual([
      { mediaKey: 'jav:A-1', fids: ['f1', 'f2'], addedAt: 100 },
      { mediaKey: 'movie:tmdb:99', fids: ['f9'], addedAt: 300 },
    ])
  })

  it('supports pinning playlists to the main sider area and preserving pinned state across merge', () => {
    const created = createMediaPlaylistRecord([], { name: '置顶精选', pinnedToSider: true }, 1000)
    expect(created.created?.pinnedToSider).toBe(true)

    const toggledOff = toggleMediaPlaylistPinned(created.playlists, created.created!.id, 2000)
    expect(toggledOff.pinned).toBe(false)
    expect(toggledOff.playlists[0]?.pinnedToSider).toBeUndefined()

    const toggledOn = toggleMediaPlaylistPinned(toggledOff.playlists, created.created!.id, 3000)
    expect(toggledOn.pinned).toBe(true)
    expect(toggledOn.playlists[0]?.pinnedToSider).toBe(true)

    const sanitized = sanitizeMediaPlaylists([
      { ...toggledOn.playlists[0]!, pinnedToSider: false as unknown as boolean },
    ])
    expect(sanitized[0]?.pinnedToSider).toBeUndefined()

    const merged = mergeMediaPlaylists(
      toggledOff.playlists,
      toggledOn.playlists,
    )
    expect(merged[0]?.pinnedToSider).toBe(true)
  })
})
