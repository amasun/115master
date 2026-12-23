import assert from 'node:assert/strict'
import test from 'node:test'
import { MAX_DESC_LENGTH, mergeQualityIntoDesc, readQualityFromDesc } from '../scripts/lib/descBlock.mjs'

const NOW = 1_800_000_000_000

test('空备注：直接生成 VIDEO 块', () => {
  const { desc, truncated } = mergeQualityIntoDesc('', { q: 88, qAt: '2026-12-21', now: NOW })
  assert.equal(truncated, false)
  assert.equal(desc, `[115M:VIDEO:v1]q=88;qAt=2026-12-21;updatedAt=${NOW}[/115M]`)
  assert.deepEqual(readQualityFromDesc(desc), { q: 88, qAt: '2026-12-21' })
})

test('保留用户手写文字与打点块，仅在末尾追加 VIDEO 块', () => {
  const original = '我的备注\n\n[115M:MARKERS:v1]\n12.5|高潮\n[/115M]'
  const { desc } = mergeQualityIntoDesc(original, { q: 70, now: NOW })
  assert.ok(desc.startsWith(original))
  assert.ok(desc.includes('[115M:VIDEO:v1]q=70;updatedAt='))
  assert.equal(readQualityFromDesc(desc)?.q, 70)
})

test('已有 VIDEO 块：保留其它键，原位替换 q/qAt/updatedAt 且幂等', () => {
  const original = [
    '前缀文字',
    '',
    '[115M:VIDEO:v1]',
    'rot=90',
    'vmaf=95.1',
    'q=50',
    'qAt=2025-01-01',
    'updatedAt=1',
    '[/115M]',
    '',
    '[115M:MARKERS:v1]',
    '1|a',
    '[/115M]',
  ].join('\n')
  const first = mergeQualityIntoDesc(original, { q: 91, qAt: '2026-12-21', now: NOW }).desc
  assert.ok(first.includes('rot=90') && first.includes('vmaf=95.1'))
  assert.ok(first.includes('[115M:MARKERS:v1]\n1|a\n[/115M]'))
  assert.ok(first.startsWith('前缀文字'))
  assert.equal(first.match(/q=/g)?.length, 1)
  assert.deepEqual(readQualityFromDesc(first), { q: 91, qAt: '2026-12-21' })
  const second = mergeQualityIntoDesc(first, { q: 91, qAt: '2026-12-21', now: NOW }).desc
  assert.equal(second, first)
})

test('超长备注：放弃写入并原样返回（绝不截断既有内容）', () => {
  const original = 'x'.repeat(MAX_DESC_LENGTH - 10)
  const result = mergeQualityIntoDesc(original, { q: 80, now: NOW })
  assert.equal(result.truncated, true)
  assert.equal(result.desc, original)
})

test('非法分数抛错', () => {
  assert.throws(() => mergeQualityIntoDesc('', { q: 0 }))
  assert.throws(() => mergeQualityIntoDesc('', { q: 101 }))
  assert.throws(() => mergeQualityIntoDesc('', { q: Number.NaN }))
})

test('无 VIDEO 块或无 q 时 readQualityFromDesc 返回 null', () => {
  assert.equal(readQualityFromDesc(''), null)
  assert.equal(readQualityFromDesc('普通备注'), null)
  assert.equal(readQualityFromDesc('[115M:VIDEO:v1]\nrot=90\n[/115M]'), null)
})

test('兼容 115 吞掉换行后的粘连格式，并重写为 `;` 分隔', () => {
  const stuck = '[115M:VIDEO:v1]rot=90vmaf=95.1q=67qAt=2026-12-23updatedAt=1798038340966[/115M]'
  assert.deepEqual(readQualityFromDesc(stuck), { q: 67, qAt: '2026-12-23' })
  const { desc } = mergeQualityIntoDesc(stuck, { q: 80, qAt: '2026-12-24', now: NOW })
  assert.equal(desc, `[115M:VIDEO:v1]rot=90;vmaf=95.1;q=80;qAt=2026-12-24;updatedAt=${NOW}[/115M]`)
  assert.deepEqual(readQualityFromDesc(desc), { q: 80, qAt: '2026-12-24' })
})
