import { Converter } from 'opencc-js/t2cn'
import { CANONICAL_ACTOR_ALIAS_GROUPS } from './actorAliases'

/** 日文新字体 / 繁体 → 简体 */
const toSimplified = Converter({ from: 'jp', to: 'cn' })

/** 参与模糊匹配的名字最短长度 */
const MIN_FUZZY_LENGTH = 2
/** 参与模糊匹配的名字最长长度 */
const MAX_FUZZY_LENGTH = 24
/** 不含汉字的名字（假名、英文）参与模糊匹配的最短长度 */
const MIN_NON_HAN_LENGTH = 4
/** 含汉字的名字达到该长度后，不再要求前后有分隔 */
const FREE_HAN_LENGTH = 3

/** 同一演员的多张头像后缀，如 `大橋未久-2` */
const VARIANT_SUFFIX = /-\d+$/
const HAN = /\p{Script=Han}/u
const WORD_CHAR = /[\p{L}\p{N}]/u

const BRACKETED_BADGE_SUFFIX = /(?:^|\s)[[(（【]\s*(?:有[码碼]|无[码碼]|無[码碼]|欧美|歐美|中文字幕|中文|字幕|流出|破解|单体|單體|女[优優]|男[优優]|步兵|骑兵|騎兵|FC2|VR|HD|4K|UNCENSORED|CENSORED)\s*[\])）】]$/iu
const TRAILING_BADGE_SUFFIX = /(?<=.{2})[\s/·\-|]*(?:有[码碼]女[优優]|无[码碼]女[优優]|無[码碼]女[优優]|有[码碼]作品|无[码碼]作品|無[码碼]作品|欧美女[优優]|歐美女[优優]|有[码碼]|无[码碼]|無[码碼]|步兵|骑兵|騎兵|♀|♂)+$/u
const TRAILING_COUNT_SUFFIX = /(?<=.{2})\s*(?:\(\d+\)|\d+\s*部)$/u

function stripActorBadgeSuffixes(raw: string): string {
  let current = raw.replace(/\s+/g, ' ').trim()
  if (!current)
    return ''

  let prev = ''
  while (current !== prev) {
    prev = current
    current = current
      .replace(BRACKETED_BADGE_SUFFIX, '')
      .replace(TRAILING_BADGE_SUFFIX, '')
      .replace(TRAILING_COUNT_SUFFIX, '')
      .trim()
  }

  return current
}

function splitBalancedParentheses(raw: string): { outer: string, inner: string[] } {
  const outerChars: string[] = []
  const inner: string[] = []
  let depth = 0
  let currentInner: string[] = []

  for (const ch of raw) {
    if (ch === '(' || ch === '（') {
      if (depth === 0) {
        currentInner = []
      }
      else {
        currentInner.push(ch)
      }
      depth += 1
      continue
    }
    if (ch === ')' || ch === '）') {
      if (depth > 0) {
        depth -= 1
        if (depth === 0) {
          const segment = currentInner.join('').trim()
          if (segment)
            inner.push(segment)
          currentInner = []
          outerChars.push(' ')
        }
        else {
          currentInner.push(ch)
        }
        continue
      }
    }
    if (depth === 0)
      outerChars.push(ch)
    else
      currentInner.push(ch)
  }

  if (depth > 0 && currentInner.length > 0) {
    const leftover = currentInner.join('').trim()
    if (leftover)
      inner.push(leftover)
  }

  return {
    outer: outerChars.join('').replace(/\s+/g, ' ').trim(),
    inner,
  }
}

const NORMALIZE_CACHE_LIMIT = 8000
const normalizeCache = new Map<string, string>()

/**
 * 归一化名字
 * @description 全半角统一、繁体与日文汉字转简体、忽略大小写
 */
export function normalizeActressName(name: string): string {
  if (!name)
    return ''
  const cached = normalizeCache.get(name)
  if (cached !== undefined)
    return cached
  const result = toSimplified(name.normalize('NFKC')).toLowerCase().trim()
  if (normalizeCache.size >= NORMALIZE_CACHE_LIMIT) {
    const oldest = normalizeCache.keys().next().value
    if (oldest !== undefined)
      normalizeCache.delete(oldest)
  }
  normalizeCache.set(name, result)
  return result
}

