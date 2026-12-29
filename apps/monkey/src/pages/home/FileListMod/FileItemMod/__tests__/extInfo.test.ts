// @vitest-environment happy-dom
import type { FileItemAttributes, ItemInfo } from '@/pages/home/types'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FileListType, FileType, IvType } from '@/pages/home/types'
import { FileItemModExtInfo } from '../extInfo'

vi.mock('$', () => ({
  GM_getValue: vi.fn(),
  GM_setValue: vi.fn(),
  GM_addValueChangeListener: vi.fn(),
}))

vi.mock('@/pages/home/components/ExtInfo/index.vue', () => ({
  default: {
    name: 'ExtInfoStub',
    props: ['avNumber', 'compact', 'variant'],
    template: '<div class="ext-info-stub">{{ avNumber }}</div>',
  },
}))

vi.mock('@/styles/main.css?inline', () => ({
  default: '',
}))

vi.mock('@/utils/adoptShadowStyle', () => ({
  adoptShadowStyle: vi.fn(),
}))

function createFakeAttributes(overrides: Partial<FileItemAttributes> = {}): FileItemAttributes {
  return {
    c: '',
    cid: '0',
    iv: IvType.No,
    vdi: '',
    title: 'SSNI-730',
    hdf: '',
    file_type: FileType.folder,
    file_mode: '',
    pick_code: 'test-pick-code',
    is_share: '0',
    is_top: '0',
    area_id: '',
    p_id: '0',
    cate_id: '0',
    cate_name: '',
    score: '',
    has_desc: '',
    fl_encode: '',
    fuuid: '',
    shared: '',
    has_pass: '',
    issct: '',
    sha1: '',
    play_button: '',
    ...overrides,
  }
}

function createItemInfo(overrides: Partial<ItemInfo> = {}): ItemInfo {
  const scrollBox = document.createElement('div')
  return {
    avNumber: 'SSNI-730',
    attributes: createFakeAttributes(),
    fileListType: FileListType.list,
    duration: 0,
    listScrollBoxNode: scrollBox,
    surface: 'official',
    ...overrides,
  }
}

describe('fileItemModExtInfo', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    document.body.innerHTML = ''
  })

  it('命中番号的文件夹也会在下方挂载作品介绍容器', () => {
    const itemNode = document.createElement('div')
    document.body.append(itemNode)

    const mod = new FileItemModExtInfo(itemNode, createItemInfo({
      avNumber: 'SSNI-730',
      attributes: createFakeAttributes({
        title: 'SSNI-730 俺たち部員全員むさ苦しいのに 三上悠亜',
        file_type: FileType.folder,
        iv: IvType.No,
      }),
    }))
    mod.onLoad()

    expect(itemNode.classList.contains('with-ext-info')).toBe(true)
    const detail = itemNode.querySelector('[data-115master-detail]')
    expect(detail).not.toBeNull()
    expect(detail?.getAttribute('data-115master-av-number')).toBe('SSNI-730')
    mod.onDestroy()
  })

  it('未命中番号的文件夹不挂载作品介绍', () => {
    const itemNode = document.createElement('div')
    document.body.append(itemNode)

    const mod = new FileItemModExtInfo(itemNode, createItemInfo({
      avNumber: null,
      attributes: createFakeAttributes({
        title: '三上悠亚',
        file_type: FileType.folder,
        iv: IvType.No,
      }),
    }))
    mod.onLoad()

    expect(itemNode.classList.contains('with-ext-info')).toBe(false)
    expect(itemNode.querySelector('[data-115master-detail]')).toBeNull()
  })

  it('非视频普通文件即使命中番号也不挂载作品介绍', () => {
    const itemNode = document.createElement('div')
    document.body.append(itemNode)

    const mod = new FileItemModExtInfo(itemNode, createItemInfo({
      avNumber: 'SSNI-730',
      attributes: createFakeAttributes({
        title: 'SSNI-730.jpg',
        file_type: FileType.file,
        iv: IvType.No,
      }),
    }))
    mod.onLoad()

    expect(itemNode.classList.contains('with-ext-info')).toBe(false)
    expect(itemNode.querySelector('[data-115master-detail]')).toBeNull()
  })

  it('视频文件命中番号且 iv=Yes 时正常挂载作品介绍', () => {
    const itemNode = document.createElement('div')
    document.body.append(itemNode)

    const mod = new FileItemModExtInfo(itemNode, createItemInfo({
      avNumber: 'SSNI-730',
      attributes: createFakeAttributes({
        title: 'SSNI-730.mp4',
        file_type: FileType.file,
        iv: IvType.Yes,
      }),
    }))
    mod.onLoad()

    expect(itemNode.classList.contains('with-ext-info')).toBe(true)
    const detail = itemNode.querySelector('[data-115master-detail]')
    expect(detail?.getAttribute('data-115master-av-number')).toBe('SSNI-730')
    mod.onDestroy()
  })
})
