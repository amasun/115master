#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { parseArgs } from 'node:util'
import { PACKAGE_ROOT, loadScoringConfig } from './lib/config.mjs'
import { createClient, resolveAuth } from './lib/client115.mjs'
import { mergeQualityIntoDesc } from './lib/descBlock.mjs'
import { appendLedger, exportScores, loadLedger, summarize } from './lib/ledger.mjs'
import { createTopiqWorker, detectTopiq, scoreVideo } from './lib/scoreVideo.mjs'
import { runBinary } from './lib/frames.mjs'

const HELP = `115 视频画质抽样打分工具（零外部依赖，仅需 Node >= 20 与 ffmpeg/ffprobe）

用法: node scripts/cli.mjs <命令> [选项]

命令:
  doctor              环境自检（Node / ffmpeg / 内置 115 客户端 / 凭据 / 可选 Python 引擎）
  score               对单个视频打分：--file <本地路径> | --url <直链> | --pickcode <115 pickCode>
  scan                批量扫描 115 目录并打分（默认仅出分、绝不写云端）
  report              汇总账本分布与最低/最高分影片
  export              导出 fid -> {q,qAt} 精简映射 JSON

通用选项:
  --engine <cpu|topiq|auto>   评分引擎（默认 cpu；topiq 需 Python + pyiqa；auto 自动探测）
  --frames <n>                每部抽帧数（默认 5，至少 3 才给分）
  --cookie-file <path>        115 Cookie 文件（纯文本或含 cookie 字段的 JSON）；也可用环境变量 COOKIE_115
  --python <bin>              Python 可执行文件（默认 python3）
  --json                      以 JSON 输出

scan 选项:
  --cid <id>                  目录 ID（递归扫描其下全部视频；"0" 为全盘）
  --starred                   仅扫描带星标的影片
  --labeled                   仅扫描带网盘标签的影片（与 --starred 同用表示星标或标签）
  --min-size-gb <n>           仅处理不小于该体积的影片（默认 1）
  --limit <n>                 本次最多处理几部（默认 50，作为安全上限）
  --concurrency <n>           并发数（默认 2，上限 3，防触发 115 风控）
  --ledger <path>             断点续传账本 JSONL（默认 ./quality-ledger.jsonl）
  --rescore                   忽略账本，重新评分已评分影片
  --write-desc                显式开启：把画质分无损写入 115 文件备注（默认关闭，仅本地出分）

report / export 选项:
  --ledger <path>             账本路径
  --out <path>                export 输出文件（默认 ./quality-scores.json）
`

function formatDate(d = new Date()) {
  return d.toISOString().slice(0, 10)
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

async function resolveEngine(requested, pythonBin) {
  if (requested === 'auto')
    return (await detectTopiq(pythonBin)) ? 'topiq' : 'cpu'
  if (requested !== 'cpu' && requested !== 'topiq')
    throw new Error(`未知引擎: ${requested}（可选 cpu | topiq | auto）`)
  return requested
}

async function pool(items, concurrency, worker) {
  let index = 0
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (true) {
      const i = index
      index += 1
      if (i >= items.length)
        return
      await worker(items[i], i)
    }
  })
  await Promise.all(runners)
}

function briefFrames(frames) {
  return frames.map(f => (f.valid ? f.score : `x(${f.reason})`))
}

async function cmdDoctor(values) {
  const checks = []
  const add = (name, ok, detail = '') => checks.push({ name, ok, detail })
  add('node >= 20', Number(process.versions.node.split('.')[0]) >= 20, process.version)
  for (const bin of ['ffmpeg', 'ffprobe']) {
    try {
      const { stdout } = await runBinary(bin, ['-version'], { timeoutMs: 15_000 })
      add(bin, true, stdout.toString('utf8').split('\n')[0])
    }
    catch (error) {
      add(bin, false, `未找到，请安装 ffmpeg 并加入 PATH（${error.message.slice(0, 60)}）`)
    }
  }
  add('内置 115 客户端', fs.existsSync(path.join(PACKAGE_ROOT, 'vendor', 'drive115.bundle.mjs')), 'vendor/drive115.bundle.mjs')
  try {
    loadScoringConfig()
    add('config/scoring.json', true)
  }
  catch (error) {
    add('config/scoring.json', false, error.message)
  }
  add('115 凭据', Boolean(resolveAuth({ cookieFile: values['cookie-file'] }).cookie), '仅 score --file 本地文件时可不需要')
  const topiq = await detectTopiq(values.python ?? 'python3')
  add('Python TOPIQ 引擎（可选）', topiq, topiq ? 'pyiqa 可用' : '未安装，将使用 CPU 启发式引擎')
  const required = checks.filter(c => ['node >= 20', 'ffmpeg', 'ffprobe', '内置 115 客户端', 'config/scoring.json'].includes(c.name))
  const ok = required.every(c => c.ok)
  if (values.json) {
    console.log(JSON.stringify({ ok, checks }, null, 2))
  }
  else {
    for (const c of checks)
      console.log(`${c.ok ? '✅' : '⚠️ '} ${c.name}${c.detail ? ` — ${c.detail}` : ''}`)
    console.log(ok ? '\n环境就绪。' : '\n必需项未满足，请先修复上述 ⚠️ 项。')
  }
  process.exitCode = ok ? 0 : 1
}

