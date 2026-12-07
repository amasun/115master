import type { DuplicateGroup } from '../duplicateScoring'
import type { JunkScannerDriveApi } from '../junkScanner'
import type { IndexedVideo } from '../types'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/utils/drive115Instance', () => ({
  drive115: {
    file: {
      getFilesWithFallback: vi.fn(),
      searchFiles: vi.fn(),
    },
  },
}))

const { detectAdVideos, isAdLibraryEntry, isAdVideo } = await import('../adVideoDetect')
const { applyDedupeKeepStrategy, selectSmartRedundantFids } = await import('../duplicateScoring')
const { scanDriveJunkFiles } = await import('../junkScanner')
const {
  mergeNonJunkWhitelists,
  removeNonJunkFiles,
  replaceNonJunkFolders,
  resolveEffectiveNonJunkCids,
  sanitizeNonJunkWhitelist,
  upsertNonJunkFiles,
  upsertNonJunkFolders,
} = await import('../nonJunkStore')

function makeVideo(overrides: Partial<IndexedVideo> = {}): IndexedVideo {
  return {
    fid: 'fid-1',
    cid: 'cid-1',
    pickCode: 'pc-1',
    name: 'short_clip.mp4',
    avNumber: null,
    size: 5 * 1024 * 1024,
    duration: 20,
    mtime: 1700000000,
    ...overrides,
  }
}