const ALIAS_TO_CANONICAL_NAME = new Map<string, string>()
const CANONICAL_TO_ALL_NAMES = new Map<string, readonly string[]>()

for (const group of CANONICAL_ACTOR_ALIAS_GROUPS) {
  const canonicalKey = normalizeActressName(group.canonical)
  if (!canonicalKey)
    continue
  const allNames = [group.canonical, ...group.aliases]
  CANONICAL_TO_ALL_NAMES.set(canonicalKey, allNames)
  for (const name of allNames) {
    const key = normalizeActressName(name)
    if (key && !ALIAS_TO_CANONICAL_NAME.has(key))
      ALIAS_TO_CANONICAL_NAME.set(key, group.canonical)
  }
}

/** 将演员名（含曾用名/艺名）映射为统一规范艺名；未命中特殊映射表时原样返回 */
export function resolveCanonicalActorName(name: string): string {
  const key = normalizeActressName(name)
  if (!key)
    return name
  return ALIAS_TO_CANONICAL_NAME.get(key) ?? name
}

/** 获取演员所属特殊映射组的全部规范名与曾用名（用于头像匹配与检索扩展） */
export function getCanonicalActorAliases(name: string): readonly string[] {
  const key = normalizeActressName(name)
  if (!key)
    return []
  const canonical = ALIAS_TO_CANONICAL_NAME.get(key)
  if (!canonical)
    return []
  return CANONICAL_TO_ALL_NAMES.get(normalizeActressName(canonical)) ?? []
}

/**
 * 从含括号别名/曾用名的演员字符串中提取去重后的候选名字列表（主名优先，保留顺序）
 * 例如：`森泽佳奈 (饭冈佳奈子) (森沢かな（飯岡かなこ）)` -> `['森泽佳奈', '饭冈佳奈子', '森沢かな', '飯岡かなこ']`
 */
export function extractActorNameVariants(raw: string): string[] {
  const cleaned = stripActorBadgeSuffixes(raw)
  if (!cleaned)
    return []

  const results: string[] = []
  const seen = new Set<string>()
  const push = (candidate: string) => {
    const normalized = stripActorBadgeSuffixes(candidate)
    if (!normalized)
      return
    const key = normalizeActressName(normalized) || normalized.toLowerCase()
    if (seen.has(key))
      return
    seen.add(key)
    results.push(normalized)
  }

  const queue: string[] = [cleaned]
  while (queue.length > 0) {
    const current = queue.shift()!
    const { outer, inner } = splitBalancedParentheses(current)
    if (outer)
      push(outer)
    for (const segment of inner) {
      queue.push(segment)
    }
  }

  return results
}

/**
 * 清洗演员名称：去除站点拼接的角标/分类后缀以及括号别名（如 `(饭冈佳奈子)`、`[有码]`、`♀`、`(12)`），不做内置别名主名强转
 */
export function cleanActorNameRaw(raw: string): string {
  const stripped = stripActorBadgeSuffixes(raw)
  if (!stripped)
    return ''
  const { outer } = splitBalancedParentheses(stripped)
  const primary = stripActorBadgeSuffixes(outer)
  if (primary)
    return primary
  return extractActorNameVariants(stripped)[0] ?? ''
}

/**
 * 清洗演员名称并映射为内置规范主名
 */
export function cleanActorName(raw: string): string {
  const cleaned = cleanActorNameRaw(raw)
  return cleaned ? resolveCanonicalActorName(cleaned) : ''
}

const dedupeMediaActorsCache = new WeakMap<readonly unknown[], unknown[]>()

/**
 * 复用按引用缓存的演员列表去重结果（适用于高频渲染的卡片列表，请勿原地修改返回值）
 */
export function dedupeMediaActorsCached<T extends {
  name: string
  url?: string
  avatarUrl?: string
  avatarReferer?: string
  sex?: number
}>(actors: readonly T[]): T[] {
  const cached = dedupeMediaActorsCache.get(actors)
  if (cached)
    return cached as T[]
  const next = dedupeMediaActors(actors)
  dedupeMediaActorsCache.set(actors, next)
  return next
}

/**
 * 按归一化演员名对演员列表去重并清洗名称，同时合并同一演员的头像/链接/性别等字段
 */