async function cmdScore(values, config) {
  const pythonBin = values.python ?? 'python3'
  const engine = await resolveEngine(values.engine ?? 'cpu', pythonBin)
  const frames = values.frames ? Number(values.frames) : undefined
  let input
  let headers
  let knownDuration

  let refreshUrl
  if (values.file) {
    input = path.resolve(values.file)
  }
  else if (values.url) {
    input = values.url
    headers = resolveAuth({ cookieFile: values['cookie-file'] }).cookie
      ? { Cookie: resolveAuth({ cookieFile: values['cookie-file'] }).cookie, 'User-Agent': resolveAuth({}).userAgent, 'Referer': 'https://115.com/' }
      : undefined
  }
  else if (values.pickcode) {
    const client = await createClient({ cookieFile: values['cookie-file'] })
    input = await client.getDirectUrl(values.pickcode)
    headers = client.mediaHeaders
    refreshUrl = () => client.getDirectUrl(values.pickcode)
  }
  else {
    throw new Error('score 需要 --file / --url / --pickcode 之一')
  }

  const result = await scoreVideo(input, { config, headers, engine, frames, pythonBin, duration: knownDuration, refreshUrl })
  if (values.json) {
    console.log(JSON.stringify(result, null, 2))
    return
  }
  console.log(`引擎: ${result.engine} | 分辨率: ${result.width}x${result.height} | 时长: ${Math.round(result.duration)}s${result.videoai ? ` | videoai: ${result.videoai}` : ''}`)
  console.log(`逐帧: ${briefFrames(result.frames).join(', ')}`)
  console.log(result.q !== null ? `画质评分: ${result.q} (${result.grade} 级)` : '有效帧不足，未给出评分')
}

