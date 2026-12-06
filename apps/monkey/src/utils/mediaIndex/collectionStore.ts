import type { CollectionCustomMeta, ManualCollection, ManualCollectionScope } from './types'

export const COLLECTION_CUSTOM_META_STORAGE_KEY = '115Master_library_collection_meta_v1'
export const UNGROUPED_COLLECTION_CIDS_STORAGE_KEY = '115Master_library_ungrouped_collections_v1'
export const MANUAL_COLLECTIONS_STORAGE_KEY = '115Master_library_manual_collections_v1'

export interface ParsedCollectionMediaKey {
  kind: 'manual' | 'series' | 'folder'
  id: string
  sectionId?: string
}

/** 解析合集 mediaKey（兼容 `sec:<sectionId>:` 前缀），区分手动合集、剧集合集与目录合集 */
export function parseCollectionMediaKey(mediaKey: string): ParsedCollectionMediaKey | null {
  const trimmed = mediaKey.trim()
  if (!trimmed)
    return null

  let sectionId: string | undefined
  let unprefixed = trimmed
  if (trimmed.startsWith('sec:')) {
    const secondColon = trimmed.indexOf(':', 4)
    if (secondColon <= 4)
      return null
    sectionId = trimmed.slice(4, secondColon)
    unprefixed = trimmed.slice(secondColon + 1)
  }

  if (!unprefixed.startsWith('collection:'))
    return null

  const rawId = unprefixed.slice('collection:'.length)
  if (!rawId)
    return null

  if (rawId.startsWith('manual:')) {
    const id = rawId.slice('manual:'.length)
    return id ? { kind: 'manual', id, ...(sectionId ? { sectionId } : {}) } : null
  }
  if (rawId.startsWith('series:')) {
    const id = rawId.slice('series:'.length)
    return id ? { kind: 'series', id, ...(sectionId ? { sectionId } : {}) } : null
  }
  return { kind: 'folder', id: rawId, ...(sectionId ? { sectionId } : {}) }
}

/** 将逗号、顿号或换行分隔的标签文本归一化为去重后的字符串数组 */
export function normalizeCollectionTags(input: string | readonly string[]): string[] {
  const rawList = typeof input === 'string'
    ? input.split(/[,，、\n]/)
    : input
  const seen = new Set<string>()
  const result: string[] = []
  for (const item of rawList) {
    const trimmed = item.trim()
    if (!trimmed || seen.has(trimmed))
      continue
    seen.add(trimmed)
    result.push(trimmed)
  }
  return result
}

/** 清洗并规范化合集自定义元数据；所有字段均为空时返回 null 表示清除自定义 */
export function sanitizeCollectionCustomMeta(
  cid: string,
  patch: {
    title?: string
    overview?: string
    genres?: readonly string[]
    actors?: readonly string[]
  },
  now = Date.now(),
): CollectionCustomMeta | null {
  const normalizedCid = cid.trim()
  if (!normalizedCid)
    return null

  const title = patch.title?.trim() ?? ''
  const overview = patch.overview?.trim() ?? ''
  const genres = patch.genres ? normalizeCollectionTags(patch.genres) : []
  const actors = patch.actors ? normalizeCollectionTags(patch.actors) : []

  if (!title && !overview && genres.length === 0 && actors.length === 0)
    return null

  return {
    cid: normalizedCid,
    ...(title ? { title } : {}),
    ...(overview ? { overview } : {}),
    ...(genres.length > 0 ? { genres } : {}),
    ...(actors.length > 0 ? { actors } : {}),
    updatedAt: now,
  }
}

function dedupeFids(fids: readonly string[]): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const fid of fids) {
    const trimmed = fid.trim()
    if (!trimmed || seen.has(trimmed))
      continue
    seen.add(trimmed)
    result.push(trimmed)
  }
  return result
}

/** 清洗手动合集列表，确保标题/文件非空且每个 fid 至多归属一个手动合集（后更新者优先） */
export function sanitizeManualCollections(
  list: readonly ManualCollection[],
): ManualCollection[] {
  if (!Array.isArray(list) || list.length === 0)
    return []

  const ordered = [...list].sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
  const claimedFids = new Set<string>()
  const result: ManualCollection[] = []

  for (const item of ordered) {
    const id = item?.id?.trim() ?? ''
    const title = item?.title?.trim() ?? ''
    if (!id || !title)
      continue
    const scope: ManualCollectionScope = item.scope === 'cinema' ? 'cinema' : 'jav'
    const sectionId = item.sectionId?.trim() || undefined
    const fids: string[] = []
    for (const fid of dedupeFids(Array.isArray(item.fids) ? item.fids : [])) {
      if (claimedFids.has(fid))
        continue
      claimedFids.add(fid)
      fids.push(fid)
    }
    if (fids.length === 0)
      continue

    const overview = item.overview?.trim() || undefined
    const genres = item.genres ? normalizeCollectionTags(item.genres) : undefined
    const actors = item.actors ? normalizeCollectionTags(item.actors) : undefined
    const coverUrl = item.coverUrl?.trim() || undefined
    const coverReferer = item.coverReferer?.trim() || undefined

    result.push({
      id,
      title,
      scope,
      ...(sectionId ? { sectionId } : {}),
      fids,
      ...(coverUrl ? { coverUrl } : {}),
      ...(coverReferer ? { coverReferer } : {}),
      ...(overview ? { overview } : {}),
      ...(genres && genres.length > 0 ? { genres } : {}),
      ...(actors && actors.length > 0 ? { actors } : {}),
      createdAt: Number.isFinite(item.createdAt) ? item.createdAt : Date.now(),
      updatedAt: Number.isFinite(item.updatedAt) ? item.updatedAt : Date.now(),
    })
  }

  return result
}

