import type { ComputedRef, Ref, ShallowRef } from 'vue'
import type { MediaImagePickerTarget } from './types'
import type { ActorFacetStat, LibraryIndex } from '@/utils/mediaIndex'
import { actressFaceDB } from '@/utils/actressFaceDB'
import { normalizeActressName } from '@/utils/actressNameMatcher'
import { enqueueBackgroundDriveTask } from '@/utils/driveBackgroundQueue'
import { pullUserNoteFromFileDesc, pushUserNoteToFileDesc } from '@/utils/markers/descCodec'
import {
  compressCustomAvatar,
  compressCustomCover,
  invalidatePosterThumbMemoryCache,
  removeCustomAvatar,
  removeCustomCover,
  saveCustomAvatar,
  saveCustomCover,
} from '@/utils/mediaIndex'

export interface LibraryActorAndNotesContext {
  libraryIndex: ShallowRef<LibraryIndex>
  hiddenActorKeys: Ref<string[]>
  hiddenActorKeySet: ComputedRef<Set<string>>
  favoriteActorKeys: Ref<string[]>
  favoriteActorKeySet: ComputedRef<Set<string>>
  actorNotes: Ref<Record<string, string>>
  mediaNotes: Ref<Record<string, string>>
  actorAvatars: ShallowRef<Record<string, string>>
  customCoverKeys: ShallowRef<Set<string>>
  customCoverVersions: ShallowRef<Record<string, number>>
  customAvatarUrls: ShallowRef<Record<string, string>>
  imagePickerTarget: ShallowRef<MediaImagePickerTarget | null>
  checkedAvatarActors: Set<string>
  logger: { warn: (...args: unknown[]) => void }
}

