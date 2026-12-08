import type { AppDialogService } from '@/app/dialog'
import type { CustomLibrarySection, CustomScrapeMode, IndexRootFolder } from '@/utils/userSettings'
import { ref } from 'vue'
import { appDialog } from '@/app/dialog'
import { normalizeIndexRootFolders } from '@/utils/userSettings'
import CustomSectionDialogContent from './CustomSectionDialogContent.vue'

export type CustomSectionDialogKind = 'section' | 'playlist'

export type CustomSectionDialogResult
  = | { kind: 'section', section: CustomLibrarySection }
    | { kind: 'playlist', name: string, description?: string }

export interface OpenCustomSectionDialogOptions {
  initialSection?: CustomLibrarySection
  dialog?: AppDialogService
}

export interface OpenCreateLibraryCollectionDialogOptions {
  initialKind?: CustomSectionDialogKind
  initialName?: string
  initialDescription?: string
  dialog?: AppDialogService
}

/** 打开「新建 / 编辑自建侧边栏目」弹窗 */
export async function openCustomSectionDialog(
  options: OpenCustomSectionDialogOptions = {},
): Promise<CustomLibrarySection | null> {
  const dialog = options.dialog ?? appDialog
  const initial = options.initialSection
  const name = ref(initial?.name ?? '')
  const scrapeMode = ref<CustomScrapeMode>(initial?.scrapeMode ?? 'folder_collection')
  const folders = ref<IndexRootFolder[]>(normalizeIndexRootFolders(initial?.folders ?? []))

  return new Promise((resolve, reject) => {
    let confirmedSection: CustomLibrarySection | null = null
    const instance = dialog.create({
      title: initial ? `编辑栏目：${initial.name}` : '新建侧边栏目',
      size: 'lg',
      closeOnBackdrop: true,
      confirmText: initial ? '保存' : '创建栏目',
      cancelText: '取消',
      content: () => (
        <CustomSectionDialogContent
          name={name.value}
          scrapeMode={scrapeMode.value}
          folders={folders.value}
          onUpdate:name={(val: string) => {
            name.value = val
          }}
          onUpdate:scrapeMode={(val: CustomScrapeMode) => {
            scrapeMode.value = val
          }}
          onUpdate:folders={(val: IndexRootFolder[]) => {
            folders.value = val
          }}
        />
      ),
      onConfirm: () => {
        const trimmedName = name.value.trim()
        const normalizedFolders = normalizeIndexRootFolders(folders.value)
        if (!trimmedName) {
          void dialog.alert({ title: '提示', content: '请输入栏目名称' })
          return false
        }
        if (normalizedFolders.length === 0) {
          void dialog.alert({ title: '提示', content: '请至少选择一个 115 目录' })
          return false
        }
        confirmedSection = {
          id: initial?.id ?? `sec_${Date.now().toString(36)}`,
          name: trimmedName,
          scrapeMode: scrapeMode.value,
          folders: normalizedFolders.map(folder => ({
            ...folder,
            category: scrapeMode.value === 'cinema' ? 'cinema' : 'jav',
          })),
          createdAt: initial?.createdAt ?? Date.now(),
        }
      },
    })

    void instance.closed.then((outcome) => {
      if (outcome.reason === 'confirm')
        resolve(confirmedSection)
      else
        resolve(null)
    }, reject)
  })
}

/** 打开统一「新建物理目录栏目 / 逻辑片单」双模式弹窗 */
export async function openCreateLibraryCollectionDialog(
  options: OpenCreateLibraryCollectionDialogOptions = {},
): Promise<CustomSectionDialogResult | null> {
  const dialog = options.dialog ?? appDialog
  const kind = ref<CustomSectionDialogKind>(options.initialKind ?? 'section')
  const name = ref(options.initialName ?? '')
  const description = ref(options.initialDescription ?? '')
  const scrapeMode = ref<CustomScrapeMode>('folder_collection')
  const folders = ref<IndexRootFolder[]>([])

  return new Promise((resolve, reject) => {
    let confirmedResult: CustomSectionDialogResult | null = null
    const instance = dialog.create({
      title: '新建栏目 / 片单',
      size: 'lg',
      closeOnBackdrop: true,
      confirmText: '确认创建',
      cancelText: '取消',
      content: () => (
        <CustomSectionDialogContent
          allowModeSwitch={true}
          mode={kind.value}
          name={name.value}
          description={description.value}
          scrapeMode={scrapeMode.value}
          folders={folders.value}
          onUpdate:mode={(val: CustomSectionDialogKind) => {
            kind.value = val
          }}
          onUpdate:name={(val: string) => {
            name.value = val
          }}
          onUpdate:description={(val: string) => {
            description.value = val
          }}
          onUpdate:scrapeMode={(val: CustomScrapeMode) => {
            scrapeMode.value = val
          }}
          onUpdate:folders={(val: IndexRootFolder[]) => {
            folders.value = val
          }}
        />
      ),
      onConfirm: () => {
        const trimmedName = name.value.trim()
        if (kind.value === 'playlist') {
          if (!trimmedName) {
            void dialog.alert({ title: '提示', content: '请输入片单名称' })
            return false
          }
          const trimmedDesc = description.value.trim()
          confirmedResult = {
            kind: 'playlist',
            name: trimmedName,
            ...(trimmedDesc ? { description: trimmedDesc } : {}),
          }
          return
        }

        const normalizedFolders = normalizeIndexRootFolders(folders.value)
        if (!trimmedName) {
          void dialog.alert({ title: '提示', content: '请输入栏目名称' })
          return false
        }
        if (normalizedFolders.length === 0) {
          void dialog.alert({ title: '提示', content: '请至少选择一个 115 目录' })
          return false
        }
        confirmedResult = {
          kind: 'section',
          section: {
            id: `sec_${Date.now().toString(36)}`,
            name: trimmedName,
            scrapeMode: scrapeMode.value,
            folders: normalizedFolders.map(folder => ({
              ...folder,
              category: scrapeMode.value === 'cinema' ? 'cinema' : 'jav',
            })),
            createdAt: Date.now(),
          },
        }
      },
    })

    void instance.closed.then((outcome) => {
      if (outcome.reason === 'confirm')
        resolve(confirmedResult)
      else
        resolve(null)
    }, reject)
  })
}
