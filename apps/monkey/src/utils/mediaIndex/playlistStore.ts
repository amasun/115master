import type { LibraryEntry, MediaPlaylist, MediaPlaylistItem } from './types'

export const MEDIA_PLAYLISTS_STORAGE_KEY = '115Master_library_playlists_v1'
export const MAX_PLAYLIST_NAME_LENGTH = 40
export const MAX_PLAYLIST_DESCRIPTION_LENGTH = 200

export interface CreateMediaPlaylistInput {
  name: string
  description?: string
  pinnedToSider?: boolean
  entries?: readonly Pick<LibraryEntry, 'mediaKey' | 'files'>[]
}

export interface UpdateMediaPlaylistPatch {
  name?: string
  description?: string
  pinnedToSider?: boolean
  items?: readonly MediaPlaylistItem[]
}

export interface PlaylistSelectionChange {
  playlistId: string
  action: 'add' | 'remove'
}

export interface PlaylistMembershipIndex {
  entryKeysByPlaylistId: Map<string, Set<string>>
  orderMapByPlaylistId: Map<string, Map<string, number>>
  resolvedEntriesByPlaylistId: Map<string, LibraryEntry[]>
  playlistsByMediaKey: Map<string, MediaPlaylist[]>
}

export function parsePlaylistViewId(view: string): string | null {
  const trimmed = view.trim()
  if (!trimmed.startsWith('playlist:'))
    return null
  const id = trimmed.slice('playlist:'.length).trim()
  return id || null
}

function dedupeFids(fids: unknown): string[] {
  if (!Array.isArray(fids))
    return []
  const seen = new Set<string>()
  const result: string[] = []
  for (const raw of fids) {
    if (typeof raw !== 'string')
      continue
    const trimmed = raw.trim()
    if (!trimmed || seen.has(trimmed))
      continue
    seen.add(trimmed)
    result.push(trimmed)
  }
  return result
}

function sanitizePlaylistItems(rawItems: unknown, fallbackTime = Date.now()): MediaPlaylistItem[] {
  if (!Array.isArray(rawItems))
    return []
  const byKey = new Map<string, MediaPlaylistItem>()
  const order: string[] = []

  for (const raw of rawItems) {
    if (!raw || typeof raw !== 'object')
      continue
    const candidate = raw as Partial<MediaPlaylistItem>
    const mediaKey = typeof candidate.mediaKey === 'string' ? candidate.mediaKey.trim() : ''
    if (!mediaKey)
      continue
    const fids = dedupeFids(candidate.fids)
    const addedAt = typeof candidate.addedAt === 'number' && Number.isFinite(candidate.addedAt)
      ? candidate.addedAt
      : fallbackTime

    const existing = byKey.get(mediaKey)
    if (existing) {
      const mergedFids = dedupeFids([...(existing.fids ?? []), ...fids])
      existing.fids = mergedFids.length > 0 ? mergedFids : undefined
      if (addedAt < existing.addedAt)
        existing.addedAt = addedAt
      continue
    }

    byKey.set(mediaKey, {
      mediaKey,
      ...(fids.length > 0 ? { fids } : {}),
      addedAt,
    })
    order.push(mediaKey)
  }

  return order.map(key => byKey.get(key)!).filter(Boolean)
}

function normalizeName(name: string): string {
  return name.trim().slice(0, MAX_PLAYLIST_NAME_LENGTH)
}

function normalizeDescription(description?: string): string | undefined {
  if (typeof description !== 'string')
    return undefined
  const trimmed = description.trim().slice(0, MAX_PLAYLIST_DESCRIPTION_LENGTH)
  return trimmed || undefined
}

export function sanitizeMediaPlaylists(raw: unknown): MediaPlaylist[] {
  if (!Array.isArray(raw) || raw.length === 0)
    return []

  const seenIds = new Set<string>()
  const result: MediaPlaylist[] = []
  const now = Date.now()

  for (const item of raw) {
    if (!item || typeof item !== 'object')
      continue
    const candidate = item as Partial<MediaPlaylist>
    const id = typeof candidate.id === 'string' ? candidate.id.trim() : ''
    const name = typeof candidate.name === 'string' ? normalizeName(candidate.name) : ''
    if (!id || !name || seenIds.has(id))
      continue
    seenIds.add(id)

    const createdAt = typeof candidate.createdAt === 'number' && Number.isFinite(candidate.createdAt)
      ? candidate.createdAt
      : now
    const updatedAt = typeof candidate.updatedAt === 'number' && Number.isFinite(candidate.updatedAt)
      ? candidate.updatedAt
      : createdAt
    const description = normalizeDescription(candidate.description)
    const pinnedToSider = candidate.pinnedToSider === true
    const items = sanitizePlaylistItems(candidate.items, createdAt)

    result.push({
      id,
      name,
      ...(description ? { description } : {}),
      ...(pinnedToSider ? { pinnedToSider: true } : {}),
      items,
      createdAt,
      updatedAt,
    })
  }

  return result
}

