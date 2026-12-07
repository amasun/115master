import type { ActressImageInfo, ActressImageMap } from '@/types/actress'
import { GM_notification } from '$'
import { CDN_BASE_URL } from '@/constants'
import { ActressNameMatcher, getCanonicalActorAliases, normalizeActressName } from './actressNameMatcher'
import { actressFaceCache } from './cache/actressFaceCache'
import { appLogger } from './logger'

/** 头像数据库仓库地址 */
const GFRIENDS_REP_URL = `${CDN_BASE_URL}/gh/gfriends/gfriends@latest`

/** 头像数据库API地址 */
const GFRIENDS_GITHUB_API_URL = `${GFRIENDS_REP_URL}/Filetree.json`

/**
 * 演员头像数据库
 */
export class ActressFaceDB {
  /** 缓存时长(ms) */
  private static readonly CACHE_DURATION = 24 * 60 * 60 * 1000
  /** 头像数据库API地址 */
  private static readonly API_URL = GFRIENDS_GITHUB_API_URL
  /** 日志 */
  protected logger = appLogger.sub('ActressFaceDB')
  /** 头像映射 */
  private imageMap: ActressImageMap
  /** 上次更新时间 */
  private lastUpdateTime = -1
  /** 更新定时器 */
  private updateTimer: number | null
  /** 初始化Promise */
  private initPromise: Promise<ActressFaceDB> | null = null
  /** 是否初始化 */
  private isInit = false
  /** 名字匹配器，随头像映射重建 */
  private matcher: { source: ActressImageMap, value: ActressNameMatcher } | null = null
  /** 并发去重的异步匹配器构建任务 */
  private matcherPromise: { source: ActressImageMap, promise: Promise<ActressNameMatcher> } | null = null

  constructor() {
    this.imageMap = new Map()
    this.updateTimer = null
  }

  /**
   * 初始化数据库
   * @description 重复调用会返回同一个promise
   */
  async init(): Promise<void> {
    if (this.isInit && this.initPromise) {
      await this.initPromise
      return
    }
    this.isInit = true

    // eslint-disable-next-line no-async-promise-executor
    const promise = new Promise<ActressFaceDB>(async (resolve) => {
      try {
        const loaded = await this.loadFromCache()
        if (!loaded && await this.checkUpdate())
          await this.updateDB()
      }
      catch (error) {
        this.logger.warn('头像数据库初始化失败，后续将允许重试', error)
      }
      finally {
        if (this.imageMap.size === 0) {
          this.isInit = false
          this.initPromise = null
        }
        resolve(this)
      }
    })
    this.initPromise = promise
    await promise
  }

  /** 检查头像数据库是否已成功加载有效数据 */
  hasData(): boolean {
    return this.imageMap.size > 0
  }

  /**
   * 从远程更新数据库
   */
  async updateDB(): Promise<void> {
    try {
      GM_notification('️正在更新头像数据库...')
      const response = await fetch(ActressFaceDB.API_URL)
      if (!response.ok) {
        throw new Error(response.status.toString())
      }
      const data: ActressImageInfo = await response.json()
      await this.processAndSaveData(data)
      GM_notification('头像数据库更新完成')
    }
    catch (error) {
      GM_notification(`更新头像数据库失败 ${error instanceof Error ? error.message : '未知错误'}`)
      this.logger.error('更新头像数据库失败:', error)
      throw error
    }
  }

  /**
   * 检查是否需要更新
   */
  async checkUpdate(): Promise<boolean> {
    const now = Date.now()
    return now - this.lastUpdateTime >= ActressFaceDB.CACHE_DURATION
  }

  /**
   * 查找演员头像信息
   * @description 支持标题中包含演员名，以及简繁体、日文汉字写法不一致的情况
   */
  async findActress(
    name: string,
    /** `title`：从文件名中找出包含的演员名；`name`：传入的就是完整演员名 */
    mode: 'title' | 'name' = 'title',
  ): Promise<
    | { folder: string, filename: string, timestamp: number, url: string }
    | undefined
  > {
    await this.initPromise
    let matchedName = this.imageMap.has(name) ? name : undefined
    if (!matchedName) {
      const matcher = await this.getMatcherAsync()
      matchedName = mode === 'name'
        ? matcher.matchName(name)
        : (matcher.match(name) ?? matcher.matchName(name))
    }
    const actress = matchedName ? this.imageMap.get(matchedName) : undefined
    if (!actress) {
      return undefined
    }
    const file = actress[0]
    return {
      ...file,
      url: `${GFRIENDS_REP_URL}/Content/${file.folder}/${file.filename}`,
    }
  }