export function dedupeMediaActors<T extends {
  name: string
  url?: string
  avatarUrl?: string
  avatarReferer?: string
  sex?: number
}>(actors: readonly T[]): T[] {
  const result: T[] = []
  const indexByKey = new Map<string, number>()

  for (const actor of actors) {
    const cleanedName = cleanActorName(actor.name ?? '')
    if (!cleanedName)
      continue
    const key = normalizeActressName(cleanedName) || cleanedName.toLowerCase()
    const existingIndex = indexByKey.get(key)
    if (existingIndex === undefined) {
      indexByKey.set(key, result.length)
      result.push({
        ...actor,
        name: cleanedName,
      })
      continue
    }

    const existing = result[existingIndex]
    result[existingIndex] = {
      ...existing,
      url: existing.url || actor.url,
      avatarUrl: existing.avatarUrl || actor.avatarUrl,
      avatarReferer: existing.avatarReferer || actor.avatarReferer,
      sex: existing.sex ?? actor.sex,
    }
  }

  return result
}

/**
 * 从 DOM 元素提取纯文本，自动排除嵌套的 button / badge / label / tag 角标节点
 */
export function extractCleanElementText(el: Element | null | undefined): string {
  if (!el)
    return ''
  const clone = el.cloneNode(true) as Element
  clone.querySelectorAll('button, .badge, .label, .tag').forEach(node => node.remove())
  return cleanActorName(clone.textContent ?? '')
}

/**
 * 演员名字匹配器
 * @description 先精确匹配，再从标题中找出包含的最长演员名
 */
export class ActressNameMatcher {
  /** 归一化名字 -> 原始名字 */
  private index = new Map<string, string>()
  /** 2 字前缀 -> 归一化名字列表（避免搜索时全表扫描） */
  private prefix2Index = new Map<string, string[]>()
  /** 标题 -> 匹配结果 */
  private resultCache = new Map<string, string | undefined>()
  /** 名字 -> 匹配结果 */
  private nameCache = new Map<string, string | undefined>()
  /** 前缀 -> 候选列表 */
  private candidateCache = new Map<string, string[]>()
  private maxLength = 0

  constructor(names: Iterable<string>) {
    const variants: string[] = []
    for (const name of names) {
      if (VARIANT_SUFFIX.test(name)) {
        variants.push(name)
        continue
      }
      this.add(name, name)
    }
    // 仅有带后缀头像的演员，用去掉后缀的名字兜底
    for (const name of variants) {
      this.add(name.replace(VARIANT_SUFFIX, ''), name)
    }
  }

  /** 分片异步构建匹配器，每处理 chunkSize 条让出一次主线程 */
  static async createAsync(names: Iterable<string>, chunkSize = 400): Promise<ActressNameMatcher> {
    const matcher = new ActressNameMatcher([])
    const variants: string[] = []
    let count = 0

    for (const name of names) {
      if (VARIANT_SUFFIX.test(name)) {
        variants.push(name)
      }
      else {
        matcher.add(name, name)
      }
      count += 1
      if (count % chunkSize === 0)
        await new Promise<void>(resolve => setTimeout(resolve, 0))
    }

    for (const name of variants) {
      matcher.add(name.replace(VARIANT_SUFFIX, ''), name)
      count += 1
      if (count % chunkSize === 0)
        await new Promise<void>(resolve => setTimeout(resolve, 0))
    }

    return matcher
  }

  /**
   * 从标题中匹配演员
   * @returns 头像库中的原始名字
   */
  match(title: string): string | undefined {
    if (this.resultCache.has(title)) {
      return this.resultCache.get(title)
    }
    const result = this.find(normalizeActressName(title))
    this.resultCache.set(title, result)
    return result
  }

  /**
   * 按完整名字匹配演员，支持忽略写法差异以及渐进式缩位降级（1234 -> 123 -> 12）
   * @returns 头像库中的原始名字
   */
  matchName(name: string): string | undefined {
    if (this.nameCache.has(name)) {
      return this.nameCache.get(name)
    }
    const result = this.resolveName(name)
    this.nameCache.set(name, result)
    return result
  }

