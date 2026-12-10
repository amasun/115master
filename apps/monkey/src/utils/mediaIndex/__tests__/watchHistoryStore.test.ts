import type { LibraryEntry } from '../types'
import { describe, expect, it } from 'vitest'
import {
  buildWatchHistoryIndex,
  formatRelativeWatchTime,
  MAX_WATCH_HISTORY_ITEMS,
  removeWatchHistoryRecords,
  sanitizeWatchHistory,
  upsertWatchHistoryRecord,
} from '../watchHistoryStore'

function makeEntry(mediaKey: string, files: Array<{ fid: string, pickCode: string }>): LibraryEntry {
  return {
    mediaKey,
    kind: 'jav',
    externalId: mediaKey.toUpperCase(),
    meta: null,
    files: files.map(file => ({
      fid: file.fid,
      cid: '1',
      pickCode: file.pickCode,
      name: `${file.pickCode}.mp4`,
      size: 1024,
      duration: 3600,
      mtime: 1700000000,
    })),
    latestMtime: 1700000000,
    markerCount: 0,
    totalSize: 1024,
    maxDuration: 3600,
    starred: false,
    driveLabels: [],
  }
}

describe('watchHistoryStore', () => {
  it('sanitizes, dedupes by pickCode, sorts newest first, and caps length', () => {
    const raw = [
      { pickCode: ' ', watchedAt: 100 },
      { pickCode: 'pc1', watchedAt: 1000, fid: 'f1', lastTime: 30 },
      { pickCode: 'pc1', watchedAt: 2000, lastTime: 90, duration: 1200 },
      { pickCode: 'pc2', watchedAt: 3000, fid: 'f2', name: 'movie.mp4' },
    ]
    const sanitized = sanitizeWatchHistory(raw)
    expect(sanitized).toHaveLength(2)
    expect(sanitized[0].pickCode).toBe('pc2')
    expect(sanitized[1]).toEqual({
      pickCode: 'pc1',
      fid: 'f1',
      watchedAt: 2000,
      lastTime: 90,
      duration: 1200,
    })

    const overflow = Array.from({ length: MAX_WATCH_HISTORY_ITEMS + 20 }, (_, i) => ({
      pickCode: `pc-${i}`,
      watchedAt: i + 1,
    }))
    const capped = sanitizeWatchHistory(overflow)
    expect(capped).toHaveLength(MAX_WATCH_HISTORY_ITEMS)
    expect(capped[0].pickCode).toBe(`pc-${MAX_WATCH_HISTORY_ITEMS + 19}`)
  })

  it('upserts records, moves re-watched items to front, and preserves omitted metadata', () => {
    const step1 = upsertWatchHistoryRecord([], {
      pickCode: 'pc1',
      fid: 'f1',
      name: 'ssis-001.mp4',
      watchedAt: 1000,
      duration: 3600,
      lastTime: 120,
    })
    const step2 = upsertWatchHistoryRecord(step1, {
      pickCode: 'pc2',
      fid: 'f2',
      watchedAt: 2000,
    })
    const step3 = upsertWatchHistoryRecord(step2, {
      pickCode: 'pc1',
      watchedAt: 3000,
      lastTime: 480,
    })

    expect(step3.map(item => item.pickCode)).toEqual(['pc1', 'pc2'])
    expect(step3[0]).toEqual({
      pickCode: 'pc1',
      fid: 'f1',
      name: 'ssis-001.mp4',
      watchedAt: 3000,
      lastTime: 480,
      duration: 3600,
    })
  })

  it('removes records by pickCode or fid', () => {
    const records = [
      { pickCode: 'pc1', fid: 'f1', watchedAt: 3000 },
      { pickCode: 'pc2', fid: 'f2', watchedAt: 2000 },
      { pickCode: 'pc3', fid: 'f3', watchedAt: 1000 },
    ]
    const next = removeWatchHistoryRecords(records, new Set(['pc1']), new Set(['f3']))
    expect(next.map(item => item.pickCode)).toEqual(['pc2'])
  })

  it('builds watch history index matching pickCode and falling back to fid', () => {
    const entries = [
      makeEntry('ssis-001', [{ fid: 'f1', pickCode: 'pc1' }]),
      makeEntry('ssis-002', [{ fid: 'f2', pickCode: 'pc2-new' }]),
    ]
    const records = [
      { pickCode: 'pc2-old', fid: 'f2', watchedAt: 5000, lastTime: 100 },
      { pickCode: 'pc1', watchedAt: 4000, lastTime: 200 },
      { pickCode: 'missing', watchedAt: 3000 },
    ]

    const index = buildWatchHistoryIndex(records, entries)
    expect(Array.from(index.entryKeys)).toEqual(['ssis-002', 'ssis-001'])
    expect(index.orderMap.get('ssis-002')).toBe(0)
    expect(index.orderMap.get('ssis-001')).toBe(1)
    expect(index.latestRecordByMediaKey.get('ssis-002')?.pickCode).toBe('pc2-old')
  })

  it('formats relative watch times across ranges', () => {
    const now = new Date('2026-12-10T12:00:00Z').getTime()
    expect(formatRelativeWatchTime(now - 20_000, now)).toBe('刚刚')
    expect(formatRelativeWatchTime(now - 15 * 60_000, now)).toBe('15 分钟前')
    expect(formatRelativeWatchTime(now - 3 * 3600_000, now)).toBe('3 小时前')
    expect(formatRelativeWatchTime(now - 30 * 3600_000, now)).toBe('昨天')
    expect(formatRelativeWatchTime(now - 5 * 86400_000, now)).toBe('5 天前')
  })
})
