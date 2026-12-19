#!/usr/bin/env node
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'

const ARCHIVE_MAGIC = Buffer.from([0x31, 0x31, 0x35, 0x4D, 0x42, 0x41, 0x4B, 0x02])
const ARCHIVE_HEADER_SIZE = 13
const FLAG_GZIP = 0x01

function normalizeKey(value) {
  return String(value ?? '').trim().replace(/\s+/g, '').toLowerCase()
}

function parseJsonPref(libraryPrefs, key, fallback) {
  try {
    const raw = libraryPrefs?.[key]
    if (typeof raw !== 'string' || !raw.trim())
      return fallback
    return JSON.parse(raw)
  }
  catch {
    return fallback
  }
}

/** 仅读取 .115bak v2 归档头与 Manifest JSON（不加载末尾图片 Blob 段） */
export function readBackupArchiveManifest(bakPath) {
  if (!bakPath)
    throw new Error('请提供 .115bak 备份文件路径')

  const fd = fs.openSync(bakPath, 'r')
  try {
    const stat = fs.fstatSync(fd)
    if (stat.size < ARCHIVE_HEADER_SIZE)
      throw new Error('归档文件头不完整')

    const header = Buffer.alloc(ARCHIVE_HEADER_SIZE)
    fs.readSync(fd, header, 0, ARCHIVE_HEADER_SIZE, 0)
    if (!header.subarray(0, ARCHIVE_MAGIC.length).equals(ARCHIVE_MAGIC))
      throw new Error('不是有效的 115Master .115bak v2 归档文件')

    const flags = header[ARCHIVE_MAGIC.length]
    const manifestLen = header.readUInt32LE(ARCHIVE_MAGIC.length + 1)
    if (manifestLen <= 0 || ARCHIVE_HEADER_SIZE + manifestLen > stat.size)
      throw new Error('归档文件头长度异常，文件可能已损坏')

    const manifestBuf = Buffer.alloc(manifestLen)
    fs.readSync(fd, manifestBuf, 0, manifestLen, ARCHIVE_HEADER_SIZE)
    const plainBuf = (flags & FLAG_GZIP) !== 0 ? gunzipSync(manifestBuf) : manifestBuf
    const manifest = JSON.parse(plainBuf.toString('utf8'))
    if (!manifest || typeof manifest !== 'object' || !manifest.data)
      throw new Error('归档 Manifest 结构无效')
    return manifest
  }
  finally {
    fs.closeSync(fd)
  }
}

function resolveJavMeta(item, javMeta, manualAvBindings) {
  const manual = manualAvBindings?.[item.fid]
  const candidates = []
  if (manual)
    candidates.push(String(manual).trim(), String(manual).trim().toUpperCase())
  if (item.avNumber)
    candidates.push(String(item.avNumber).trim(), String(item.avNumber).trim().toUpperCase())

  for (const key of candidates) {
    if (key && javMeta[key])
      return { key, meta: javMeta[key] }
  }
  return null
}

function resolveCinemaMeta(item, cinemaMeta) {
  const directKeys = [item.fid, item.pickCode, `fid:${item.fid}`].filter(Boolean).map(String)
  for (const key of directKeys) {
    if (cinemaMeta[key])
      return { key, meta: cinemaMeta[key] }
  }
  return null
}

function extractYear(dateStr) {
  if (!dateStr)
    return undefined
  const m = String(dateStr).match(/(\d{4})/)
  return m ? Number(m[1]) : undefined
}

