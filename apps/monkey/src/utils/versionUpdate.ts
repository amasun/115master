import { computed, shallowRef } from 'vue'
import { GMRequest } from '@/utils/request/gmRequest'

export const SCRIPT_UPDATE_META_URL = 'https://115masterfusion-tmdb-img.xyzpark.com/releases/115master-fusion.meta.js'
export const SCRIPT_DOWNLOAD_URL = 'https://115masterfusion-tmdb-img.xyzpark.com/releases/115master-fusion.user.js'
export const VERSION_CHECK_CACHE_KEY = '115Master_version_check_v1'
export const VERSION_CHECK_TTL_MS = 6 * 60 * 60 * 1000

const META_VERSION_RE = /^\s*\/\/\s*@version\s+(\S+)\s*$/m

interface CachedVersionCheck {
  latestVersion: string
  checkedAt: number
}

export interface VersionCheckResult {
  hasUpdate: boolean
  latestVersion: string | null
  failed?: boolean
}

/** 从 userscript `.meta.js` 文本中解析 `@version` */
export function parseUserscriptMetaVersion(metaText: string): string | null {
  const match = META_VERSION_RE.exec(metaText)
  const version = match?.[1]?.trim()
  return version || null
}

function splitSemver(raw: string): { core: number[], pre: string[] } {
  const cleaned = raw.trim().replace(/^v/i, '')
  const [corePart = '', prePart = ''] = cleaned.split('-', 2)
  const core = corePart
    .split('.')
    .map((segment) => {
      const num = Number.parseInt(segment, 10)
      return Number.isFinite(num) ? num : 0
    })
  const pre = prePart ? prePart.split('.').filter(Boolean) : []
  return { core, pre }
}

/** 比较两个语义化版本号：a > b 返回 1，a < b 返回 -1，相等返回 0 */
export function compareSemver(a: string, b: string): number {
  const pa = splitSemver(a)
  const pb = splitSemver(b)
  const maxCore = Math.max(pa.core.length, pb.core.length)

  for (let i = 0; i < maxCore; i++) {
    const na = pa.core[i] ?? 0
    const nb = pb.core[i] ?? 0
    if (na > nb)
      return 1
    if (na < nb)
      return -1
  }

  // 无预发布后缀（正式版）高于有预发布后缀
  if (pa.pre.length === 0 && pb.pre.length === 0)
    return 0
  if (pa.pre.length === 0)
    return 1
  if (pb.pre.length === 0)
    return -1

  const maxPre = Math.max(pa.pre.length, pb.pre.length)
  for (let i = 0; i < maxPre; i++) {
    const sa = pa.pre[i]
    const sb = pb.pre[i]
    if (sa === undefined)
      return -1
    if (sb === undefined)
      return 1

    const isNumA = /^\d+$/.test(sa)
    const isNumB = /^\d+$/.test(sb)
    if (isNumA && isNumB) {
      const diff = Number(sa) - Number(sb)
      if (diff !== 0)
        return diff > 0 ? 1 : -1
    }
    else if (isNumA !== isNumB) {
      return isNumA ? -1 : 1
    }
    else {
      const cmp = sa.localeCompare(sb)
      if (cmp !== 0)
        return cmp > 0 ? 1 : -1
    }
  }

  return 0
}

/** 判断远程版本是否高于当前版本 */
export function isNewerVersion(remoteVersion: string, currentVersion: string): boolean {
  return compareSemver(remoteVersion, currentVersion) > 0
}

function readCachedCheck(): CachedVersionCheck | null {
  try {
    if (typeof localStorage === 'undefined')
      return null
    const raw = localStorage.getItem(VERSION_CHECK_CACHE_KEY)
    if (!raw)
      return null
    const parsed = JSON.parse(raw) as Partial<CachedVersionCheck>
    if (
      typeof parsed.latestVersion === 'string'
      && parsed.latestVersion.trim()
      && typeof parsed.checkedAt === 'number'
      && Number.isFinite(parsed.checkedAt)
    ) {
      return {
        latestVersion: parsed.latestVersion.trim(),
        checkedAt: parsed.checkedAt,
      }
    }
    return null
  }
  catch {
    return null
  }
}

function writeCachedCheck(latestVersion: string, checkedAt = Date.now()) {
  try {
    if (typeof localStorage === 'undefined')
      return
    const payload: CachedVersionCheck = { latestVersion, checkedAt }
    localStorage.setItem(VERSION_CHECK_CACHE_KEY, JSON.stringify(payload))
  }
  catch {
    // 忽略存储配额等异常
  }
}

const latestVersion = shallowRef<string | null>(null)
const checking = shallowRef(false)
let inFlight: Promise<VersionCheckResult> | null = null
let bootstrapped = false

function getCurrentVersion(): string {
  return typeof __115MASTER_VERSION__ === 'string' ? __115MASTER_VERSION__ : '0.0.0'
}

/** 检查远程 `.meta.js` 最新版本（6 小时本地缓存，支持手动强制刷新） */
export async function checkForScriptUpdate(force = false): Promise<VersionCheckResult> {
  const currentVersion = getCurrentVersion()
  const cached = readCachedCheck()

  if (!force && cached && Date.now() - cached.checkedAt < VERSION_CHECK_TTL_MS) {
    latestVersion.value = cached.latestVersion
    return {
      hasUpdate: isNewerVersion(cached.latestVersion, currentVersion),
      latestVersion: cached.latestVersion,
    }
  }

  if (inFlight)
    return inFlight

  checking.value = true
  inFlight = (async () => {
    try {
      const response = await new GMRequest().get(SCRIPT_UPDATE_META_URL, {
        params: { t: String(Date.now()) },
        timeout: 8000,
      })
      const metaText = await response.text()
      const parsed = parseUserscriptMetaVersion(metaText)
      if (!parsed) {
        return {
          hasUpdate: latestVersion.value ? isNewerVersion(latestVersion.value, currentVersion) : false,
          latestVersion: latestVersion.value,
          failed: true,
        }
      }
      latestVersion.value = parsed
      writeCachedCheck(parsed)
      return {
        hasUpdate: isNewerVersion(parsed, currentVersion),
        latestVersion: parsed,
      }
    }
    catch {
      return {
        hasUpdate: latestVersion.value ? isNewerVersion(latestVersion.value, currentVersion) : false,
        latestVersion: latestVersion.value,
        failed: true,
      }
    }
    finally {
      checking.value = false
      inFlight = null
    }
  })()

  return inFlight
}

/** 打开脚本下载地址，触发 Tampermonkey 一键更新 */
export function openScriptUpdateDownload() {
  if (typeof window === 'undefined')
    return
  window.open(SCRIPT_DOWNLOAD_URL, '_blank', 'noopener,noreferrer')
}

/** 侧边栏共享版本检查状态 */
export function useVersionUpdateCheck() {
  const currentVersion = getCurrentVersion()

  if (!bootstrapped) {
    bootstrapped = true
    const cached = readCachedCheck()
    if (cached)
      latestVersion.value = cached.latestVersion
    if (!cached || Date.now() - cached.checkedAt >= VERSION_CHECK_TTL_MS)
      void checkForScriptUpdate(false)
  }

  const hasUpdate = computed(() =>
    Boolean(latestVersion.value && isNewerVersion(latestVersion.value, currentVersion)),
  )

  return {
    currentVersion,
    latestVersion,
    hasUpdate,
    checking,
    checkForUpdate: checkForScriptUpdate,
    openUpdateDownload: openScriptUpdateDownload,
  }
}
