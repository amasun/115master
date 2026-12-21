/**
 * 稳健聚合多帧得分：
 * - 有效帧不足 `minValid` 时返回 null（拒绝给出不可靠分数）
 * - 有效帧 >= `dropLowestAt` 时去掉最低 1 帧（防止单帧运动模糊/失焦拉低全片）
 * - 取剩余帧中位数，四舍五入并夹到 1–100
 */
export function aggregateScores(scores, { minValid = 3, dropLowestAt = 4 } = {}) {
  const valid = scores.filter(s => Number.isFinite(s)).sort((a, b) => a - b)
  if (valid.length < minValid)
    return null
  const kept = valid.length >= dropLowestAt ? valid.slice(1) : valid
  const mid = Math.floor(kept.length / 2)
  const median = kept.length % 2 === 1 ? kept[mid] : (kept[mid - 1] + kept[mid]) / 2
  return Math.min(100, Math.max(1, Math.round(median)))
}

/** 分数 → 等级（S>=85 / A>=75 / B>=60 / 其余 C，阈值来自 config/scoring.json） */
export function gradeOf(score, grades = { S: 85, A: 75, B: 60 }) {
  if (score >= grades.S)
    return 'S'
  if (score >= grades.A)
    return 'A'
  if (score >= grades.B)
    return 'B'
  return 'C'
}