/** 从 .115bak manifest.data 构建兼容 mcp-115 的 library-index.json 结构 */
export function buildLibraryIndexFromBackupData(data = {}) {
  const libraryPrefs = data.libraryPrefs && typeof data.libraryPrefs === 'object' ? data.libraryPrefs : {}
  const javMeta = data.javMeta && typeof data.javMeta === 'object' ? data.javMeta : {}
  const cinemaMeta = data.cinemaMeta && typeof data.cinemaMeta === 'object' ? data.cinemaMeta : {}
  const manualAvBindings = parseJsonPref(libraryPrefs, '115Master_library_manual_av_bindings_v1', {})

  // 1. 演员合并/曾用名
  const actorAliases = {}
  const mergeGroups = parseJsonPref(libraryPrefs, '115Master_library_actor_merges_v1', [])
  const knownActorNames = new Set()
  if (Array.isArray(mergeGroups)) {
    for (const group of mergeGroups) {
      const canonical = String(group?.canonical ?? '').trim()
      if (!canonical)
        continue
      knownActorNames.add(canonical)
      const aliases = Array.from(new Set(
        (Array.isArray(group?.aliases) ? group.aliases : [])
          .map(a => String(a ?? '').trim())
          .filter(Boolean),
      ))
      for (const alias of aliases)
        knownActorNames.add(alias)
      if (aliases.length > 0)
        actorAliases[canonical] = aliases
    }
  }

  // 2. 收藏演员
  const rawFavorites = parseJsonPref(libraryPrefs, '115Master_library_favorite_actors', [])
  const favoriteActors = Array.isArray(rawFavorites)
    ? Array.from(new Set(rawFavorites.map(a => String(a ?? '').trim()).filter(Boolean)))
    : []
  for (const fav of favoriteActors)
    knownActorNames.add(fav)

  // 3. 男女演员性别（先汇总刮削源 actor.sex 投票，再应用手动覆写）
  const sexVotesByName = new Map()
  for (const metaMap of [javMeta, cinemaMeta]) {
    for (const meta of Object.values(metaMap)) {
      for (const actor of meta?.actors ?? []) {
        const name = String(actor?.name ?? '').trim()
        if (!name)
          continue
        knownActorNames.add(name)
        if (actor.sex === 0 || actor.sex === 1) {
          const votes = sexVotesByName.get(name) ?? { female: 0, male: 0 }
          if (actor.sex === 1)
            votes.female += 1
          else
            votes.male += 1
          sexVotesByName.set(name, votes)
        }
      }
    }
  }

  const actorGenders = {}
  for (const [name, votes] of sexVotesByName.entries())
    actorGenders[name] = votes.male > votes.female ? 'male' : 'female'

  const rawOverrides = parseJsonPref(libraryPrefs, '115Master_library_actor_gender_overrides', {})
  if (rawOverrides && typeof rawOverrides === 'object' && !Array.isArray(rawOverrides)) {
    const ovByKey = new Map()
    for (const [rawKey, sex] of Object.entries(rawOverrides)) {
      if (sex !== 0 && sex !== 1)
        continue
      const gender = sex === 0 ? 'male' : 'female'
      const nk = normalizeKey(rawKey)
      if (nk)
        ovByKey.set(nk, gender)
      if (rawKey.trim())
        actorGenders[rawKey.trim()] = gender
    }
    for (const name of knownActorNames) {
      const overridden = ovByKey.get(normalizeKey(name))
      if (overridden)
        actorGenders[name] = overridden
    }
  }

  // 4. 打点计数索引
  const markerByPickCode = new Map()
  const markerByFileId = new Map()
  for (const [key, doc] of Object.entries(data.markers && typeof data.markers === 'object' ? data.markers : {})) {
    const count = Array.isArray(doc?.markers) ? doc.markers.length : 0
    if (count <= 0)
      continue
    if (doc?.pickCode)
      markerByPickCode.set(String(doc.pickCode), count)
    else if (key)
      markerByPickCode.set(String(key), count)
    if (doc?.fileId)
      markerByFileId.set(String(doc.fileId), count)
  }

  // 5. 聚合视频条目
  const items = Array.isArray(data.videoIndex?.items) ? data.videoIndex.items : []
  const byMediaKey = new Map()

  for (const item of items) {
    if (!item || !item.fid)
      continue
    const isCinema = item.libraryCategory === 'cinema'
    const cinemaHit = isCinema ? resolveCinemaMeta(item, cinemaMeta) : null
    const javHit = !isCinema ? resolveJavMeta(item, javMeta, manualAvBindings) : null

    let mediaKey = `file:${item.fid}`
    let kind = isCinema ? 'cinema' : 'jav'
    let externalId = item.avNumber ? String(item.avNumber).trim().toUpperCase() : undefined
    let title = String(item.name || item.fid)
    let year
    let actors = []
    let genres = []

    if (cinemaHit) {
      const m = cinemaHit.meta
      kind = 'cinema'
      externalId = m.externalId ? String(m.externalId) : undefined
      mediaKey = `cinema:${externalId || cinemaHit.key}`
      title = m.title || title
      year = typeof m.year === 'number' ? m.year : extractYear(m.date)
      actors = (m.actors ?? []).map(a => String(a?.name ?? '').trim()).filter(Boolean)
      genres = [...(m.genres ?? [])]
    }
    else if (javHit) {
      const m = javHit.meta
      kind = 'jav'
      externalId = m.number || javHit.key
      mediaKey = `jav:${externalId}`
      title = m.title || externalId || title
      year = extractYear(m.date)
      actors = (m.actors ?? []).map(a => String(a?.name ?? '').trim()).filter(Boolean)
      genres = [...(m.genres ?? [])]
    }
    else if (externalId) {
      mediaKey = `jav:${externalId}`
    }

    const fileRecord = {
      fid: String(item.fid),
      cid: String(item.cid ?? ''),
      pickCode: String(item.pickCode ?? ''),
      name: String(item.name ?? ''),
      size: Number(item.size) || 0,
    }
    const fileMarkerCount = (fileRecord.pickCode ? markerByPickCode.get(fileRecord.pickCode) : undefined)
      ?? markerByFileId.get(fileRecord.fid)
      ?? 0

    const existing = byMediaKey.get(mediaKey)
    if (existing) {
      existing.files.push(fileRecord)
      existing.starred = existing.starred || Boolean(item.starred)
      existing.markerCount += fileMarkerCount
      existing.marked = existing.markerCount > 0
    }
    else {
      byMediaKey.set(mediaKey, {
        mediaKey,
        ...(externalId ? { externalId } : {}),
        title,
        kind,
        ...(year ? { year } : {}),
        actors,
        genres,
        starred: Boolean(item.starred),
        marked: fileMarkerCount > 0,
        markerCount: fileMarkerCount,
        files: [fileRecord],
      })
    }
  }

  return {
    version: 1,
    updatedAt: Date.now(),
    actorAliases,
    actorGenders,
    favoriteActors,
    entries: Array.from(byMediaKey.values()),
  }
}

