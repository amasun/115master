import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'
import { PACKAGE_ROOT } from './config.mjs'

export const DEFAULT_USER_AGENT
  = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

function readCookieFile(file) {
  const text = fs.readFileSync(file, 'utf8').trim()
  if (!text)
    return ''
  if (text.startsWith('{')) {
    try {
      const parsed = JSON.parse(text)
      return typeof parsed?.cookie === 'string' ? parsed.cookie.trim() : ''
    }
    catch {
      return ''
    }
  }
  return text
}

/**
 * 解析 115 凭据。优先级：--cookie > --cookie-file > 环境变量 COOKIE_115 > ~/.115-mcp/config.json（便利兜底）
 * 严禁在任何输出里打印 Cookie 明文。
 */
export function resolveAuth({ cookie, cookieFile, userAgent } = {}) {
  let resolved = (cookie ?? '').trim()
  if (!resolved && cookieFile)
    resolved = readCookieFile(path.resolve(cookieFile))
  if (!resolved && process.env.COOKIE_115)
    resolved = process.env.COOKIE_115.trim()
  if (!resolved) {
    const fallback = path.join(os.homedir(), '.115-mcp', 'config.json')
    if (fs.existsSync(fallback))
      resolved = readCookieFile(fallback)
  }
  return {
    cookie: resolved,
    userAgent: (userAgent ?? process.env.UA_115 ?? DEFAULT_USER_AGENT).trim() || DEFAULT_USER_AGENT,
  }
}

function appendQueryParams(url, params) {
  if (!params || typeof params !== 'object')
    return url
  const parsed = new URL(url)
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null)
      parsed.searchParams.set(key, String(value))
  }
  return parsed.toString()
}

/** 为内置 115 客户端提供的 fetch 适配器：统一注入一致的 Cookie / User-Agent / Referer / Origin */
function createNodeRequest({ cookie, userAgent }) {
  async function request(url, options = {}) {
    const headers = new Headers(options.headers ?? {})
    headers.set('Cookie', cookie)
    headers.set('User-Agent', userAgent)
    if (!headers.has('Referer'))
      headers.set('Referer', 'https://115.com/')
    if (!headers.has('Origin'))
      headers.set('Origin', 'https://115.com')

    const init = { method: options.method ?? 'GET', headers, signal: options.signal }
    if (options.body !== undefined) {
      if (typeof options.body === 'string' && !headers.has('Content-Type'))
        headers.set('Content-Type', 'application/x-www-form-urlencoded')
      init.body = options.body
    }
    else if (options.data !== undefined && init.method !== 'GET' && init.method !== 'HEAD') {
      const contentType = headers.get('Content-Type') ?? 'application/x-www-form-urlencoded'
      if (contentType.includes('application/json')) {
        init.body = JSON.stringify(options.data)
      }
      else {
        headers.set('Content-Type', 'application/x-www-form-urlencoded')
        const form = new URLSearchParams()
        for (const [key, val] of Object.entries(options.data)) {
          if (val !== undefined && val !== null)
            form.set(key, String(val))
        }
        init.body = form.toString()
      }
    }

    let timeoutId = null
    if (options.timeout && !options.signal) {
      const controller = new AbortController()
      init.signal = controller.signal
      timeoutId = setTimeout(() => controller.abort(new Error('Request timeout')), options.timeout)
    }
    try {
      return await fetch(appendQueryParams(url, options.params), init)
    }
    finally {
      if (timeoutId !== null)
        clearTimeout(timeoutId)
    }
  }
  return {
    request,
    get: (url, options = {}) => request(url, { ...options, method: 'GET' }),
    post: (url, options = {}) => request(url, { ...options, method: 'POST' }),
  }
}

function normalizeVideoItem(item) {
  return {
    fid: String(item.fid ?? ''),
    pickCode: String(item.pc ?? ''),
    cid: String(item.pid ?? ''),
    name: String(item.n ?? ''),
    size: Number(item.s ?? 0) || 0,
    duration: Number(item.play_long ?? 0) || 0,
    vdi: item.vdi !== undefined && item.vdi !== null ? Number(item.vdi) : undefined,
    starred: item.m === '1' || item.m === 1,
    labels: Array.isArray(item.fl) ? item.fl.map(tag => String(tag.name ?? '')).filter(Boolean) : [],
  }
}

/** 创建 115 客户端（内置 vendor/drive115.bundle.mjs，无需安装任何 npm 依赖） */
export async function createClient(authOptions = {}) {
  const { cookie, userAgent } = resolveAuth(authOptions)
  if (!cookie) {
    throw new Error('未找到 115 Cookie：请使用 --cookie-file、环境变量 COOKIE_115 或在本机 ~/.115-mcp/config.json 提供登录态')
  }
  const bundleUrl = pathToFileURL(path.join(PACKAGE_ROOT, 'vendor', 'drive115.bundle.mjs')).href
  const { Drive115, Crypto115 } = await import(bundleUrl)
  const req = createNodeRequest({ cookie, userAgent })
  const drive115 = new Drive115({ fetchRequest: req, proApiRequest: req, crypto115: new Crypto115() })

  /** 分页列出目录（递归）下的全部视频，按体积从大到小 */
  async function listVideos({ cid = '0', maxPages = 50, pageSize = 1150 } = {}) {
    const videos = []
    let offset = 0
    for (let page = 0; page < maxPages; page += 1) {
      const res = await drive115.file.getFilesWithFallback({
        aid: 1,
        cid: String(cid),
        offset,
        limit: pageSize,
        show_dir: 0,
        nf: '',
        qid: 0,
        type: 4,
        source: '',
        format: 'json',
        is_q: '',
        is_share: '',
        r_all: 1,
        o: 'file_size',
        asc: 0,
        cur: 0,
        custom_order: 1,
        natsort: 1,
      })
      const rows = Array.isArray(res?.data) ? res.data : []
      videos.push(...rows.filter(item => item && item.fc === 1).map(normalizeVideoItem))
      if (rows.length < pageSize || videos.length >= Number(res?.count ?? 0))
        break
      offset += rows.length
    }
    return videos
  }

  /** 获取临时直链（调用方必须用与此处完全一致的 Cookie 与 User-Agent 去读取） */
  async function getDirectUrl(pickCode) {
    const result = await drive115.video.getFileDownloadUrl(String(pickCode))
    const url = result?.url?.url
    if (!url)
      throw new Error(`未能获取 pickCode=${pickCode} 的下载直链`)
    return url
  }

  async function getDesc(fid) {
    const res = await drive115.file.getFileDesc({ file_id: String(fid) })
    if (!res.state)
      throw new Error(`getFileDesc failed for ${fid}`)
    return String(res.desc ?? res.file_desc ?? '')
  }

  async function setDesc(fid, desc) {
    const res = await drive115.file.setFileDesc({ file_id: String(fid), file_desc: desc })
    if (!res.state)
      throw new Error(`setFileDesc failed for ${fid}`)
  }

  const mediaHeaders = { 'Cookie': cookie, 'User-Agent': userAgent, 'Referer': 'https://115.com/' }
  return { drive115, listVideos, getDirectUrl, getDesc, setDesc, mediaHeaders }
}