  /**
   * 搜索以指定前缀开头的演员名候选列表
   * @param prefix 搜索前缀
   * @returns 匹配到的原始名字列表（完全匹配优先，其余按收录顺序）
   */
  searchCandidates(prefix: string): string[] {
    const key = normalizeActressName(prefix)
    if (!key || key.length < MIN_FUZZY_LENGTH) {
      return []
    }
    if (this.candidateCache.has(key)) {
      return this.candidateCache.get(key)!
    }
    const results: string[] = []
    const exact = this.index.get(key)
    if (exact) {
      results.push(exact)
    }
    const bucket = this.prefix2Index.get(key.slice(0, MIN_FUZZY_LENGTH))
    if (bucket) {
      for (const k of bucket) {
        if (k !== key && k.startsWith(key)) {
          const original = this.index.get(k)
          if (original)
            results.push(original)
        }
      }
    }
    this.candidateCache.set(key, results)
    return results
  }

  private resolveName(name: string): string | undefined {
    const rawKey = normalizeActressName(name)
    if (!rawKey) {
      return undefined
    }

    /** 1. 完整名字精确搜索（忽略繁简、大小写等写法差异） */
    const rawExact = this.index.get(rawKey)
    if (rawExact) {
      return rawExact
    }

    /** 2. 拆分主名与括号别名并扩展特殊映射组别名，依次精确匹配与缩位降级 */
    const variants = extractActorNameVariants(name)
    const expandedVariants: string[] = []
    const seenVariantKeys = new Set<string>()
    const pushVariant = (candidate: string) => {
      const key = normalizeActressName(candidate)
      if (!key || seenVariantKeys.has(key))
        return
      seenVariantKeys.add(key)
      expandedVariants.push(key)
    }

    for (const variant of variants) {
      pushVariant(variant)
      for (const alias of getCanonicalActorAliases(variant))
        pushVariant(alias)
    }

    for (const key of expandedVariants) {
      const exact = this.index.get(key)
      if (exact)
        return exact
    }

    for (const key of expandedVariants) {
      // 演员名过长（如标题等长文本）或过短不做缩位降级，避免误匹配
      if (key.length > 5 || key.length < MIN_FUZZY_LENGTH)
        continue

      // 渐进式缩位降级：去掉末位搜索（如 123），继续去位搜索（如 12）
      for (let len = key.length - 1; len >= MIN_FUZZY_LENGTH; len--) {
        const prefix = key.slice(0, len)
        const candidates = this.searchCandidates(prefix)
        if (candidates.length > 0) {
          return candidates[0]
        }
      }
    }

    return undefined
  }

  private add(name: string, original: string) {
    const key = normalizeActressName(name)
    if (!key || this.index.has(key)) {
      return
    }
    this.index.set(key, original)
    if (key.length >= MIN_FUZZY_LENGTH) {
      const p2 = key.slice(0, MIN_FUZZY_LENGTH)
      const bucket = this.prefix2Index.get(p2)
      if (bucket)
        bucket.push(key)
      else
        this.prefix2Index.set(p2, [key])
    }
    if (key.length <= MAX_FUZZY_LENGTH) {
      this.maxLength = Math.max(this.maxLength, key.length)
    }
  }

  private find(title: string): string | undefined {
    const exact = this.index.get(title)
    if (exact) {
      return exact
    }

    /** 长名字优先，避免「明里」抢先于「明里つむぎ」 */
    const longest = Math.min(this.maxLength, title.length - 1)
    for (let length = longest; length >= MIN_FUZZY_LENGTH; length--) {
      for (let start = 0; start + length <= title.length; start++) {
        const part = title.slice(start, start + length)
        const original = this.index.get(part)
        if (original && this.isAcceptable(title, start, part)) {
          return original
        }
      }
    }
    return undefined
  }

  /**
   * 过滤容易误判的短名字
   * @description 短名字和不含汉字的名字必须独立成词，如「合集 明里」「Julia 合集」
   */
  private isAcceptable(title: string, start: number, part: string): boolean {
    const hasHan = HAN.test(part)
    if (!hasHan && part.length < MIN_NON_HAN_LENGTH) {
      return false
    }
    if (hasHan && part.length >= FREE_HAN_LENGTH) {
      return true
    }
    const before = title[start - 1]
    const after = title[start + part.length]
    return !(before && WORD_CHAR.test(before)) && !(after && WORD_CHAR.test(after))
  }
}
