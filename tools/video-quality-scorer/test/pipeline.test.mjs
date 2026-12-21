import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { loadScoringConfig } from '../scripts/lib/config.mjs'
import { scoreVideo } from '../scripts/lib/scoreVideo.mjs'

function hasFfmpeg() {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' })
    execFileSync('ffprobe', ['-version'], { stdio: 'ignore' })
    return true
  }
  catch {
    return false
  }
}

test('端到端：合成视频抽 3 帧并打分（无 ffmpeg 时跳过）', { skip: !hasFfmpeg() && 'ffmpeg/ffprobe not installed' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vqs-test-'))
  const file = path.join(dir, 'sample.mp4')
  try {
    execFileSync('ffmpeg', [
      '-hide_banner',
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=640x360:rate=25',
      '-t',
      '10',
      '-pix_fmt',
      'yuv420p',
      file,
    ])
    const config = loadScoringConfig()
    const result = await scoreVideo(file, { config, engine: 'cpu' })
    assert.equal(result.width, 640)
    assert.equal(result.height, 360)
    assert.equal(result.frames.length, 3, '10 秒短视频应使用 3 个采样点')
    assert.ok(['ok', 'insufficient_frames'].includes(result.status))
    if (result.status === 'ok') {
      assert.ok(result.q >= 1 && result.q <= 100)
      assert.ok(['S', 'A', 'B', 'C'].includes(result.grade))
    }
  }
  finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
