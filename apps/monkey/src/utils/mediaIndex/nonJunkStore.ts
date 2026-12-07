export const NON_JUNK_WHITELIST_STORAGE_KEY = '115Master_library_non_junk_whitelist_v1'

export interface NonJunkFileRecord {
  fid: string
  cid?: string
  name: string
  addedAt: number
}

export interface NonJunkFolderRecord {
  cid: string
  name: string
  path: string
  addedAt: number
}

export interface NonJunkWhitelistState {
  files: Record<string, NonJunkFileRecord>
  folders: Record<string, NonJunkFolderRecord>
}

export interface NonJunkFolderPathHint {
  cid: string
  fullPath: string
  ancestorCids?: readonly string[]
}

export function createEmptyNonJunkWhitelist(): NonJunkWhitelistState {
  return { files: {}, folders: {} }
}

function normalizeId(raw: unknown): string {
  if (typeof raw !== 'string' && typeof raw !== 'number')
    return ''
  return String(raw).trim()
}

function normalizeText(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim() : ''
}

function normalizeAddedAt(raw: unknown): number {
  return typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? raw : 0
}

/** 校验并清洗持久化非垃圾白名单状态（自动过滤无效或根目录条目） */
export function sanitizeNonJunkWhitelist(raw: unknown): NonJunkWhitelistState {
  if (typeof raw !== 'object' || raw === null)
    return createEmptyNonJunkWhitelist()

  const record = raw as Record<string, unknown>
  const files: Record<string, NonJunkFileRecord> = {}
  const folders: Record<string, NonJunkFolderRecord> = {}

  if (typeof record.files === 'object' && record.files !== null) {
    for (const [rawKey, rawVal] of Object.entries(record.files as Record<string, unknown>)) {
      if (typeof rawVal !== 'object' || rawVal === null)
        continue
      const item = rawVal as Record<string, unknown>
      const fid = normalizeId(item.fid || rawKey)
      if (!fid)
        continue
      const cid = normalizeId(item.cid)
      const name = normalizeText(item.name) || fid
      files[fid] = {
        fid,
        ...(cid ? { cid } : {}),
        name,
        addedAt: normalizeAddedAt(item.addedAt),
      }
    }
  }

  if (typeof record.folders === 'object' && record.folders !== null) {
    for (const [rawKey, rawVal] of Object.entries(record.folders as Record<string, unknown>)) {
      if (typeof rawVal !== 'object' || rawVal === null)
        continue
      const item = rawVal as Record<string, unknown>
      const cid = normalizeId(item.cid || rawKey)
      if (!cid || cid === '0')
        continue
      const name = normalizeText(item.name) || `目录 ${cid}`
      const path = normalizeText(item.path) || name
      folders[cid] = {
        cid,
        name,
        path,
        addedAt: normalizeAddedAt(item.addedAt),
      }
    }
  }

  return { files, folders }
}

/** 无损合并本地与导入的非垃圾白名单（同 key 取较新记录并补全空字段） */
export function mergeNonJunkWhitelists(
  local: NonJunkWhitelistState,
  incoming: NonJunkWhitelistState,
): NonJunkWhitelistState {
  const files: Record<string, NonJunkFileRecord> = { ...local.files }
  for (const [fid, item] of Object.entries(incoming.files)) {
    const existing = files[fid]
    if (!existing) {
      files[fid] = item
      continue
    }
    const useIncoming = item.addedAt >= existing.addedAt
    const primary = useIncoming ? item : existing
    const secondary = useIncoming ? existing : item
    files[fid] = {
      fid,
      ...(primary.cid || secondary.cid ? { cid: primary.cid || secondary.cid } : {}),
      name: primary.name || secondary.name || fid,
      addedAt: Math.max(existing.addedAt, item.addedAt),
    }
  }

  const folders: Record<string, NonJunkFolderRecord> = { ...local.folders }
  for (const [cid, item] of Object.entries(incoming.folders)) {
    if (!cid || cid === '0')
      continue
    const existing = folders[cid]
    if (!existing) {
      folders[cid] = item
      continue
    }
    const useIncoming = item.addedAt >= existing.addedAt
    const primary = useIncoming ? item : existing
    const secondary = useIncoming ? existing : item
    folders[cid] = {
      cid,
      name: primary.name || secondary.name || `目录 ${cid}`,
      path: primary.path || secondary.path || primary.name || secondary.name || `目录 ${cid}`,
      addedAt: Math.max(existing.addedAt, item.addedAt),
    }
  }

  return { files, folders }
}

/** 批量将视频文件加入非垃圾白名单 */
export function upsertNonJunkFiles(
  state: NonJunkWhitelistState,
  inputs: ReadonlyArray<{ fid: string, cid?: string, name?: string }>,
  now = Date.now(),
): { state: NonJunkWhitelistState, addedCount: number } {
  const nextFiles: Record<string, NonJunkFileRecord> = { ...state.files }
  let addedCount = 0

  for (const raw of inputs) {
    const fid = normalizeId(raw.fid)
    if (!fid)
      continue
    const existing = nextFiles[fid]
    const cid = normalizeId(raw.cid) || existing?.cid
    const name = normalizeText(raw.name) || existing?.name || fid
    if (!existing)
      addedCount += 1
    nextFiles[fid] = {
      fid,
      ...(cid ? { cid } : {}),
      name,
      addedAt: existing?.addedAt || now,
    }
  }

  return {
    state: {
      files: nextFiles,
      folders: state.folders,
    },
    addedCount,
  }
}

