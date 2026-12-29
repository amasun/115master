import { cleanActorNameRaw, normalizeActressName } from '@/utils/actressNameMatcher'

export const ACTOR_MERGE_GROUPS_STORAGE_KEY = '115Master_library_actor_merges_v1'

export interface CustomActorMergeGroup {
  /** 规范化后的主名 key */
  id: string
  /** 用户选定的主展示名 */
  canonical: string
  /** 并入的曾用名列表（去重，不含 canonical） */
  aliases: string[]
  updatedAt: number
}

/** 计算演员合并归一化 key */
export function normalizeActorMergeKey(name: string): string {
  const cleaned = cleanActorNameRaw(name)
  return normalizeActressName(cleaned) || cleaned.toLowerCase()
}

function dedupeAliases(canonicalKey: string, rawAliases: readonly string[]): string[] {
  const seenKeys = new Set<string>([canonicalKey])
  const result: string[] = []
  for (const item of rawAliases) {
    const cleaned = cleanActorNameRaw(item)
    const key = normalizeActorMergeKey(cleaned)
    if (!cleaned || !key || seenKeys.has(key))
      continue
    seenKeys.add(key)
    result.push(cleaned)
  }
  return result
}

/** 清洗并规范化用户自定义演员合并组，确保组间互斥与无空组 */
export function sanitizeActorMergeGroups(
  groups: readonly CustomActorMergeGroup[],
): CustomActorMergeGroup[] {
  if (!Array.isArray(groups) || groups.length === 0)
    return []

  const ordered = [...groups].sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
  const claimedKeys = new Set<string>()
  const result: CustomActorMergeGroup[] = []

  for (const group of ordered) {
    const canonical = cleanActorNameRaw(group?.canonical ?? '')
    const canonicalKey = normalizeActorMergeKey(canonical)
    if (!canonical || !canonicalKey || claimedKeys.has(canonicalKey))
      continue

    const rawAliases = Array.isArray(group.aliases) ? group.aliases : []
    const aliases: string[] = []
    const groupKeys = new Set<string>([canonicalKey])

    for (const rawAlias of rawAliases) {
      const cleaned = cleanActorNameRaw(rawAlias)
      const aliasKey = normalizeActorMergeKey(cleaned)
      if (!cleaned || !aliasKey || groupKeys.has(aliasKey) || claimedKeys.has(aliasKey))
        continue
      groupKeys.add(aliasKey)
      aliases.push(cleaned)
    }

    if (aliases.length === 0)
      continue

    groupKeys.forEach(key => claimedKeys.add(key))
    result.push({
      id: canonicalKey,
      canonical,
      aliases,
      updatedAt: Number.isFinite(group.updatedAt) ? group.updatedAt : Date.now(),
    })
  }

  return result
}

/**
 * 将主名与一组曾用名合并为单个演员组：
 * - 自动吸收参与演员此前所属的已有合并组
 * - 若 canonicalName 原为某组曾用名，自动提升为主名并将原主名降级为曾用名
 */
export function mergeActorGroups(
  existing: readonly CustomActorMergeGroup[],
  canonicalName: string,
  aliasNames: readonly string[],
  now = Date.now(),
): CustomActorMergeGroup[] {
  const canonical = cleanActorNameRaw(canonicalName)
  const canonicalKey = normalizeActorMergeKey(canonical)
  if (!canonical || !canonicalKey)
    return sanitizeActorMergeGroups(existing)

  const candidateKeys = new Set<string>([canonicalKey])
  for (const alias of aliasNames) {
    const key = normalizeActorMergeKey(alias)
    if (key)
      candidateKeys.add(key)
  }

  const collectedAliases: string[] = [...aliasNames]
  const remainingGroups: CustomActorMergeGroup[] = []

  for (const group of existing) {
    const groupKey = normalizeActorMergeKey(group.canonical)
    const groupAllKeys = [groupKey, ...group.aliases.map(normalizeActorMergeKey)].filter(Boolean)
    const intersects = groupAllKeys.some(key => candidateKeys.has(key))

    if (intersects) {
      collectedAliases.push(group.canonical, ...group.aliases)
    }
    else {
      remainingGroups.push(group)
    }
  }

  const nextAliases = dedupeAliases(canonicalKey, collectedAliases)
  if (nextAliases.length === 0)
    return sanitizeActorMergeGroups(remainingGroups)

  const nextGroup: CustomActorMergeGroup = {
    id: canonicalKey,
    canonical,
    aliases: nextAliases,
    updatedAt: now,
  }

  return sanitizeActorMergeGroups([nextGroup, ...remainingGroups])
}

/** 从指定演员合并组中移出单个曾用名；若组内无剩余曾用名则自动解散该组 */
export function removeAliasFromActorMergeGroup(
  existing: readonly CustomActorMergeGroup[],
  groupId: string,
  aliasName: string,
  now = Date.now(),
): CustomActorMergeGroup[] {
  const targetKey = normalizeActorMergeKey(aliasName)
  if (!groupId || !targetKey)
    return sanitizeActorMergeGroups(existing)

  const next = existing.map((group) => {
    if (group.id !== groupId)
      return group
    return {
      ...group,
      aliases: group.aliases.filter((item) => {
        if (item === aliasName)
          return false
        return normalizeActorMergeKey(item) !== targetKey
      }),
      updatedAt: now,
    }
  })

  return sanitizeActorMergeGroups(next)
}

/** 解散指定的演员合并组 */
export function removeActorMergeGroup(
  existing: readonly CustomActorMergeGroup[],
  groupId: string,
): CustomActorMergeGroup[] {
  if (!groupId)
    return sanitizeActorMergeGroups(existing)
  return sanitizeActorMergeGroups(existing.filter(group => group.id !== groupId))
}
