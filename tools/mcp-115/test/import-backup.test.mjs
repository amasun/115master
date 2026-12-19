import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
// eslint-disable-next-line test/no-import-node-test
import { describe, it } from 'node:test'
import { gzipSync } from 'node:zlib'
import { buildLibraryIndexFromBackupData, readBackupArchiveManifest } from '../import-backup.mjs'

function createSampleBakFile(dir, data) {
  const magic = Buffer.from([0x31, 0x31, 0x35, 0x4D, 0x42, 0x41, 0x4B, 0x02])
  const manifest = {
    schemaVersion: 2,
    exportedAt: 1700000000,
    appVersion: '2.8.60',
    data,
    blobs: [],
  }
  const gz = gzipSync(Buffer.from(JSON.stringify(manifest), 'utf8'))
  const header = Buffer.alloc(13)
  magic.copy(header, 0)
  header[8] = 0x01
  header.writeUInt32LE(gz.length, 9)

  const filePath = path.join(dir, 'sample.115bak')
  fs.writeFileSync(filePath, Buffer.concat([header, gz, Buffer.from('trailing-blob-bytes')]))
  return filePath
}

describe('mcp-115 import-backup', () => {
  it('readBackupArchiveManifest 与 buildLibraryIndexFromBackupData 完整提取刮削索引、演员性别、收藏与打点', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-115-bak-test-'))
    try {
      const bakPath = createSampleBakFile(tmpDir, {
        videoIndex: {
          schemaVersion: 1,
          items: [
            {
              fid: '101',
              cid: '10',
              pickCode: 'pc101',
              name: 'SSIS-001.mp4',
              avNumber: 'SSIS-001',
              size: 2_500_000_000,
              starred: true,
            },
            {
              fid: '202',
              cid: '20',
              pickCode: 'pc202',
              name: 'NoMeta.mp4',
              avNumber: null,
              size: 500_000_000,
              starred: false,
            },
          ],
        },
        javMeta: {
          'SSIS-001': {
            number: 'SSIS-001',
            title: 'SSIS-001 示例',
            date: '2023-05-01',
            genres: ['单体作品'],
            actors: [
              { name: '鬼头桃菜', sex: 1 },
              { name: '吉村卓', sex: 0 },
              { name: '覆写演员', sex: 1 },
            ],
          },
        },
        cinemaMeta: {},
        markers: {
          pc101: {
            pickCode: 'pc101',
            fileId: '101',
            markers: [{ id: 'm1', time: 10 }, { id: 'm2', time: 20 }],
          },
        },
        libraryPrefs: {
          '115Master_library_actor_merges_v1': JSON.stringify([
            { id: 'g1', canonical: '三上悠亚', aliases: ['鬼头桃菜'], updatedAt: 1 },
          ]),
          '115Master_library_favorite_actors': JSON.stringify(['三上悠亚']),
          '115Master_library_actor_gender_overrides': JSON.stringify({ 覆写演员: 0 }),
        },
      })

      const manifest = readBackupArchiveManifest(bakPath)
      const index = buildLibraryIndexFromBackupData(manifest.data)

      assert.equal(index.entries.length, 2)
      assert.deepEqual(index.actorAliases, { 三上悠亚: ['鬼头桃菜'] })
      assert.deepEqual(index.favoriteActors, ['三上悠亚'])
      assert.deepEqual(index.actorGenders, {
        鬼头桃菜: 'female',
        吉村卓: 'male',
        覆写演员: 'male',
      })

      const ssis = index.entries.find(e => e.externalId === 'SSIS-001')
      assert.ok(ssis)
      assert.equal(ssis.year, 2023)
      assert.equal(ssis.starred, true)
      assert.equal(ssis.marked, true)
      assert.equal(ssis.markerCount, 2)
      assert.deepEqual(ssis.actors, ['鬼头桃菜', '吉村卓', '覆写演员'])
    }
    finally {
      fs.rmSync(tmpDir, { recursive: true, force: true })
    }
  })
})