function entryToPlaylistItem(
  entry: Pick<LibraryEntry, 'mediaKey' | 'files'>,
  addedAt: number,
): MediaPlaylistItem {
  const fids = dedupeFids(entry.files.map(file => file.fid))
  return {
    mediaKey: entry.mediaKey.trim(),
    ...(fids.length > 0 ? { fids } : {}),
    addedAt,
  }
}

export function createMediaPlaylistRecord(
  existing: readonly MediaPlaylist[],
  input: CreateMediaPlaylistInput,
  now = Date.now(),
): { playlists: MediaPlaylist[], created: MediaPlaylist | null } {
  const sanitizedExisting = sanitizeMediaPlaylists(existing)
  const name = normalizeName(input.name)
  if (!name)
    return { playlists: sanitizedExisting, created: null }

  const id = `pl_${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}`
  const description = normalizeDescription(input.description)
  const items = sanitizePlaylistItems(
    (input.entries ?? [])
      .filter(entry => Boolean(entry.mediaKey?.trim()))
      .map(entry => entryToPlaylistItem(entry, now)),
    now,
  )

  const created: MediaPlaylist = {
    id,
    name,
    ...(description ? { description } : {}),
    ...(input.pinnedToSider ? { pinnedToSider: true } : {}),
    items,
    createdAt: now,
    updatedAt: now,
  }

  return {
    playlists: [...sanitizedExisting, created],
    created,
  }
}

export function updateMediaPlaylistRecord(
  existing: readonly MediaPlaylist[],
  playlistId: string,
  patch: UpdateMediaPlaylistPatch,
  now = Date.now(),
): MediaPlaylist[] {
  const targetId = playlistId.trim()
  const sanitized = sanitizeMediaPlaylists(existing)
  if (!targetId)
    return sanitized

  return sanitized.map((item) => {
    if (item.id !== targetId)
      return item
    const nextName = patch.name !== undefined ? normalizeName(patch.name) : item.name
    const nextDescription = patch.description !== undefined
      ? normalizeDescription(patch.description)
      : item.description
    const nextPinned = patch.pinnedToSider !== undefined
      ? Boolean(patch.pinnedToSider)
      : Boolean(item.pinnedToSider)
    const nextItems = patch.items !== undefined
      ? sanitizePlaylistItems(patch.items, now)
      : item.items

    return {
      ...item,
      name: nextName || item.name,
      ...(nextDescription ? { description: nextDescription } : {}),
      ...(!nextDescription ? { description: undefined } : {}),
      ...(nextPinned ? { pinnedToSider: true } : {}),
      ...(!nextPinned ? { pinnedToSider: undefined } : {}),
      items: nextItems,
      updatedAt: now,
    }
  }).map((item) => {
    const cleaned = { ...item }
    if (cleaned.description === undefined)
      delete cleaned.description
    if (cleaned.pinnedToSider === undefined)
      delete cleaned.pinnedToSider
    return cleaned
  })
}

export function deleteMediaPlaylistRecord(
  existing: readonly MediaPlaylist[],
  playlistId: string,
): MediaPlaylist[] {
  const targetId = playlistId.trim()
  const sanitized = sanitizeMediaPlaylists(existing)
  if (!targetId)
    return sanitized
  return sanitized.filter(item => item.id !== targetId)
}

export function clearMediaPlaylistItemsRecord(
  existing: readonly MediaPlaylist[],
  playlistId: string,
  now = Date.now(),
): MediaPlaylist[] {
  return updateMediaPlaylistRecord(existing, playlistId, { items: [] }, now)
}

export function toggleMediaPlaylistPinned(
  existing: readonly MediaPlaylist[],
  playlistId: string,
  now = Date.now(),
): { playlists: MediaPlaylist[], pinned: boolean } {
  const sanitized = sanitizeMediaPlaylists(existing)
  const target = sanitized.find(item => item.id === playlistId.trim())
  if (!target)
    return { playlists: sanitized, pinned: false }
  const nextPinned = !target.pinnedToSider
  return {
    playlists: updateMediaPlaylistRecord(sanitized, target.id, { pinnedToSider: nextPinned }, now),
    pinned: nextPinned,
  }
}