  /**
   * 查找演员在头像库中的所有候选头像（含别名、繁简及 `-2` 等多版本后缀）
   */
  async findActressAll(
    names: string[],
  ): Promise<Array<{ name: string, folder: string, filename: string, url: string }>> {
    await this.init()
    const seenUrls = new Set<string>()
    const results: Array<{ name: string, folder: string, filename: string, url: string }> = []
    const normalizedTargets = new Set<string>()
    const matchedKeys = new Set<string>()

    const matcher = await this.getMatcherAsync()
    names.map(item => item.trim()).filter(Boolean).forEach((raw) => {
      const candidates = [raw, ...getCanonicalActorAliases(raw)]
      candidates.forEach((candidate) => {
        const normalized = normalizeActressName(candidate)
        if (normalized)
          normalizedTargets.add(normalized)
        if (this.imageMap.has(candidate))
          matchedKeys.add(candidate)
        const matched = matcher.matchName(candidate)
        if (matched)
          matchedKeys.add(matched)
      })
    })

    this.imageMap.forEach((_files, key) => {
      const baseKey = key.replace(/-\d+$/, '')
      const normalizedKey = normalizeActressName(baseKey)
      if (normalizedKey && normalizedTargets.has(normalizedKey))
        matchedKeys.add(key)
    })

    matchedKeys.forEach((key) => {
      const files = this.imageMap.get(key)
      if (!files)
        return
      files.forEach((file) => {
        const url = `${GFRIENDS_REP_URL}/Content/${file.folder}/${file.filename}`
        if (seenUrls.has(url))
          return
        seenUrls.add(url)
        results.push({
          name: key,
          folder: file.folder,
          filename: file.filename,
          url,
        })
      })
    })

    return results
  }

  /**
   * 搜索以指定前缀开头的演员候选列表（含头像地址）
   */
  searchActresses(prefix: string, limit = 8): Array<{ name: string, avatarUrl: string }> {
    if (!prefix.trim() || this.imageMap.size === 0 || limit <= 0)
      return []
    return this.getMatcher()
      .searchCandidates(prefix)
      .slice(0, limit)
      .flatMap((name) => {
        const file = this.imageMap.get(name)?.[0]
        if (!file)
          return []
        return [{
          name,
          avatarUrl: `${GFRIENDS_REP_URL}/Content/${file.folder}/${file.filename}`,
        }]
      })
  }

  /**
   * 获取所有演员数据
   */
  getAllActresses(): ActressImageMap {
    return this.imageMap
  }

  /**
   * 销毁实例
   */
  destroy(): void {
    if (this.updateTimer) {
      window.clearInterval(this.updateTimer)
      this.updateTimer = null
    }
  }

  /**
   * 获取与当前头像映射对应的名字匹配器
   */
  private getMatcher(): ActressNameMatcher {
    if (this.matcher?.source !== this.imageMap) {
      this.matcher = {
        source: this.imageMap,
        value: new ActressNameMatcher(this.imageMap.keys()),
      }
    }
    return this.matcher.value
  }

  /**
   * 异步分片构建名字匹配器（避免 2 万条索引阻塞主线程）
   */
  private async getMatcherAsync(): Promise<ActressNameMatcher> {
    if (this.matcher?.source === this.imageMap)
      return this.matcher.value
    if (this.matcherPromise?.source === this.imageMap)
      return this.matcherPromise.promise

    const source = this.imageMap
    const promise = ActressNameMatcher.createAsync(source.keys(), 400).then((matcher) => {
      if (this.imageMap === source)
        this.matcher = { source, value: matcher }
      if (this.matcherPromise?.promise === promise)
        this.matcherPromise = null
      return matcher
    })
    this.matcherPromise = { source, promise }
    return promise
  }

  /**
   * 从缓存加载数据（单次读取并同步记录 lastUpdateTime）
   */
  private async loadFromCache(): Promise<boolean> {
    try {
      const cachedData = await actressFaceCache.getActressData()

      if (cachedData) {
        this.lastUpdateTime = cachedData.timestamp
        const now = Date.now()
        if (now - cachedData.timestamp < ActressFaceDB.CACHE_DURATION) {
          this.imageMap = new Map(cachedData.imageMap)
          return true
        }
      }
      else {
        this.lastUpdateTime = -1
      }
      return false
    }
    catch (error) {
      this.logger.error('从缓存加载数据失败:', error)
      return false
    }
  }

  /**
   * 处理并保存数据
   */
  private async processAndSaveData(data: ActressImageInfo): Promise<void> {
    const newMap: ActressImageMap = new Map()

    // 处理数据并构建查找映射
    Object.entries(data.Content).forEach(([folder, files]) => {
      Object.entries(files).forEach(([originalName, filePath]) => {
        const [, timestampStr] = filePath.split('?t=')
        const timestamp = parseInt(timestampStr, 10)
        const actressName = originalName.replace('.jpg', '')
        const file = {
          folder,
          filename: filePath,
          timestamp,
        }
        const files = newMap.get(actressName)
        if (files && files?.length > 0) {
          files.push(file)
          newMap.set(actressName, files)
        }
        else {
          newMap.set(actressName, [file])
        }
      })
    })

    // 更新状态
    this.imageMap = newMap
    this.lastUpdateTime = Date.now()

    // 保存到缓存
    await Promise.all([
      actressFaceCache.saveActressData(
        Array.from(newMap.entries()),
        this.lastUpdateTime,
      ),
    ])
  }
}

// 演员头像数据库实例
export const actressFaceDB = new ActressFaceDB()
