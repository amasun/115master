import type { Share } from '@115master/drive115'
import type { ActionMenuGroup } from '@115master/ui'
import type { FileTagChange } from '@/utils/fileTag'
import type { IndexedVideoLabel, LibraryEntry, LibraryFileItem } from '@/utils/mediaIndex'
import { Api } from '@115master/drive115'
import { string } from '@115master/utils'
import { h, ref } from 'vue'
import { useAppDialog } from '@/app/dialog'
import { useToast } from '@/components'
import { composeRenamedName } from '@/hooks/useDriveAction/helpers'
import { useEd2kAction } from '@/hooks/useDriveAction/useEd2kAction'
import { useMoveAction } from '@/hooks/useDriveAction/useMoveAction'
import { useTagAction } from '@/hooks/useDriveAction/useTagAction'
import { I } from '@/icons'
import { useMediaLibraryStore } from '@/store/mediaLibrary'
import { useTagStore } from '@/store/tagList'
import { actionIcon } from '@/utils/action'
import { drive115 } from '@/utils/drive115Instance'
import { enqueueBackgroundDriveTask } from '@/utils/driveBackgroundQueue'
import { folderPathResolver } from '@/utils/driveFolderPath'
import { safeDeleteFiles } from '@/utils/mediaIndex'
import { buildNativeFolderUrl } from '@/utils/userSettings'
import { planEntriesMove } from './moveEntriesPlan'

/** 将影视库文件项映射为 useDriveAction 兼容的最小文件结构 */
function toDriveFileItem(file: LibraryFileItem): Share.Entity.FileItem {
  return {
    fc: 1,
    fid: file.fid,
    cid: file.cid,
    pc: file.pickCode,
    n: file.name,
    s: file.size,
    sha1: file.sha1 ?? '',
    iv: 1,
    m: file.starred ? 1 : 0,
    fl: (file.labels ?? []).map(label => ({
      id: label.id,
      name: label.name,
      color: label.color ?? '',
      sort: '',
      is_default: 0,
      update_time: '',
      create_time: '',
    })),
  } as unknown as Share.Entity.FileItem
}

/** 在新标签页打开原生 115 对应目录 */
export function openNativeFolder(cid: string) {
  const url = buildNativeFolderUrl(cid)
  window.open(url, '_blank', 'noopener,noreferrer')
}

export interface LibraryFileActionHooks {
  onDeleted?: (file: LibraryFileItem) => void
  onRenamed?: (file: LibraryFileItem, nextName: string) => void
}