async function cmdScan(values, config) {
  if (!values.cid)
    throw new Error('scan 需要 --cid <目录ID>')
  const pythonBin = values.python ?? 'python3'
  const engine = await resolveEngine(values.engine ?? 'cpu', pythonBin)
  const frames = values.frames ? Number(values.frames) : undefined
  const minSizeBytes = Number(values['min-size-gb'] ?? 1) * 1024 ** 3
  const limit = Math.max(1, Number(values.limit ?? 50))
  const concurrency = Math.min(config.network.maxConcurrency, Math.max(1, Number(values.concurrency ?? config.network.defaultConcurrency)))
  const ledgerPath = path.resolve(values.ledger ?? 'quality-ledger.jsonl')
  const writeDesc = Boolean(values['write-desc'])

  const starredOnly = Boolean(values.starred)
  const labeledOnly = Boolean(values.labeled)

  const client = await createClient({ cookieFile: values['cookie-file'] })
  const ledger = loadLedger(ledgerPath)
  const topiqWorker = engine === 'topiq' ? createTopiqWorker({ pythonBin }) : null
  if (topiqWorker) {
    const started = await topiqWorker.ensureStarted()
    console.error(`[scan] Python TOPIQ 常驻进程已就绪 (device=${started.device})`)
  }
  const scopeLabel = starredOnly && labeledOnly ? '星标或标签' : starredOnly ? '仅星标' : labeledOnly ? '仅标签' : '全部'
  console.error(`[scan] 引擎=${engine} 并发=${concurrency} 范围=${scopeLabel} 写备注=${writeDesc ? '是' : '否（仅本地出分）'} 账本=${ledgerPath}`)

  const all = await client.listVideos({ cid: values.cid })
  const candidates = all
    .filter(v => v.size >= minSizeBytes && !v.name.includes('.__hevc_'))
    .filter(v => (!starredOnly && !labeledOnly)
      || (starredOnly && v.starred)
      || (labeledOnly && v.labels.length > 0))
    .filter(v => values.rescore || ledger.get(v.fid)?.status !== 'ok')
    .slice(0, limit)
  console.error(`[scan] 目录内视频 ${all.length} 部，本次待评分 ${candidates.length} 部`)

  let done = 0
  try {
    await pool(candidates, concurrency, async (video) => {
      const base = { fid: video.fid, pickCode: video.pickCode, name: video.name, size: video.size, engine }
      try {
        await sleep(config.network.urlDelayMs)
        const url = await client.getDirectUrl(video.pickCode)
        const result = await scoreVideo(url, {
          config,
          headers: client.mediaHeaders,
          engine,
          frames,
          pythonBin,
          topiqWorker,
          duration: video.duration,
          refreshUrl: async () => {
            await sleep(config.network.urlDelayMs)
            return client.getDirectUrl(video.pickCode)
          },
        })
        const row = {
          ...base,
          status: result.status,
          q: result.q,
          grade: result.grade,
          width: result.width,
          height: result.height,
          duration: Math.round(result.duration),
          frames: briefFrames(result.frames),
          qAt: formatDate(),
          written: false,
        }
        if (writeDesc && result.q !== null) {
          const current = await client.getDesc(video.fid)
          const merged = mergeQualityIntoDesc(current, { q: result.q, qAt: row.qAt })
          if (merged.truncated) {
            row.writeSkipped = 'desc_too_long'
          }
          else {
            if (merged.desc !== current) {
              await client.setDesc(video.fid, merged.desc)
              await sleep(config.network.writeDelayMs)
            }
            row.written = true
          }
        }
        appendLedger(ledgerPath, row)
        ledger.set(video.fid, row)
        done += 1
        console.error(`[${done}/${candidates.length}] ${video.name} → ${result.q ?? '—'}${result.grade ? ` (${result.grade})` : ''}${row.written ? ' ✔已写入备注' : ''}`)
      }
      catch (error) {
        const row = { ...base, status: 'error', q: null, error: String(error.message).slice(0, 200), qAt: formatDate(), written: false }
        appendLedger(ledgerPath, row)
        ledger.set(video.fid, row)
        done += 1
        console.error(`[${done}/${candidates.length}] ${video.name} ✖ ${row.error}`)
      }
    })
  }
  finally {
    topiqWorker?.close()
  }

  const summary = summarize(ledger, config.grades)
  console.log(JSON.stringify({ ledger: ledgerPath, processedThisRun: candidates.length, ...summary }, null, 2))
}

function cmdReport(values, config) {
  const ledgerPath = path.resolve(values.ledger ?? 'quality-ledger.jsonl')
  const summary = summarize(loadLedger(ledgerPath), config.grades)
  console.log(JSON.stringify(summary, null, 2))
}

function cmdExport(values) {
  const ledgerPath = path.resolve(values.ledger ?? 'quality-ledger.jsonl')
  const out = path.resolve(values.out ?? 'quality-scores.json')
  const scores = exportScores(loadLedger(ledgerPath))
  fs.writeFileSync(out, `${JSON.stringify(scores, null, 2)}\n`, 'utf8')
  console.log(`已导出 ${Object.keys(scores).length} 条 → ${out}`)
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      'file': { type: 'string' },
      'url': { type: 'string' },
      'pickcode': { type: 'string' },
      'cid': { type: 'string' },
      'engine': { type: 'string' },
      'frames': { type: 'string' },
      'python': { type: 'string' },
      'cookie-file': { type: 'string' },
      'min-size-gb': { type: 'string' },
      'starred': { type: 'boolean', default: false },
      'labeled': { type: 'boolean', default: false },
      'limit': { type: 'string' },
      'concurrency': { type: 'string' },
      'ledger': { type: 'string' },
      'out': { type: 'string' },
      'rescore': { type: 'boolean', default: false },
      'write-desc': { type: 'boolean', default: false },
      'json': { type: 'boolean', default: false },
      'help': { type: 'boolean', short: 'h', default: false },
    },
  })
  const cmd = positionals[0]
  if (values.help || !cmd) {
    console.log(HELP)
    return
  }
  const config = loadScoringConfig()
  if (cmd === 'doctor')
    return cmdDoctor(values)
  if (cmd === 'score')
    return cmdScore(values, config)
  if (cmd === 'scan')
    return cmdScan(values, config)
  if (cmd === 'report')
    return cmdReport(values, config)
  if (cmd === 'export')
    return cmdExport(values)
  throw new Error(`未知命令: ${cmd}\n\n${HELP}`)
}

main().catch((error) => {
  console.error(`错误: ${error.message}`)
  process.exitCode = 1
})