describe('nonJunkStore & whitelist exclusions', () => {
  it('sanitizes whitelist and rejects root cid 0 or malformed records', () => {
    const cleaned = sanitizeNonJunkWhitelist({
      files: {
        f1: { fid: 'f1', cid: 'c1', name: 'sample.mp4', addedAt: 100 },
        bad: null,
      },
      folders: {
        0: { cid: '0', name: '根目录', path: '根目录', addedAt: 50 },
        c1: { cid: 'c1', name: '收藏短片', path: '根目录 / 收藏短片', addedAt: 200 },
      },
    })

    expect(Object.keys(cleaned.files)).toEqual(['f1'])
    expect(Object.keys(cleaned.folders)).toEqual(['c1'])
    expect(cleaned.folders.c1?.path).toBe('根目录 / 收藏短片')
  })

  it('supports upsert, remove, replace, and lossless merge', () => {
    const step1 = upsertNonJunkFiles(
      { files: {}, folders: {} },
      [{ fid: 'f1', cid: 'c1', name: 'a.mp4' }, { fid: 'f2', cid: 'c2', name: 'b.mp4' }],
      100,
    ).state
    const step2 = upsertNonJunkFolders(
      step1,
      [{ cid: '0', name: 'root' }, { cid: 'c1', name: '短片', path: '根目录 / 短片' }],
      200,
    ).state

    const removed = removeNonJunkFiles(step2, ['f2']).state
    expect(Object.keys(removed.files)).toEqual(['f1'])

    const replaced = replaceNonJunkFolders(removed, [
      { cid: 'c1', name: '短片', path: '根目录 / 短片' },
      { cid: 'c3', name: '花絮', path: '根目录 / 花絮' },
    ], 300)
    expect(replaced.folders.c1?.addedAt).toBe(200)
    expect(replaced.folders.c3?.addedAt).toBe(300)

    const merged = mergeNonJunkWhitelists(
      {
        files: { f1: { fid: 'f1', cid: 'c1', name: 'a.mp4', addedAt: 100 } },
        folders: { c1: { cid: 'c1', name: '短片', path: '根目录 / 短片', addedAt: 100 } },
      },
      {
        files: { f2: { fid: 'f2', cid: 'c2', name: 'b.mp4', addedAt: 150 } },
        folders: { c3: { cid: 'c3', name: '花絮', path: '根目录 / 花絮', addedAt: 150 } },
      },
    )
    expect(Object.keys(merged.files).sort()).toEqual(['f1', 'f2'])
    expect(Object.keys(merged.folders).sort()).toEqual(['c1', 'c3'])
  })

  it('resolves nested subfolders via ancestorCids and fullPath prefix without including root 0', () => {
    const pathMap = new Map([
      ['0', { cid: '0', fullPath: '根目录' }],
      ['c1', { cid: 'c1', fullPath: '根目录 / 个人收藏', ancestorCids: ['0', 'c1'] }],
      ['c2', { cid: 'c2', fullPath: '根目录 / 个人收藏 / 2025', ancestorCids: ['0', 'c1', 'c2'] }],
      ['c3', { cid: 'c3', fullPath: '根目录 / 个人收藏 / 2025 / 特辑' }],
      ['c4', { cid: 'c4', fullPath: '根目录 / 其他目录', ancestorCids: ['0', 'c4'] }],
    ])

    const effective = resolveEffectiveNonJunkCids(
      { c1: { cid: 'c1', name: '个人收藏', path: '根目录 / 个人收藏', addedAt: 100 } },
      pathMap,
    )

    expect(effective.has('c1')).toBe(true)
    expect(effective.has('c2')).toBe(true)
    expect(effective.has('c3')).toBe(true)
    expect(effective.has('c4')).toBe(false)
    expect(effective.has('0')).toBe(false)
  })

  it('excludes whitelisted videos and folders from isAdVideo, detectAdVideos, and isAdLibraryEntry', () => {
    const shortClip = makeVideo({ fid: 'f-short', cid: 'c-sub', name: 'clip.mp4' })
    const keywordClip = makeVideo({ fid: 'f-kw', cid: 'c-other', name: '最新地址_宣传.mp4', size: 30 * 1024 * 1024, duration: 1200 })

    expect(isAdVideo(shortClip, { maxDurationSec: 90, maxSizeMB: 50 })).toBe(true)
    expect(isAdVideo(keywordClip, { maxDurationSec: 90, maxSizeMB: 50 })).toBe(true)

    expect(isAdVideo(shortClip, { excludedCids: new Set(['c-sub']), maxDurationSec: 90, maxSizeMB: 50 })).toBe(false)
    expect(isAdVideo(keywordClip, { excludedFids: new Set(['f-kw']), maxDurationSec: 90, maxSizeMB: 50 })).toBe(false)

    expect(isAdLibraryEntry({ files: [shortClip] }, { excludedCids: new Set(['c-sub']) })).toBe(false)

    const detected = detectAdVideos([shortClip, keywordClip], {
      excludedFids: new Set(['f-kw']),
      excludedCids: new Set(['c-sub']),
      maxDurationSec: 90,
      maxSizeMB: 50,
    })
    expect(detected).toHaveLength(0)
  })

  it('clears allAdJunk and restores keep-1 recommendation when duplicate group contains whitelisted file or folder', () => {
    const group: DuplicateGroup = {
      id: 'sha1:ad',
      kind: 'sha1',
      title: '宣传视频.mp4',
      key: 'sha1-1',
      totalSize: 20 * 1024 * 1024,
      reclaimableSize: 20 * 1024 * 1024,
      suspectedMultiPart: false,
      allAdJunk: true,
      files: [
        {
          ...makeVideo({ fid: 'f1', cid: 'c1', name: '宣传视频.mp4', size: 10 * 1024 * 1024, mtime: 200 }),
          mediaKey: 'file:f1',
          keepScore: 30,
          keepReasons: [],
          recommendedKeep: false,
          markerCount: 0,
        },
        {
          ...makeVideo({ fid: 'f2', cid: 'c2', name: '宣传视频_copy.mp4', size: 10 * 1024 * 1024, mtime: 100 }),
          mediaKey: 'file:f2',
          keepScore: 20,
          keepReasons: [],
          recommendedKeep: false,
          markerCount: 0,
        },
      ],
    }

    const updated = applyDedupeKeepStrategy([group], { excludedFids: new Set(['f1']) })
    expect(updated[0]?.allAdJunk).toBeUndefined()
    expect(updated[0]?.files[0]?.recommendedKeep).toBe(true)
    expect(updated[0]?.files[1]?.recommendedKeep).toBe(false)

    const smart = selectSmartRedundantFids([group], { excludedCids: new Set(['c2']) })
    expect(smart.adJunkGroupCount).toBe(0)
    expect(Array.from(smart.fids)).toEqual(['f2'])
  })

  it('skips whitelisted files and empty folders during scanDriveJunkFiles', async () => {
    const api: JunkScannerDriveApi = {
      searchFiles: vi.fn().mockResolvedValue({
        state: true,
        data: [
          { fc: 1, fid: 'j1', cid: 'c-safe', n: 'readme.txt', s: 120, te: 100 },
          { fc: 1, fid: 'j2', cid: 'c-junk', n: 'promo.txt', s: 120, te: 100 },
        ],
      }) as unknown as JunkScannerDriveApi['searchFiles'],
      getFilesWithFallback: vi.fn().mockImplementation(async (params: { cid: string }) => {
        if (params.cid === '0') {
          return {
            state: true,
            count: 2,
            data: [
              { fc: 0, cid: 'empty-safe', n: '保留空目录', te: 100 },
              { fc: 0, cid: 'empty-del', n: '待删空目录', te: 100 },
            ],
          }
        }
        return { state: true, count: 0, data: [] }
      }) as unknown as JunkScannerDriveApi['getFilesWithFallback'],
    }

    const items = await scanDriveJunkFiles({
      suffixes: ['txt'],
      includeEmptyFolders: true,
      excludedCids: new Set(['c-safe', 'empty-safe']),
      pageDelayMs: 0,
      driveApi: api,
    })

    expect(items.map(item => item.fid).sort()).toEqual(['empty-del', 'j2'])
  })
})