export function createLibraryActorAndNotes(ctx: LibraryActorAndNotesContext) {
  let avatarTaskRunning = false
  let avatarTaskPaused = false

  function pauseActorAvatarMatch() {
    avatarTaskPaused = true
  }

  async function matchActorAvatars(stats: ActorFacetStat[]) {
    if (avatarTaskRunning || stats.length === 0)
      return

    const pending = stats.filter(stat => !ctx.checkedAvatarActors.has(stat.name))
    if (pending.length === 0)
      return

    avatarTaskRunning = true
    avatarTaskPaused = false
    try {
      await actressFaceDB.init()
      let updates: Record<string, string> = {}

      let processed = 0
      for (const stat of pending) {
        if (avatarTaskPaused)
          break
        ctx.checkedAvatarActors.add(stat.name)
        const candidates = [stat.name, ...stat.aliases]
        for (const candidate of candidates) {
          const matched = await actressFaceDB.findActress(candidate, 'name')
          if (matched?.url) {
            updates[stat.name] = matched.url
            break
          }
        }
        processed += 1
        if (processed % 60 === 0 && Object.keys(updates).length > 0) {
          ctx.actorAvatars.value = { ...ctx.actorAvatars.value, ...updates }
          updates = {}
        }
        if (processed % 15 === 0)
          await new Promise<void>(resolve => setTimeout(resolve, 0))
      }

      if (Object.keys(updates).length > 0)
        ctx.actorAvatars.value = { ...ctx.actorAvatars.value, ...updates }
    }
    catch (error) {
      ctx.logger.warn('匹配演员头像库失败', error)
    }
    finally {
      avatarTaskRunning = false
    }
  }

  /** 仅针对少量指定演员按需匹配头像（供详情页/演员侧栏使用，不触发全量扫描） */
  async function matchSpecificActorAvatars(names: string[]) {
    const uniqueNames = Array.from(new Set(names.map(name => name.trim()).filter(Boolean)))
    const pendingNames = uniqueNames.filter(
      name => !ctx.checkedAvatarActors.has(name) && !ctx.actorAvatars.value[name],
    )
    if (pendingNames.length === 0)
      return

    try {
      await actressFaceDB.init()
      const updates: Record<string, string> = {}
      const stats = ctx.libraryIndex.value.actorStats

      for (const name of pendingNames) {
        if (ctx.checkedAvatarActors.has(name) || ctx.actorAvatars.value[name])
          continue
        ctx.checkedAvatarActors.add(name)
        const normalized = normalizeActressName(name) || name.toLowerCase()
        const stat = stats.find(
          item => item.name === name || item.key === normalized || item.aliases.includes(name),
        )
        const candidates = stat
          ? Array.from(new Set([name, stat.name, ...stat.aliases]))
          : [name]

        for (const candidate of candidates) {
          const matched = await actressFaceDB.findActress(candidate, 'name')
          if (matched?.url) {
            updates[name] = matched.url
            if (stat?.name && !ctx.actorAvatars.value[stat.name])
              updates[stat.name] = matched.url
            break
          }
        }
      }

      if (Object.keys(updates).length > 0)
        ctx.actorAvatars.value = { ...ctx.actorAvatars.value, ...updates }
    }
    catch (error) {
      ctx.logger.warn('按需匹配演员头像失败', error)
    }
  }

  function isActorHidden(actorKey: string): boolean {
    return ctx.hiddenActorKeySet.value.has(actorKey)
  }

  function hideActor(actorKey: string) {
    if (!actorKey || ctx.hiddenActorKeySet.value.has(actorKey))
      return
    ctx.hiddenActorKeys.value = [...ctx.hiddenActorKeys.value, actorKey]
  }

  function unhideActor(actorKey: string) {
    if (!ctx.hiddenActorKeySet.value.has(actorKey))
      return
    ctx.hiddenActorKeys.value = ctx.hiddenActorKeys.value.filter(key => key !== actorKey)
  }

  function isActorFavorite(actorKey: string): boolean {
    return ctx.favoriteActorKeySet.value.has(actorKey)
  }

  function toggleFavoriteActor(actorKey: string): boolean {
    if (!actorKey)
      return false
    if (ctx.favoriteActorKeySet.value.has(actorKey)) {
      ctx.favoriteActorKeys.value = ctx.favoriteActorKeys.value.filter(key => key !== actorKey)
      return false
    }
    ctx.favoriteActorKeys.value = [...ctx.favoriteActorKeys.value, actorKey]
    return true
  }

  function getActorNote(actorKey: string): string {
    return actorKey ? (ctx.actorNotes.value[actorKey] ?? '') : ''
  }

  function setActorNote(actorKey: string, note: string) {
    if (!actorKey)
      return
    const trimmed = note.trim()
    const next = { ...ctx.actorNotes.value }
    if (trimmed)
      next[actorKey] = trimmed
    else
      delete next[actorKey]
    ctx.actorNotes.value = next
  }

  function getMediaNote(mediaKey: string): string {
    return mediaKey ? (ctx.mediaNotes.value[mediaKey] ?? '') : ''
  }

  async function setMediaNote(
    mediaKey: string,
    note: string,
    options?: {
      syncToDriveFileIds?: string[]
      background?: boolean
      onSynced?: (res: { syncedCount: number, failedCount: number, truncated?: boolean }) => void
    },
  ): Promise<{ syncedCount: number, failedCount: number, truncated?: boolean, queued?: boolean }> {
    if (!mediaKey)
      return { syncedCount: 0, failedCount: 0 }
    const trimmed = note.trim()
    const next = { ...ctx.mediaNotes.value }
    if (trimmed)
      next[mediaKey] = trimmed
    else
      delete next[mediaKey]
    ctx.mediaNotes.value = next

    const fileIds = Array.from(new Set((options?.syncToDriveFileIds ?? []).filter(Boolean)))
    if (fileIds.length === 0)
      return { syncedCount: 0, failedCount: 0 }

    const syncFiles = async () => {
      let syncedCount = 0
      let failedCount = 0
      let truncated = false
      for (const fileId of fileIds) {
        const res = await pushUserNoteToFileDesc(fileId, trimmed)
        if (res.ok) {
          syncedCount += 1
        }
        else {
          failedCount += 1
          if (res.truncated)
            truncated = true
        }
      }
      return { syncedCount, failedCount, truncated }
    }

    if (options?.background) {
      void enqueueBackgroundDriveTask('同步片名备注到 115', async () => {
        const result = await syncFiles()
        options.onSynced?.(result)
      })
      return { syncedCount: 0, failedCount: 0, queued: true }
    }

    const result = await syncFiles()
    options?.onSynced?.(result)
    return result
  }

  async function syncMediaNoteFromDrive(mediaKey: string, fileId: string): Promise<string | null> {
    if (!mediaKey || !fileId)
      return null
    const remoteNote = await pullUserNoteFromFileDesc(fileId)
    if (remoteNote === null)
      return null
    if (remoteNote && remoteNote !== (ctx.mediaNotes.value[mediaKey] ?? '')) {
      ctx.mediaNotes.value = {
        ...ctx.mediaNotes.value,
        [mediaKey]: remoteNote,
      }
    }
    return remoteNote
  }

  function resolveActorStorageKey(name: string, explicitKey?: string): string {
    if (explicitKey)
      return explicitKey
    const normalized = normalizeActressName(name) || name.trim().toLowerCase()
    const matched = ctx.libraryIndex.value.actorStats.find(stat =>
      stat.key === normalized
      || stat.name === name
      || stat.aliases.includes(name),
    )
    return matched?.key ?? normalized
  }

  function getActorAvatarUrl(actor: { key?: string, name: string, avatarUrl?: string }): string {
    const key = resolveActorStorageKey(actor.name, actor.key)
    return ctx.customAvatarUrls.value[key] || ctx.actorAvatars.value[actor.name] || actor.avatarUrl || ''
  }

  function openCoverPicker(mediaKey: string) {
    const entry = ctx.libraryIndex.value.entryMap.get(mediaKey)
    if (!entry)
      return
    ctx.imagePickerTarget.value = {
      mode: 'cover',
      mediaKey,
      title: entry.meta?.title || entry.externalId || entry.files[0]?.name || '未命名作品',
      externalId: entry.externalId,
    }
  }

  function openAvatarPicker(actor: { key?: string, name: string, aliases?: string[], avatarUrl?: string }) {
    const actorKey = resolveActorStorageKey(actor.name, actor.key)
    const stat = ctx.libraryIndex.value.actorStats.find(item => item.key === actorKey)
    ctx.imagePickerTarget.value = {
      mode: 'avatar',
      actorKey,
      name: stat?.name || actor.name,
      aliases: actor.aliases ?? stat?.aliases,
      avatarUrl: actor.avatarUrl ?? stat?.avatarUrl,
    }
  }

  function closeImagePicker() {
    ctx.imagePickerTarget.value = null
  }

  function bumpCustomCoverVersion(mediaKey: string) {
    ctx.customCoverVersions.value = {
      ...ctx.customCoverVersions.value,
      [mediaKey]: (ctx.customCoverVersions.value[mediaKey] ?? 0) + 1,
    }
  }

  async function applyCustomCover(mediaKey: string, blob: Blob, sourceLabel: string) {
    const { thumbBlob, fullBlob } = await compressCustomCover(blob)
    await saveCustomCover({
      kind: 'cover',
      mediaKey,
      thumbBlob,
      fullBlob,
      sourceLabel,
      updatedAt: Date.now(),
    })
    const nextKeys = new Set(ctx.customCoverKeys.value)
    nextKeys.add(mediaKey)
    ctx.customCoverKeys.value = nextKeys
    invalidatePosterThumbMemoryCache(mediaKey)
    bumpCustomCoverVersion(mediaKey)
  }

  async function resetCustomCover(mediaKey: string) {
    await removeCustomCover(mediaKey)
    const nextKeys = new Set(ctx.customCoverKeys.value)
    nextKeys.delete(mediaKey)
    ctx.customCoverKeys.value = nextKeys
    invalidatePosterThumbMemoryCache(mediaKey)
    bumpCustomCoverVersion(mediaKey)
  }

  async function applyCustomAvatar(actorKey: string, blob: Blob, sourceLabel: string) {
    const compressed = await compressCustomAvatar(blob)
    await saveCustomAvatar({
      kind: 'avatar',
      actorKey,
      blob: compressed,
      sourceLabel,
      updatedAt: Date.now(),
    })
    const prevUrl = ctx.customAvatarUrls.value[actorKey]
    if (prevUrl)
      URL.revokeObjectURL(prevUrl)
    ctx.customAvatarUrls.value = {
      ...ctx.customAvatarUrls.value,
      [actorKey]: URL.createObjectURL(compressed),
    }
  }

  async function resetCustomAvatar(actorKey: string) {
    await removeCustomAvatar(actorKey)
    const prevUrl = ctx.customAvatarUrls.value[actorKey]
    if (prevUrl)
      URL.revokeObjectURL(prevUrl)
    const next = { ...ctx.customAvatarUrls.value }
    delete next[actorKey]
    ctx.customAvatarUrls.value = next
  }

  return {
    matchActorAvatars,
    matchSpecificActorAvatars,
    pauseActorAvatarMatch,
    isActorHidden,
    hideActor,
    unhideActor,
    isActorFavorite,
    toggleFavoriteActor,
    getActorNote,
    setActorNote,
    getMediaNote,
    setMediaNote,
    syncMediaNoteFromDrive,
    resolveActorStorageKey,
    getActorAvatarUrl,
    openCoverPicker,
    openAvatarPicker,
    closeImagePicker,
    bumpCustomCoverVersion,
    applyCustomCover,
    resetCustomCover,
    applyCustomAvatar,
    resetCustomAvatar,
  }
}