/** 从非垃圾白名单中移除指定视频文件 */
export function removeNonJunkFiles(
  state: NonJunkWhitelistState,
  fids: Iterable<string>,
): { state: NonJunkWhitelistState, removedCount: number } {
  const nextFiles: Record<string, NonJunkFileRecord> = { ...state.files }
  let removedCount = 0

  for (const rawFid of fids) {
    const fid = normalizeId(rawFid)
    if (fid && nextFiles[fid]) {
      delete nextFiles[fid]
      removedCount += 1
    }
  }

  return {
    state: {
      files: nextFiles,
      folders: state.folders,
    },
    removedCount,
  }
}

/** 清空全部白名单视频文件 */
export function clearNonJunkFiles(state: NonJunkWhitelistState): NonJunkWhitelistState {
  return {
    files: {},
    folders: state.folders,
  }
}

/** 批量将目录加入非垃圾白名单（自动跳过根目录 '0'） */
export function upsertNonJunkFolders(
  state: NonJunkWhitelistState,
  inputs: ReadonlyArray<{ cid: string, name?: string, path?: string }>,
  now = Date.now(),
): { state: NonJunkWhitelistState, addedCount: number } {
  const nextFolders: Record<string, NonJunkFolderRecord> = { ...state.folders }
  let addedCount = 0

  for (const raw of inputs) {
    const cid = normalizeId(raw.cid)
    if (!cid || cid === '0')
      continue
    const existing = nextFolders[cid]
    const name = normalizeText(raw.name) || existing?.name || `目录 ${cid}`
    const path = normalizeText(raw.path) || existing?.path || name
    if (!existing)
      addedCount += 1
    nextFolders[cid] = {
      cid,
      name,
      path,
      addedAt: existing?.addedAt || now,
    }
  }

  return {
    state: {
      files: state.files,
      folders: nextFolders,
    },
    addedCount,
  }
}

/** 用新选择列表整体替换白名单目录（保留已有目录的 addedAt） */
export function replaceNonJunkFolders(
  state: NonJunkWhitelistState,
  folders: ReadonlyArray<{ cid: string, name: string, path: string }>,
  now = Date.now(),
): NonJunkWhitelistState {
  const nextFolders: Record<string, NonJunkFolderRecord> = {}

  for (const raw of folders) {
    const cid = normalizeId(raw.cid)
    if (!cid || cid === '0')
      continue
    const existing = state.folders[cid]
    const name = normalizeText(raw.name) || existing?.name || `目录 ${cid}`
    const path = normalizeText(raw.path) || existing?.path || name
    nextFolders[cid] = {
      cid,
      name,
      path,
      addedAt: existing?.addedAt || now,
    }
  }

  return {
    files: state.files,
    folders: nextFolders,
  }
}

/** 从非垃圾白名单中移除指定目录 */
export function removeNonJunkFolders(
  state: NonJunkWhitelistState,
  cids: Iterable<string>,
): { state: NonJunkWhitelistState, removedCount: number } {
  const nextFolders: Record<string, NonJunkFolderRecord> = { ...state.folders }
  let removedCount = 0

  for (const rawCid of cids) {
    const cid = normalizeId(rawCid)
    if (cid && nextFolders[cid]) {
      delete nextFolders[cid]
      removedCount += 1
    }
  }

  return {
    state: {
      files: state.files,
      folders: nextFolders,
    },
    removedCount,
  }
}

/** 清空全部白名单目录 */
export function clearNonJunkFolders(state: NonJunkWhitelistState): NonJunkWhitelistState {
  return {
    files: state.files,
    folders: {},
  }
}

/**
 * 解析所有受非垃圾目录白名单保护的有效目录 cid（含直接目录及其所有已缓存祖先/路径子目录）
 */
export function resolveEffectiveNonJunkCids(
  folders: Record<string, NonJunkFolderRecord>,
  cachedFolderPaths?: ReadonlyMap<string, NonJunkFolderPathHint>,
): Set<string> {
  const directCids = new Set<string>()
  for (const cid of Object.keys(folders)) {
    const normalized = normalizeId(cid)
    if (normalized && normalized !== '0')
      directCids.add(normalized)
  }

  const effective = new Set<string>(directCids)
  if (!cachedFolderPaths || directCids.size === 0)
    return effective

  const prefixes: string[] = []
  for (const folder of Object.values(folders)) {
    const rawPath = (cachedFolderPaths.get(folder.cid)?.fullPath || folder.path || '').trim()
    if (rawPath && rawPath !== '根目录')
      prefixes.push(rawPath)
  }

  for (const info of cachedFolderPaths.values()) {
    if (!info.cid || info.cid === '0' || effective.has(info.cid))
      continue
    if (info.ancestorCids?.some(anc => anc !== '0' && directCids.has(anc))) {
      effective.add(info.cid)
      continue
    }
    if (info.fullPath && prefixes.some(prefix => info.fullPath === prefix || info.fullPath.startsWith(`${prefix} / `)))
      effective.add(info.cid)
  }

  return effective
}
