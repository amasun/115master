import fs from 'node:fs'
import path from 'node:path'

/** 断点续传账本（JSONL，每个 fid 取最后一条）；任务中断后重跑自动跳过已评分影片 */
export function loadLedger(file) {
  const map = new Map()
  if (!fs.existsSync(file))
    return map
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (!line.trim())
      continue
    try {
      const row = JSON.parse(line)
      if (row?.fid)
        map.set(String(row.fid), row)
    }
    catch {
      // 忽略损坏行
    }
  }
  return map
}

export function appendLedger(file, row) {
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true })
  fs.appendFileSync(file, `${JSON.stringify(row)}\n`, 'utf8')
}

/** 导出 fid -> { q, qAt } 精简映射，供 115master 本机桥接或其它工具静默合并 */
export function exportScores(ledger) {
  const out = {}
  for (const [fid, row] of ledger) {
    if (row.status === 'ok' && Number.isFinite(row.q))
      out[fid] = { q: row.q, ...(row.qAt ? { qAt: row.qAt } : {}) }
  }
  return out
}

export function summarize(ledger, grades) {
  const dist = { S: 0, A: 0, B: 0, C: 0, failed: 0 }
  const scored = []
  for (const row of ledger.values()) {
    if (row.status === 'ok' && Number.isFinite(row.q)) {
      dist[row.grade ?? 'C'] += 1
      scored.push(row)
    }
    else {
      dist.failed += 1
    }
  }
  scored.sort((a, b) => a.q - b.q)
  return { total: ledger.size, grades, distribution: dist, lowest: scored.slice(0, 10), highest: scored.slice(-10).reverse() }
}
