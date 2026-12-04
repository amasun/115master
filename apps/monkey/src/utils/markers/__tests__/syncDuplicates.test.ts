import type { MarkerDoc } from '../types'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createDoc } from '../core'
import { mergeMarkersAcrossFiles, syncMarkersAcrossFiles } from '../syncDuplicates'

const {
  mockGetDoc,
  mockSaveDoc,
  mockGetFileDesc,
  mockSetFileDesc,
} = vi.hoisted(() => ({
  mockGetDoc: vi.fn(),
  mockSaveDoc: vi.fn(),
  mockGetFileDesc: vi.fn(),
  mockSetFileDesc: vi.fn(),
}))

vi.mock('@/utils/cache/markerStore', () => ({
  markerStore: {
    getDoc: mockGetDoc,
    saveDoc: mockSaveDoc,
  },
}))

vi.mock('@/utils/drive115Instance', () => ({
  drive115: {
    file: {
      getFileDesc: mockGetFileDesc,
      setFileDesc: mockSetFileDesc,
    },
  },
}))

describe('mergeMarkersAcrossFiles', () => {
  it('合并分散在多个视频中的打点并按时间升序排列', () => {
    const docA: MarkerDoc = {
      ...createDoc({ pickCode: 'pc-a' }, 1000),
      markers: [
        { id: 'a1', time: 120, label: '高潮1', createdAt: 1000, updatedAt: 1000 },
      ],
    }
    const docB: MarkerDoc = {
      ...createDoc({ pickCode: 'pc-b' }, 1000),
      markers: [
        { id: 'b1', time: 30, label: '开场', createdAt: 1000, updatedAt: 1000 },
        { id: 'b2', time: 240, label: '结尾', createdAt: 1000, updatedAt: 1000 },
      ],
    }

    const merged = mergeMarkersAcrossFiles([docA, docB, null])
    expect(merged.map(m => [m.time, m.label])).toEqual([
      [30, '开场'],
      [120, '高潮1'],
      [240, '结尾'],
    ])
  })

  it('仅单个视频有打点时也能正确提取并忽略已删除墓碑', () => {
    const docA: MarkerDoc = {
      ...createDoc({ pickCode: 'pc-a' }, 1000),
      markers: [
        { id: 'a1', time: 15, label: '片段A', createdAt: 1000, updatedAt: 1000 },
        { id: 'a2', time: 45, label: '已删除', createdAt: 1000, updatedAt: 2000, deleted: true },
      ],
    }

    const merged = mergeMarkersAcrossFiles([docA, createDoc({ pickCode: 'pc-b' }, 1000)])
    expect(merged).toHaveLength(1)
    expect(merged[0].time).toBe(15)
    expect(merged[0].label).toBe('片段A')
  })

  it('0.1 秒容差内去重时优先保留非空标签并补全 endTime', () => {
    const docA: MarkerDoc = {
      ...createDoc({ pickCode: 'pc-a' }, 1000),
      markers: [
        { id: 'a1', time: 60.02, label: '', endTime: 75, createdAt: 1000, updatedAt: 3000 },
      ],
    }
    const docB: MarkerDoc = {
      ...createDoc({ pickCode: 'pc-b' }, 1000),
      markers: [
        { id: 'b1', time: 60.04, label: '经典桥段', createdAt: 1000, updatedAt: 2000 },
      ],
    }

    const merged = mergeMarkersAcrossFiles([docA, docB])
    expect(merged).toHaveLength(1)
    expect(merged[0].label).toBe('经典桥段')
    expect(merged[0].endTime).toBe(75)
  })
})

describe('syncMarkersAcrossFiles', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockSaveDoc.mockResolvedValue(undefined)
    mockSetFileDesc.mockResolvedValue({ state: true })
  })

  it('合并本地与远端打点并无损写回所有文件的本地缓存与 115 备注', async () => {
    const localDocs: Record<string, MarkerDoc | null> = {
      'pc-1': {
        ...createDoc({ pickCode: 'pc-1', fileId: 'f1' }, 1000),
        markers: [{ id: 'm1', time: 10, label: '本地打点', createdAt: 1000, updatedAt: 1000 }],
      },
      'pc-2': null,
      'pc-3': null,
    }
    const remoteDescs: Record<string, string> = {
      f1: '画质最优版本',
      f2: '备用版本\n\n[115M:MARKERS:v1]\n50|云端打点\n[/115M]',
      f3: '[115M:MARKERS:v1]\n10|本地打点\n50|云端打点\n[/115M]',
    }

    mockGetDoc.mockImplementation(async (pickCode: string) => localDocs[pickCode] ?? null)
    mockGetFileDesc.mockImplementation(async ({ file_id }: { file_id: string }) => ({
      state: true,
      desc: remoteDescs[file_id] ?? '',
    }))

    const result = await syncMarkersAcrossFiles([
      { fid: 'f1', pickCode: 'pc-1', name: 'v1.mp4', duration: 600 },
      { fid: 'f2', pickCode: 'pc-2', name: 'v2.mp4', duration: 600 },
      { fid: 'f3', pickCode: 'pc-3', name: 'v3.mp4', duration: 600 },
    ])

    expect(result.totalFiles).toBe(3)
    expect(result.mergedCount).toBe(2)
    expect(result.syncedFiles).toBe(2)
    expect(result.skippedFiles).toBe(1)
    expect(result.failedFiles).toBe(0)
    expect(result.truncatedFiles).toBe(0)
    expect(mockSaveDoc).toHaveBeenCalledTimes(3)
    expect(mockSetFileDesc).toHaveBeenCalledTimes(2)

    expect(mockSetFileDesc).toHaveBeenCalledWith({
      file_id: 'f1',
      file_desc: '画质最优版本\n\n[115M:MARKERS:v1]\n10|本地打点\n50|云端打点\n[/115M]',
    })
    expect(mockSetFileDesc).toHaveBeenCalledWith({
      file_id: 'f2',
      file_desc: '备用版本\n\n[115M:MARKERS:v1]\n10|本地打点\n50|云端打点\n[/115M]',
    })
  })

  it('所有文件均无打点时不写回远端备注', async () => {
    mockGetDoc.mockResolvedValue(null)
    mockGetFileDesc.mockResolvedValue({ state: true, desc: '普通备注' })

    const result = await syncMarkersAcrossFiles([
      { fid: 'f1', pickCode: 'pc-1' },
      { fid: 'f2', pickCode: 'pc-2' },
    ])

    expect(result.mergedCount).toBe(0)
    expect(result.syncedFiles).toBe(0)
    expect(result.skippedFiles).toBe(2)
    expect(mockSaveDoc).not.toHaveBeenCalled()
    expect(mockSetFileDesc).not.toHaveBeenCalled()
  })
})