export function addEntriesToMediaPlaylist(
  existing: readonly MediaPlaylist[],
  playlistId: string,
  entriesToAdd: readonly Pick<LibraryEntry, 'mediaKey' | 'files'>[],
  now = Date.now(),
): { playlists: MediaPlaylist[], addedCount: number } {
  const targetId = playlistId.trim()
  const sanitized = sanitizeMediaPlaylists(existing)
  if (!targetId || entriesToAdd.length === 0)
    return { playlists: sanitized, addedCount: 0 }

  let addedCount = 0
  let changed = false

  const playlists = sanitized.map((playlist) => {
    if (playlist.id !== targetId)
      return playlist

    const nextItems = playlist.items.map(item => ({
      ...item,
      ...(item.fids ? { fids: [...item.fids] } : {}),
    }))

    for (const entry of entriesToAdd) {
      const entryKey = entry.mediaKey?.trim()
      if (!entryKey)
        continue
      const entryFids = dedupeFids(entry.files.map(file => file.fid))
      const entryFidSet = new Set(entryFids)

      const existingIdx = nextItems.findIndex(item =>
        item.mediaKey === entryKey
        || (item.fids?.some(fid => entryFidSet.has(fid)) ?? false),
      )

      if (existingIdx >= 0) {
        const current = nextItems[existingIdx]!
        const mergedFids = dedupeFids([...(current.fids ?? []), ...entryFids])
        if (current.mediaKey !== entryKey || mergedFids.length !== (current.fids?.length ?? 0)) {
          nextItems[existingIdx] = {
            ...current,
            mediaKey: entryKey,
            ...(mergedFids.length > 0 ? { fids: mergedFids } : {}),
          }
          changed = true
        }
        continue
      }

      nextItems.push(entryToPlaylistItem(entry, now))
      addedCount += 1
      changed = true
    }

    if (!changed)
      return playlist

    return {
      ...playlist,
      items: nextItems,
      updatedAt: now,
    }
  })

  return { playlists, addedCount }
}

export function removeEntriesFromMediaPlaylist(
  existing: readonly MediaPlaylist[],
  playlistId: string,
  entriesToRemove: readonly Pick<LibraryEntry, 'mediaKey' | 'files'>[],
  now = Date.now(),
): { playlists: MediaPlaylist[], removedCount: number } {
  const targetId = playlistId.trim()
  const sanitized = sanitizeMediaPlaylists(existing)
  if (!targetId || entriesToRemove.length === 0)
    return { playlists: sanitized, removedCount: 0 }

  const removeKeySet = new Set(
    entriesToRemove.map(entry => entry.mediaKey?.trim()).filter((key): key is string => Boolean(key)),
  )
  const removeFidSet = new Set(
    entriesToRemove.flatMap(entry => entry.files.map(file => file.fid?.trim()).filter((fid): fid is string => Boolean(fid))),
  )

  if (removeKeySet.size === 0 && removeFidSet.size === 0)
    return { playlists: sanitized, removedCount: 0 }

  let removedCount = 0

  const playlists = sanitized.map((playlist) => {
    if (playlist.id !== targetId)
      return playlist

    const nextItems = playlist.items.filter((item) => {
      const hitByKey = removeKeySet.has(item.mediaKey)
      const hitByFids = Boolean(item.fids && item.fids.length > 0 && item.fids.every(fid => removeFidSet.has(fid)))
      if (hitByKey || hitByFids) {
        removedCount += 1
        return false
      }
      return true
    })

    if (nextItems.length === playlist.items.length)
      return playlist

    return {
      ...playlist,
      items: nextItems,
      updatedAt: now,
    }
  })

  return { playlists, removedCount }
}

export function applyBatchPlaylistSelection(
  existing: readonly MediaPlaylist[],
  entries: readonly Pick<LibraryEntry, 'mediaKey' | 'files'>[],
  changes: readonly PlaylistSelectionChange[],
  now = Date.now(),
): MediaPlaylist[] {
  let current = sanitizeMediaPlaylists(existing)
  for (const change of changes) {
    if (change.action === 'add')
      current = addEntriesToMediaPlaylist(current, change.playlistId, entries, now).playlists
    else if (change.action === 'remove')
      current = removeEntriesFromMediaPlaylist(current, change.playlistId, entries, now).playlists
  }
  return current
}