/** 影视库单文件管理操作（星标、打标签、ED2K、重命名、移动、删除、打开原生目录） */
export function useLibraryFileActions() {
  const store = useMediaLibraryStore()
  const tagStore = useTagStore()
  const dialog = useAppDialog()
  const toast = useToast()
  const tagAction = useTagAction()
  const ed2kAction = useEd2kAction()
  const moveAction = useMoveAction()

  function mapTagChangesToUpdates(applied: FileTagChange[]) {
    return applied.map((change) => {
      const labels: IndexedVideoLabel[] = change.labelIds.map((id) => {
        const found = tagStore.tags.find(tag => tag.id === id)
        return {
          id,
          name: found?.name ?? id,
          ...(found?.color ? { color: found.color } : {}),
        }
      })
      return { fid: change.fileId, labels }
    })
  }

  async function toggleStar(file: LibraryFileItem): Promise<boolean> {
    const prev = Boolean(file.starred)
    const next = !prev
    await store.applyFilesStar([file.fid], next)
    toast.success(next ? '已星标收藏' : '已取消星标')

    void enqueueBackgroundDriveTask(next ? '星标收藏' : '取消星标', async () => {
      try {
        const res = await drive115.file.starFiles({
          file_id: [file.fid],
          star: next ? Api.FileApi.Req.MarkStatus.Mark : Api.FileApi.Req.MarkStatus.Unmark,
        })
        if (!res.state) {
          await store.applyFilesStar([file.fid], prev)
          toast.error(res.message || '星标同步失败，已恢复原状态')
        }
      }
      catch {
        await store.applyFilesStar([file.fid], prev)
        toast.error('星标同步失败，已恢复原状态')
      }
    })
    return true
  }

  async function editTags(file: LibraryFileItem): Promise<void> {
    await tagAction.tagBatch([toDriveFileItem(file)], {
      background: true,
      onQueued: () => {
        toast.info('正在后台更新标签...')
      },
      onApplied: async (applied) => {
        const updates = mapTagChangesToUpdates(applied)
        if (updates.length > 0) {
          await store.applyFilesLabels(updates)
          toast.success('已更新标签')
        }
      },
    })
  }

  async function generateEd2k(file: LibraryFileItem): Promise<void> {
    await ed2kAction.ed2k(toDriveFileItem(file))
  }

  async function renameFile(file: LibraryFileItem, hooks?: LibraryFileActionHooks): Promise<boolean> {
    const dialogRes = await dialog.prompt({
      title: '重命名',
      inputLabel: '文件名',
      placeholder: '请输入文件名',
      defaultValue: string.removeFileExtension(file.name),
      multiline: true,
      rows: 3,
    })
    if (!dialogRes)
      return false
    if (/[\r\n]/.test(dialogRes)) {
      await dialog.alert({
        title: '提示',
        content: '文件名不支持换行',
      })
      return false
    }

    const nextName = composeRenamedName(file.name, dialogRes)
    toast.info('正在后台重命名...')
    void enqueueBackgroundDriveTask(`重命名 ${file.name}`, async () => {
      try {
        const res = await drive115.file.batchRenameFiles({
          [`files_new_name[${file.fid}]`]: dialogRes,
        })
        if (!res.state) {
          toast.error(res.message || '重命名失败')
          return
        }
        await store.applyFileRename(file.fid, nextName)
        toast.success('已重命名')
        hooks?.onRenamed?.(file, nextName)
      }
      catch {
        toast.error('重命名失败，请稍后重试')
      }
    })
    return true
  }

  async function moveFile(file: LibraryFileItem): Promise<boolean> {
    const pid = await moveAction.moveDialog(file.cid || '0')
    if (!pid)
      return false
    toast.info('已加入后台移动，完成后自动更新')
    void enqueueBackgroundDriveTask(`移动 ${file.name}`, async () => {
      const ok = await moveAction.moveCore(pid, [toDriveFileItem(file)])
      if (!ok)
        return
      await store.applyMovedFiles([{ fid: file.fid, targetCid: pid }])
      toast.success('已移动到目标目录')
    })
    return true
  }

  async function moveFilesBatch(files: LibraryFileItem[]): Promise<boolean> {
    if (files.length === 0)
      return false
    const defaultCid = files[0]?.cid || '0'
    const pid = await moveAction.moveDialog(defaultCid)
    if (!pid)
      return false
    const snapshot = [...files]
    toast.info(`已将 ${snapshot.length} 个文件加入后台移动，可继续操作`)
    void enqueueBackgroundDriveTask(`批量移动 ${snapshot.length} 个文件`, async () => {
      const ok = await moveAction.moveCore(pid, snapshot.map(toDriveFileItem))
      if (!ok)
        return
      await store.applyMovedFiles(snapshot.map(file => ({ fid: file.fid, targetCid: pid })))
      toast.success(`已移动 ${snapshot.length} 个文件到目标目录`)
    })
    return true
  }

  function extractCreatedFolderCid(res: unknown): string | null {
    if (!res || typeof res !== 'object')
      return null
    const root = res as Record<string, unknown>
    const nested = root.data && typeof root.data === 'object'
      ? (root.data as Record<string, unknown>)
      : null
    for (const candidate of [root.cid, root.file_id, nested?.cid, nested?.file_id]) {
      if (typeof candidate === 'string' && candidate.trim())
        return candidate.trim()
      if (typeof candidate === 'number' && Number.isFinite(candidate))
        return String(candidate)
    }
    return null
  }

  async function ensureTargetSubfolder(parentCid: string, folderName: string): Promise<string | null> {
    try {
      const addRes = await drive115.file.addFolder({ pid: parentCid, cname: folderName })
      if (addRes.state) {
        const directCid = extractCreatedFolderCid(addRes)
        if (directCid)
          return directCid
      }
    }
    catch {
      // 目录可能已存在或接口未直接返回 cid，降级查询父目录
    }

    try {
      const listRes = await drive115.file.getFilesWithFallback({
        aid: 1,
        cid: parentCid,
        show_dir: 1,
        limit: 200,
        offset: 0,
      })
      const items = listRes.data ?? []
      const matched = items.find((item) => {
        const isFile = 'fid' in item && Boolean(item.fid)
        return !isFile && item.n === folderName && 'cid' in item && Boolean(item.cid)
      })
      if (matched && 'cid' in matched && matched.cid)
        return String(matched.cid)
    }
    catch {
      return null
    }
    return null
  }

  /** 按作品移动全部源文件：单文件直接移入目标目录，多文件自动新建独立子文件夹 */
  async function moveEntries(entries: readonly LibraryEntry[]): Promise<boolean> {
    const plan = planEntriesMove(entries)
    if (plan.totalFiles === 0)
      return false

    const defaultCid = plan.directFiles[0]?.cid || plan.subfolderGroups[0]?.files[0]?.cid || '0'
    const pid = await moveAction.moveDialog(defaultCid)
    if (!pid)
      return false

    const subCount = plan.subfolderGroups.length
    const hint = subCount > 0
      ? `已将 ${plan.totalEntries} 部作品（共 ${plan.totalFiles} 个文件，含 ${subCount} 个多源自动建子文件夹）加入后台移动`
      : `已将 ${plan.totalFiles} 个文件加入后台移动，完成后自动更新`
    toast.info(hint)

    void enqueueBackgroundDriveTask(`移动 ${plan.totalEntries} 部作品（${plan.totalFiles} 个文件）`, async () => {
      const movedItems: Array<{ fid: string, targetCid: string }> = []
      const createdSubCids: string[] = []
      let failedDirect = false
      let failedGroups = 0

      if (plan.directFiles.length > 0) {
        const ok = await moveAction.moveCore(pid, plan.directFiles.map(toDriveFileItem))
        if (ok) {
          for (const file of plan.directFiles)
            movedItems.push({ fid: file.fid, targetCid: pid })
        }
        else {
          failedDirect = true
        }
      }

      for (const group of plan.subfolderGroups) {
        const subCid = await ensureTargetSubfolder(pid, group.folderName)
        if (!subCid) {
          failedGroups += 1
          continue
        }
        createdSubCids.push(subCid)
        const ok = await moveAction.moveCore(subCid, group.files.map(toDriveFileItem))
        if (ok) {
          for (const file of group.files)
            movedItems.push({ fid: file.fid, targetCid: subCid })
        }
        else {
          failedGroups += 1
        }
      }

      if (movedItems.length > 0)
        await store.applyMovedFiles(movedItems)
      if (createdSubCids.length > 0)
        void folderPathResolver.syncCids(createdSubCids).catch(() => {})

      if (movedItems.length === 0) {
        toast.error('移动失败，请检查目标目录权限或稍后重试')
        return
      }
      if (failedDirect || failedGroups > 0) {
        toast.warning(`已移动 ${movedItems.length} 个文件，部分文件或子目录移动失败`)
        return
      }
      if (subCount > 0)
        toast.success(`已移动 ${movedItems.length} 个文件（其中 ${subCount} 部多源作品已自动收入独立子文件夹）`)
      else
        toast.success(`已移动 ${movedItems.length} 个文件到目标目录`)
    })
    return true
  }

  async function tagFilesBatch(files: LibraryFileItem[], onQueued?: () => void): Promise<void> {
    if (files.length === 0)
      return
    await tagAction.tagBatch(files.map(toDriveFileItem), {
      background: true,
      onQueued: () => {
        toast.info(`已加入后台打标签（${files.length} 个文件）`)
        onQueued?.()
      },
      onApplied: async (applied) => {
        const updates = mapTagChangesToUpdates(applied)
        if (updates.length > 0)
          await store.applyFilesLabels(updates)
        toast.success(`已为 ${applied.length} 个文件更新标签`)
      },
    })
  }

  async function starFilesBatch(files: LibraryFileItem[], nextStar = true): Promise<boolean> {
    if (files.length === 0)
      return false
    const prevStates = files.map(file => ({ fid: file.fid, starred: Boolean(file.starred) }))
    const fids = prevStates.map(item => item.fid)
    await store.applyFilesStar(fids, nextStar)
    toast.success(nextStar ? `已星标 ${files.length} 个文件` : `已取消 ${files.length} 个星标`)

    void enqueueBackgroundDriveTask(nextStar ? '批量星标' : '批量取消星标', async () => {
      const rollback = async () => {
        const trueFids = prevStates.filter(item => item.starred).map(item => item.fid)
        const falseFids = prevStates.filter(item => !item.starred).map(item => item.fid)
        if (trueFids.length > 0)
          await store.applyFilesStar(trueFids, true)
        if (falseFids.length > 0)
          await store.applyFilesStar(falseFids, false)
      }
      try {
        const res = await drive115.file.starFiles({
          file_id: fids,
          star: nextStar ? Api.FileApi.Req.MarkStatus.Mark : Api.FileApi.Req.MarkStatus.Unmark,
        })
        if (!res.state) {
          await rollback()
          toast.error(res.message || '批量星标同步失败，已恢复原状态')
        }
      }
      catch {
        await rollback()
        toast.error('批量星标同步失败，已恢复原状态')
      }
    })
    return true
  }

  async function deleteFilesBatch(files: LibraryFileItem[]): Promise<boolean> {
    if (files.length === 0)
      return false
    const deleteEmptyParent = ref(false)
    const confirmed = await dialog.confirm({
      title: '批量删除文件',
      confirmText: `移入回收站 (${files.length})`,
      cancelText: '取消',
      content: () => h('div', { class: 'flex flex-col gap-2 py-1 text-sm' }, [
        h('p', `确定将选中的 ${files.length} 个文件移入 115 回收站吗？`),
        h('label', { class: 'flex cursor-pointer items-center gap-2 text-xs text-base-content/75' }, [
          h('input', {
            type: 'checkbox',
            class: 'checkbox checkbox-xs border-white/25 checked:border-zinc-200 checked:bg-zinc-200 checked:text-zinc-950',
            checked: deleteEmptyParent.value,
            onChange: (event: Event) => {
              deleteEmptyParent.value = (event.target as HTMLInputElement).checked
            },
          }),
          h('span', '同时安全删除空/独立父目录'),
        ]),
      ]),
    })
    if (!confirmed)
      return false

    const snapshot = [...files]
    const shouldDeleteEmptyParent = deleteEmptyParent.value
    toast.info(`正在后台将 ${snapshot.length} 个文件移入回收站...`)
    void enqueueBackgroundDriveTask(`批量删除 ${snapshot.length} 个文件`, async () => {
      const result = await safeDeleteFiles(snapshot, {
        deleteEmptyParent: shouldDeleteEmptyParent,
        allIndexedVideos: store.videos,
      })
      if (result.deletedFileIds.length > 0)
        await store.applyFilesDelete(result.deletedFileIds)
      if (result.failedFileIds.length > 0)
        toast.warning(`已删除 ${result.deletedFileIds.length} 个，失败 ${result.failedFileIds.length} 个`)
      else
        toast.success(`已将 ${result.deletedFileIds.length} 个文件移入回收站`)
    })
    return true
  }

  async function deleteFile(file: LibraryFileItem, hooks?: LibraryFileActionHooks): Promise<boolean> {
    const deleteEmptyParent = ref(false)
    const confirmed = await dialog.confirm({
      title: '删除文件',
      confirmText: '移入回收站',
      cancelText: '取消',
      content: () => h('div', { class: 'flex flex-col gap-3 py-1 text-sm' }, [
        h('p', { class: 'text-base-content/85 leading-relaxed' }, [
          '确定将 ',
          h('strong', { class: 'text-base-content font-semibold break-all' }, file.name),
          ' 移入 115 回收站吗？',
        ]),
        h('label', { class: 'flex cursor-pointer items-start gap-2 rounded-xl bg-base-200/70 px-3 py-2 text-xs text-base-content/80' }, [
          h('input', {
            type: 'checkbox',
            class: 'checkbox checkbox-xs border-white/25 checked:border-zinc-200 checked:bg-zinc-200 checked:text-zinc-950 mt-0.5',
            checked: deleteEmptyParent.value,
            onChange: (event: Event) => {
              deleteEmptyParent.value = (event.target as HTMLInputElement).checked
            },
          }),
          h('span', { class: 'leading-relaxed' }, '若父级目录内无其他作品与子目录，同时移入回收站（自动跳过根目录、云下载等受保护目录）'),
        ]),
      ]),
    })
    if (!confirmed)
      return false

    const shouldDeleteEmptyParent = deleteEmptyParent.value
    toast.info('正在后台移入回收站...')
    void enqueueBackgroundDriveTask(`删除 ${file.name}`, async () => {
      const result = await safeDeleteFiles([file], {
        deleteEmptyParent: shouldDeleteEmptyParent,
        allIndexedVideos: store.videos,
      })

      if (result.deletedFileIds.length === 0) {
        toast.error('删除文件失败，请稍后重试')
        return
      }

      await store.applyFilesDelete(result.deletedFileIds)

      if (result.deletedFolders.length > 0)
        toast.success('已移入回收站，并安全清理空/独立父目录')
      else if (shouldDeleteEmptyParent && result.skippedFolders.length > 0)
        toast.info(`已删除文件；父目录未删除（${result.skippedFolders[0].reason}）`)
      else
        toast.success('已移入回收站')

      hooks?.onDeleted?.(file)
    })
    return true
  }

  /** 生成单文件操作菜单分组（供详情页下拉与卡片右键复用） */
  function buildFileMenuGroups(
    getFile: () => LibraryFileItem | undefined,
    options?: {
      onPlay?: (file: LibraryFileItem) => void
      onOpenDetail?: () => void
      onChangeCover?: () => void
      onMove?: () => void
      hooks?: LibraryFileActionHooks
    },
  ): ActionMenuGroup[] {
    const groups: ActionMenuGroup[] = []

    if (options?.onPlay || options?.onOpenDetail || options?.onChangeCover) {
      groups.push([
        ...(options.onPlay
          ? [{
              id: 'play',
              label: 'MASTER 播放',
              leading: actionIcon(I.PLAY),
              onSelect: () => {
                const file = getFile()
                if (file)
                  options.onPlay?.(file)
              },
            }]
          : []),
        ...(options.onOpenDetail
          ? [{
              id: 'detail',
              label: '查看详情',
              leading: actionIcon(I.DOCUMENT),
              onSelect: () => options.onOpenDetail?.(),
            }]
          : []),
        ...(options.onChangeCover
          ? [{
              id: 'change-cover',
              label: '更换封面',
              leading: actionIcon(I.RENAME),
              onSelect: () => options.onChangeCover?.(),
            }]
          : []),
      ])
    }

    groups.push([
      {
        id: 'star',
        label: () => getFile()?.starred ? '取消星标' : '星标收藏',
        leading: actionIcon(() => getFile()?.starred ? I.STAR_FILL : I.STAR),
        tone: () => getFile()?.starred ? 'primary' : 'default',
        onSelect: () => {
          const file = getFile()
          if (file)
            void toggleStar(file)
        },
      },
      {
        id: 'tag',
        label: '打标签',
        leading: actionIcon(I.TAG),
        onSelect: () => {
          const file = getFile()
          if (file)
            void editTags(file)
        },
      },
    ])

    groups.push([
      {
        id: 'open-folder',
        label: '在原生 115 打开目录',
        leading: actionIcon(I.FOLDER_OPEN),
        onSelect: () => {
          const file = getFile()
          if (file)
            openNativeFolder(file.cid)
        },
      },
      {
        id: 'ed2k',
        label: '生成 ED2K 链',
        leading: actionIcon(I.ADD_LINK),
        onSelect: () => {
          const file = getFile()
          if (file)
            void generateEd2k(file)
        },
      },
      {
        id: 'rename',
        label: '重命名',
        leading: actionIcon(I.RENAME),
        onSelect: () => {
          const file = getFile()
          if (file)
            void renameFile(file, options?.hooks)
        },
      },
      {
        id: 'move',
        label: '移动到目录',
        leading: actionIcon(I.MOVE),
        onSelect: () => {
          if (options?.onMove) {
            options.onMove()
            return
          }
          const file = getFile()
          if (file)
            void moveFile(file)
        },
      },
    ])

    groups.push([
      {
        id: 'delete',
        label: '删除文件',
        leading: actionIcon(I.DELETE),
        tone: 'destructive',
        onSelect: () => {
          const file = getFile()
          if (file)
            void deleteFile(file, options?.hooks)
        },
      },
    ])

    return groups
  }

  return {
    toggleStar,
    editTags,
    generateEd2k,
    renameFile,
    moveFile,
    moveFilesBatch,
    moveEntries,
    tagFilesBatch,
    starFilesBatch,
    deleteFilesBatch,
    deleteFile,
    openNativeFolder,
    buildFileMenuGroups,
  }
}
