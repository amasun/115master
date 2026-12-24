import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import test from 'node:test'
import { aggregateScores } from '../scripts/lib/aggregate.mjs'
import { isHdrStream } from '../scripts/lib/frames.mjs'
import { applyCambiPenalty, calibrateScore, createTopiqWorker } from '../scripts/lib/scoreVideo.mjs'

test('createTopiqWorker: 常驻进程握手、串行队列与关闭', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vqs-worker-'))
  const mockScript = path.join(tmpDir, 'mock_worker.mjs')
  fs.writeFileSync(mockScript, `
import readline from 'node:readline'
console.log(JSON.stringify({ ready: true, device: 'cuda', metric: 'topiq_nr' }))
const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity })
rl.on('line', (line) => {
  const req = JSON.parse(line)
  const scores = (req.images || []).map((_, i) => 80 + i)
  console.log(JSON.stringify({ id: req.id, scores, metric: req.metric, device: 'cuda' }))
})
`, 'utf8')

  const worker = createTopiqWorker({
    pythonBin: process.execPath,
    scriptPath: mockScript,
    startupTimeoutMs: 5000,
    inferTimeoutMs: 5000,
  })
  try {
    const info = await worker.ensureStarted()
    assert.equal(info.device, 'cuda')
    const [r1, r2] = await Promise.all([
      worker.infer(['a.png', 'b.png']),
      worker.infer(['c.png']),
    ])
    assert.deepEqual(r1.scores, [80, 81])
    assert.deepEqual(r2.scores, [80])
  }
  finally {
    worker.close()
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})

test('calibrateScore: 分段线性校准与边界钳位', () => {
  const anchors = [[20, 20], [35, 45], [44, 60], [54, 75], [64, 85], [78, 96]]
  assert.equal(calibrateScore(35, anchors), 45)
  assert.equal(calibrateScore(44, anchors), 60)
  assert.equal(calibrateScore(54, anchors), 75)
  assert.equal(calibrateScore(64, anchors), 85)
  assert.equal(calibrateScore(49, anchors), 67.5)
  assert.equal(calibrateScore(0, anchors), 0)
  assert.equal(calibrateScore(95, anchors), 100)
  assert.equal(calibrateScore(54, anchors, 10), 85)
  assert.equal(calibrateScore(78, anchors, 10), 100)
})

test('aggregateScores: topK 取最清晰 Top-K 帧均值', () => {
  assert.equal(aggregateScores([12, 38, 66, 75, 81, 86, 87, 67], { minValid: 3, topK: 3 }), 85)
  assert.equal(aggregateScores([40, 50], { minValid: 3, topK: 3 }), null)
})

test('isHdrStream: 识别 PQ / HLG 为 HDR，BT.709 为非 HDR', () => {
  assert.equal(isHdrStream({ colorTransfer: 'smpte2084' }), true)
  assert.equal(isHdrStream({ colorTransfer: 'arib-std-b67' }), true)
  assert.equal(isHdrStream({ colorTransfer: 'bt709' }), false)
  assert.equal(isHdrStream({}), false)
})

test('applyCambiPenalty: 0 色带不扣分，高色带按 alpha 扣分且封顶 maxPenalty', () => {
  const cfg = { enabled: true, alpha: 1.5, maxPenalty: 8 }
  assert.equal(applyCambiPenalty(90, 0, cfg), 90)
  assert.equal(applyCambiPenalty(80, 3.68, cfg), 74)
  assert.equal(applyCambiPenalty(80, 10, cfg), 72)
  assert.equal(applyCambiPenalty(80, 5, { enabled: false, alpha: 1.5, maxPenalty: 8 }), 80)
  assert.equal(applyCambiPenalty(80, null, cfg), 80)
  assert.equal(applyCambiPenalty(null, 3, cfg), null)
})
