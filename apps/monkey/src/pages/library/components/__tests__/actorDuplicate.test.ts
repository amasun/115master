// @vitest-environment jsdom
import type { IndexedVideo, LibraryEntry } from '@/utils/mediaIndex'
import { describe, expect, it } from 'vitest'
import { selectSmartRedundantFids } from '@/utils/mediaIndex'
import { analyzeActorDuplicateGroups } from '../actorDuplicate'

function makeVideo(overrides: Partial<IndexedVideo> & { fid: string, cid: string, name: string }): IndexedVideo {
  return {
    pickCode: `pc-${overrides.fid}`,
    avNumber: null,
    size: 1024 * 1024 * 1024,
    duration: 3600,
    mtime: 1_700_000_000,
    ...overrides,
  }
}

function makeEntry(mediaKey: string, files: IndexedVideo[], avNumber?: string): LibraryEntry {
  return {
    mediaKey,
    kind: 'jav',
    externalId: avNumber,
    meta: null,
    files: files.map(file => ({
      fid: file.fid,
      cid: file.cid,
      pickCode: file.pickCode,
      ...(file.sha1 ? { sha1: file.sha1 } : {}),
      name: file.name,
      size: file.size,
      duration: file.duration,
      mtime: file.mtime,
      ...(file.starred ? { starred: true } : {}),
    })),
    latestMtime: files[0]?.mtime ?? 0,
    markerCount: 0,
    totalSize: files.reduce((sum, f) => sum + f.size, 0),
    maxDuration: files.reduce((max, f) => Math.max(max, f.duration), 0),
    starred: files.some(f => Boolean(f.starred)),
    driveLabels: [],
  }
}

describe('analyzeActorDuplicateGroups', () => {
  it('detects sha1 and avNumber duplicates strictly within the actor scope', () => {
    const a1 = makeVideo({ fid: 'a1', cid: 'c1', name: 'SSIS-001.mp4', avNumber: 'SSIS-001', sha1: 'same-sha', size: 2_000_000_000 })
    const a2 = makeVideo({ fid: 'a2', cid: 'c2', name: 'SSIS-001-copy.mp4', avNumber: 'SSIS-001', sha1: 'same-sha', size: 2_000_000_000 })
    const a3 = makeVideo({ fid: 'a3', cid: 'c3', name: 'SSIS-002-1080p.mp4', avNumber: 'SSIS-002', sha1: 's1', size: 3_000_000_000 })
    const a4 = makeVideo({ fid: 'a4', cid: 'c4', name: 'SSIS-002-720p.mp4', avNumber: 'SSIS-002', sha1: 's2', size: 1_200_000_000 })

    /** 属于其他演员的重复文件，不应出现在当前演员结果中 */
    const other1 = makeVideo({ fid: 'o1', cid: 'c5', name: 'IPX-100.mp4', avNumber: 'IPX-100', sha1: 'other-sha' })
    const other2 = makeVideo({ fid: 'o2', cid: 'c6', name: 'IPX-100-copy.mp4', avNumber: 'IPX-100', sha1: 'other-sha' })

    const actorEntries = [
      makeEntry('jav:SSIS001', [a1, a2], 'SSIS-001'),
      makeEntry('jav:SSIS002', [a3, a4], 'SSIS-002'),
    ]

    const groups = analyzeActorDuplicateGroups(actorEntries, [a1, a2, a3, a4, other1, other2])

    expect(groups).toHaveLength(2)
    expect(groups.map(g => g.kind).sort()).toEqual(['avNumber', 'sha1'])
    expect(groups.flatMap(g => g.files.map(f => f.fid)).sort()).toEqual(['a1', 'a2', 'a3', 'a4'])
  })

  it('supports smart redundant selection while skipping suspected multi-part groups', () => {
    const v1 = makeVideo({ fid: 'v1', cid: 'c1', name: 'SSIS-010-4K.mp4', avNumber: 'SSIS-010', sha1: 'h1', size: 4_000_000_000 })
    const v2 = makeVideo({ fid: 'v2', cid: 'c2', name: 'SSIS-010.mp4', avNumber: 'SSIS-010', sha1: 'h2', size: 1_500_000_000 })
    const cd1 = makeVideo({ fid: 'cd1', cid: 'c3', name: 'SSIS-020-CD1.mp4', avNumber: 'SSIS-020', sha1: 'h3', size: 1_800_000_000 })
    const cd2 = makeVideo({ fid: 'cd2', cid: 'c3', name: 'SSIS-020-CD2.mp4', avNumber: 'SSIS-020', sha1: 'h4', size: 1_700_000_000 })

    const actorEntries = [
      makeEntry('jav:SSIS010', [v1, v2], 'SSIS-010'),
      makeEntry('jav:SSIS020', [cd1, cd2], 'SSIS-020'),
    ]

    const groups = analyzeActorDuplicateGroups(actorEntries, [v1, v2, cd1, cd2])
    const { fids, skippedMultiPart } = selectSmartRedundantFids(groups)

    expect(skippedMultiPart).toBe(1)
    expect(Array.from(fids)).toEqual(['v2'])
  })

  it('respects manualMultiPartMap and manualNotMultiPartKeys inside actor duplicate analysis', () => {
    const m1 = makeVideo({ fid: 'm1', cid: 'c1', name: 'SSIS-030-A.mp4', avNumber: 'SSIS-030', sha1: 'hm1', size: 2_000_000_000 })
    const m2 = makeVideo({ fid: 'm2', cid: 'c2', name: 'SSIS-030-B.mp4', avNumber: 'SSIS-030', sha1: 'hm2', size: 2_100_000_000 })
    const e1 = makeVideo({ fid: 'e1', cid: 'c3', name: '01.mp4', avNumber: 'SSIS-040', sha1: 'he1', size: 1_500_000_000 })
    const e2 = makeVideo({ fid: 'e2', cid: 'c3', name: '02.mp4', avNumber: 'SSIS-040', sha1: 'he2', size: 1_600_000_000 })

    const actorEntries = [
      makeEntry('jav:SSIS030', [m1, m2], 'SSIS-030'),
      makeEntry('jav:SSIS040', [e1, e2], 'SSIS-040'),
    ]

    const defaultGroups = analyzeActorDuplicateGroups(actorEntries, [m1, m2, e1, e2])
    expect(defaultGroups.map(g => g.mediaKey)).toEqual(['jav:SSIS030'])

    const overriddenGroups = analyzeActorDuplicateGroups(
      actorEntries,
      [m1, m2, e1, e2],
      undefined,
      { 'jav:SSIS030': ['m1', 'm2'] },
      ['jav:SSIS040'],
    )
    expect(overriddenGroups.map(g => g.mediaKey)).toEqual(['jav:SSIS040'])
  })
})