export interface CreateManualCollectionInput {
  title: string
  scope: ManualCollectionScope
  sectionId?: string
  fids: readonly string[]
  coverUrl?: string
  coverReferer?: string
  overview?: string
  genres?: readonly string[]
  actors?: readonly string[]
}

/** 创建新的手动合集并自动从旧手动合集中迁移冲突 fid */
export function createManualCollectionRecord(
  existing: readonly ManualCollection[],
  input: CreateManualCollectionInput,
  now = Date.now(),
): { collections: ManualCollection[], created: ManualCollection | null } {
  const title = input.title.trim()
  const fids = dedupeFids(input.fids)
  if (!title || fids.length === 0)
    return { collections: sanitizeManualCollections(existing), created: null }

  const id = `mc_${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}`
  const genres = input.genres ? normalizeCollectionTags(input.genres) : []
  const actors = input.actors ? normalizeCollectionTags(input.actors) : []
  const created: ManualCollection = {
    id,
    title,
    scope: input.scope,
    ...(input.sectionId?.trim() ? { sectionId: input.sectionId.trim() } : {}),
    fids,
    ...(input.coverUrl?.trim() ? { coverUrl: input.coverUrl.trim() } : {}),
    ...(input.coverReferer?.trim() ? { coverReferer: input.coverReferer.trim() } : {}),
    ...(input.overview?.trim() ? { overview: input.overview.trim() } : {}),
    ...(genres.length > 0 ? { genres } : {}),
    ...(actors.length > 0 ? { actors } : {}),
    createdAt: now,
    updatedAt: now,
  }

  const collections = sanitizeManualCollections([created, ...existing])
  const sanitizedCreated = collections.find(item => item.id === id) ?? null
  return { collections, created: sanitizedCreated }
}

/** 向已有手动合集追加视频 fid */
export function appendFidsToManualCollection(
  existing: readonly ManualCollection[],
  collectionId: string,
  fidsToAdd: readonly string[],
  now = Date.now(),
): ManualCollection[] {
  const targetId = collectionId.trim()
  const extraFids = dedupeFids(fidsToAdd)
  if (!targetId || extraFids.length === 0)
    return sanitizeManualCollections(existing)

  const target = existing.find(item => item.id === targetId)
  if (!target)
    return sanitizeManualCollections(existing)

  const updatedTarget: ManualCollection = {
    ...target,
    fids: dedupeFids([...target.fids, ...extraFids]),
    updatedAt: now,
  }
  return sanitizeManualCollections([
    updatedTarget,
    ...existing.filter(item => item.id !== targetId),
  ])
}

/** 更新手动合集的标题、简介、标签、演员或封面 */
export function updateManualCollectionRecord(
  existing: readonly ManualCollection[],
  collectionId: string,
  patch: {
    title?: string
    overview?: string
    genres?: readonly string[]
    actors?: readonly string[]
    coverUrl?: string
    coverReferer?: string
  },
  now = Date.now(),
): ManualCollection[] {
  const targetId = collectionId.trim()
  if (!targetId)
    return sanitizeManualCollections(existing)

  return sanitizeManualCollections(
    existing.map((item) => {
      if (item.id !== targetId)
        return item
      const nextTitle = patch.title !== undefined ? patch.title.trim() : item.title
      const nextOverview = patch.overview !== undefined ? patch.overview.trim() : item.overview
      const nextGenres = patch.genres !== undefined ? normalizeCollectionTags(patch.genres) : item.genres
      const nextActors = patch.actors !== undefined ? normalizeCollectionTags(patch.actors) : item.actors
      const nextCoverUrl = patch.coverUrl !== undefined ? patch.coverUrl.trim() : item.coverUrl
      const nextCoverReferer = patch.coverReferer !== undefined ? patch.coverReferer.trim() : item.coverReferer

      return {
        ...item,
        title: nextTitle || item.title,
        overview: nextOverview || undefined,
        genres: nextGenres && nextGenres.length > 0 ? nextGenres : undefined,
        actors: nextActors && nextActors.length > 0 ? nextActors : undefined,
        coverUrl: nextCoverUrl || undefined,
        coverReferer: nextCoverReferer || undefined,
        updatedAt: now,
      }
    }),
  )
}

/** 从手动合集中移除指定 fid；若剩余为空则自动解散该合集 */
export function removeFidsFromManualCollection(
  existing: readonly ManualCollection[],
  collectionId: string,
  fidsToRemove: readonly string[],
  now = Date.now(),
): ManualCollection[] {
  const targetId = collectionId.trim()
  const removeSet = new Set(dedupeFids(fidsToRemove))
  if (!targetId || removeSet.size === 0)
    return sanitizeManualCollections(existing)

  return sanitizeManualCollections(
    existing.map((item) => {
      if (item.id !== targetId)
        return item
      return {
        ...item,
        fids: item.fids.filter(fid => !removeSet.has(fid)),
        updatedAt: now,
      }
    }),
  )
}

/** 解散指定手动合集 */
export function dissolveManualCollectionRecord(
  existing: readonly ManualCollection[],
  collectionId: string,
): ManualCollection[] {
  const targetId = collectionId.trim()
  if (!targetId)
    return sanitizeManualCollections(existing)
  return sanitizeManualCollections(existing.filter(item => item.id !== targetId))
}
