import assert from 'node:assert/strict'
import test from 'node:test'
import { aggregateScores, gradeOf } from '../scripts/lib/aggregate.mjs'

test('aggregateScores: 有效帧不足返回 null', () => {
  assert.equal(aggregateScores([80, 70]), null)
  assert.equal(aggregateScores([80, Number.NaN, 70]), null)
})

test('aggregateScores: 3 帧取中位数，不丢帧', () => {
  assert.equal(aggregateScores([60, 90, 80]), 80)
})

test('aggregateScores: >=4 帧去掉最低 1 帧后取中位数（抗单帧模糊）', () => {
  // 去掉 20 后剩 [70, 80, 90] → 中位数 80
  assert.equal(aggregateScores([90, 20, 80, 70]), 80)
  // 5 帧：去掉 10 后 [70, 75, 80, 85] → (75+80)/2=77.5 → 78
  assert.equal(aggregateScores([85, 10, 75, 70, 80]), 78)
})

test('aggregateScores: 结果夹在 1–100', () => {
  assert.equal(aggregateScores([100, 100, 100]), 100)
  assert.equal(aggregateScores([0, 0, 0]), 1)
})

test('gradeOf: 阈值边界（S>=85 / A>=75 / B>=60 / 其余 C）', () => {
  assert.equal(gradeOf(85), 'S')
  assert.equal(gradeOf(84), 'A')
  assert.equal(gradeOf(75), 'A')
  assert.equal(gradeOf(74), 'B')
  assert.equal(gradeOf(60), 'B')
  assert.equal(gradeOf(59), 'C')
  assert.equal(gradeOf(1), 'C')
})