export function mergeMediaPlaylists(
  local: readonly MediaPlaylist[],
  incoming: readonly MediaPlaylist[],
): MediaPlaylist[] {
  const sanitizedLocal = sanitizeMediaPlaylists(local)
  const sanitizedIncoming = sanitizeMediaPlaylists(incoming)
  if (sanitizedLocal.length === 0)
    return sanitizedIncoming
  if (sanitizedIncoming.length === 0)
    return sanitizedLocal

  const mergedById = new Map<string, MediaPlaylist>()
  const order: string[] = []

  for (const playlist of sanitizedLocal) {
    mergedById.set(playlist.id, playlist)
    order.push(playlist.id)
  }

  for (const incomingPlaylist of sanitizedIncoming) {
    const existing = mergedById.get(incomingPlaylist.id)
    if (!existing) {
      mergedById.set(incomingPlaylist.id, incomingPlaylist)
      order.push(incomingPlaylist.id)
      continue
    }

    const preferIncomingMeta = incomingPlaylist.updatedAt >= existing.updatedAt
    const itemByKey = new Map<string, MediaPlaylistItem>()
    const itemOrder: string[] = []

    const absorbItem = (item: MediaPlaylistItem) => {
      const current = itemByKey.get(item.mediaKey)
      if (!current) {
        itemByKey.set(item.mediaKey, {
          mediaKey: item.mediaKey,
          ...(item.fids?.length ? { fids: [...item.fids] } : {}),
          addedAt: item.addedAt,
        })
        itemOrder.push(item.mediaKey)
        return
      }
      const mergedFids = dedupeFids([...(current.fids ?? []), ...(item.fids ?? [])])
      current.fids = mergedFids.length > 0 ? mergedFids : undefined
      if (item.addedAt < current.addedAt)
        current.addedAt = item.addedAt
    }

    for (const item of existing.items)
      absorbItem(item)
    for (const item of incomingPlaylist.items)
      absorbItem(item)

    const nextName = preferIncomingMeta ? incomingPlaylist.name : existing.name
    const nextDescription = preferIncomingMeta ? incomingPlaylist.description : existing.description
    const nextPinned = preferIncomingMeta ? incomingPlaylist.pinnedToSider : existing.pinnedToSider

    mergedById.set(incomingPlaylist.id, {
      id: existing.id,
      name: nextName,
      ...(nextDescription ? { description: nextDescription } : {}),
      ...(nextPinned ? { pinnedToSider: true } : {}),
      items: itemOrder.map(key => itemByKey.get(key)!).filter(Boolean),
      createdAt: Math.min(existing.createdAt, incomingPlaylist.createdAt),
      updatedAt: Math.max(existing.updatedAt, incomingPlaylist.updatedAt),
    })
  }

  return order.map(id => mergedById.get(id)!).filter(Boolean)
}

export function buildPlaylistMembershipIndex(
  playlists: readonly MediaPlaylist[],
  entries: readonly LibraryEntry[],
  entryMap?: ReadonlyMap<string, LibraryEntry>,
): PlaylistMembershipIndex {
  const entryKeysByPlaylistId = new Map<string, Set<string>>()
  const orderMapByPlaylistId = new Map<string, Map<string, number>>()
  const resolvedEntriesByPlaylistId = new Map<string, LibraryEntry[]>()
  const playlistsByMediaKey = new Map<string, MediaPlaylist[]>()

  if (playlists.length === 0) {
    return {
      entryKeysByPlaylistId,
      orderMapByPlaylistId,
      resolvedEntriesByPlaylistId,
      playlistsByMediaKey,
    }
  }

  const map = entryMap ?? new Map(entries.map(entry => [entry.mediaKey, entry]))
  let fidToEntry: Map<string, LibraryEntry> | null = null
  const getFidToEntry = () => {
    if (fidToEntry)
      return fidToEntry
    fidToEntry = new Map<string, LibraryEntry>()
    for (const entry of entries) {
      for (const file of entry.files) {
        if (file.fid && !fidToEntry.has(file.fid))
          fidToEntry.set(file.fid, entry)
      }
    }
    return fidToEntry
  }

  for (const playlist of playlists) {
    const keySet = new Set<string>()
    const orderMap = new Map<string, number>()
    const resolvedEntries: LibraryEntry[] = []

    for (const item of playlist.items) {
      let resolved = map.get(item.mediaKey)
      if (!resolved && item.fids && item.fids.length > 0) {
        const fidMap = getFidToEntry()
        for (const fid of item.fids) {
          const hit = fidMap.get(fid)
          if (hit) {
            resolved = hit
            break
          }
        }
      }
      if (!resolved || keySet.has(resolved.mediaKey))
        continue

      keySet.add(resolved.mediaKey)
      orderMap.set(resolved.mediaKey, resolvedEntries.length)
      resolvedEntries.push(resolved)

      const belongList = playlistsByMediaKey.get(resolved.mediaKey)
      if (belongList)
        belongList.push(playlist)
      else
        playlistsByMediaKey.set(resolved.mediaKey, [playlist])
    }

    entryKeysByPlaylistId.set(playlist.id, keySet)
    orderMapByPlaylistId.set(playlist.id, orderMap)
    resolvedEntriesByPlaylistId.set(playlist.id, resolvedEntries)
  }

  return {
    entryKeysByPlaylistId,
    orderMapByPlaylistId,
    resolvedEntriesByPlaylistId,
    playlistsByMediaKey,
  }
}