function printHelp() {
  console.log(`从 115master 导出的 .115bak 备份包离线生成 MCP library-index.json

用法:
  node import-backup.mjs <backup.115bak> [--out <path>]

选项:
  --out <path>   指定输出文件路径（默认: ~/.115-mcp/library-index.json）
  -h, --help     显示帮助信息`)
}

function parseCliArgs(argv) {
  const defaultConfig = process.env.MCP_115_CONFIG
    ?? path.join(os.homedir(), '.115-mcp', 'config.json')
  const opts = {
    bakPath: null,
    outPath: path.join(path.dirname(defaultConfig), 'library-index.json'),
    help: false,
  }

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '-h' || arg === '--help') {
      opts.help = true
    }
    else if (arg === '--out') {
      const next = argv[++i]
      if (!next)
        throw new Error('--out 需要提供输出路径')
      opts.outPath = next
    }
    else if (arg.startsWith('--out=')) {
      opts.outPath = arg.slice('--out='.length)
    }
    else if (!opts.bakPath) {
      opts.bakPath = arg
    }
    else {
      throw new Error(`未知参数：${arg}`)
    }
  }
  return opts
}

function runCli() {
  const opts = parseCliArgs(process.argv.slice(2))
  if (opts.help) {
    printHelp()
    return
  }
  if (!opts.bakPath) {
    printHelp()
    process.exitCode = 1
    return
  }

  const manifest = readBackupArchiveManifest(opts.bakPath)
  const index = buildLibraryIndexFromBackupData(manifest.data)

  fs.mkdirSync(path.dirname(opts.outPath), { recursive: true })
  fs.writeFileSync(opts.outPath, JSON.stringify(index), { encoding: 'utf8', mode: 0o600 })

  let markedEntries = 0
  let totalMarkers = 0
  for (const e of index.entries) {
    if (e.marked)
      markedEntries += 1
    totalMarkers += e.markerCount || 0
  }

  console.log(JSON.stringify({
    ok: true,
    outPath: opts.outPath,
    entryCount: index.entries.length,
    actorAliasesCount: Object.keys(index.actorAliases).length,
    favoriteActorCount: index.favoriteActors.length,
    actorGendersTotal: Object.keys(index.actorGenders).length,
    markedEntries,
    totalMarkers,
  }, null, 2))
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    runCli()
  }
  catch (err) {
    console.error(`[115-mcp] 导入失败：${err instanceof Error ? err.message : String(err)}`)
    process.exitCode = 1
  }
}
