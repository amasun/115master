// @vitest-environment jsdom

import type { MarkerItem } from '@/components/XPlayer/types'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick } from 'vue'
import MarkerSection from '../MarkerSection.vue'

const apps: ReturnType<typeof createApp>[] = []

function findMenuItemByText(text: string): HTMLButtonElement | undefined {
  return Array.from(document.body.querySelectorAll<HTMLButtonElement>('[role="menuitem"], button')).find(
    btn => btn.textContent?.includes(text),
  )
}

describe('playlist MarkerSection 播放列表打点区', () => {
  beforeEach(() => {
    document.elementFromPoint = () => null
  })

  afterEach(() => {
    apps.splice(0).forEach(app => app.unmount())
    document.body.innerHTML = ''
    vi.restoreAllMocks()
  })

  it('无打点时隐藏整个打点区域', async () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const app = createApp(MarkerSection, {
      markers: [],
    })
    app.mount(host)
    apps.push(app)
    await nextTick()

    expect(host.querySelector('[data-playlist-marker-section]')).toBeNull()
  })

  it('有打点时支持折叠展开、快捷打点/出点及三点菜单操作', async () => {
    const m1: MarkerItem = { id: 'm1', time: 30, endTime: 95, label: '高光片段' }
    const onSeek = vi.fn()
    const onMarkIn = vi.fn()
    const onMarkOut = vi.fn()
    const onSetStart = vi.fn()
    const onSetEnd = vi.fn()
    const onClearEnd = vi.fn()
    const onUpdate = vi.fn()
    const onRemove = vi.fn()
    const onToggleSegmentOnly = vi.fn()

    const host = document.createElement('div')
    document.body.appendChild(host)
    const app = createApp(MarkerSection, {
      markers: [m1],
      segmentOnlyMode: false,
      onSeek,
      onMarkIn,
      onMarkOut,
      onSetStart,
      onSetEnd,
      onClearEnd,
      onUpdate,
      onRemove,
      onToggleSegmentOnly,
    })
    app.mount(host)
    apps.push(app)
    await nextTick()

    expect(host.querySelector('[data-playlist-marker-section]')).not.toBeNull()
    host.querySelector<HTMLButtonElement>('[data-playlist-marker-in]')!.click()
    expect(onMarkIn).toHaveBeenCalledTimes(1)
    host.querySelector<HTMLButtonElement>('[data-playlist-marker-out]')!.click()
    expect(onMarkOut).toHaveBeenCalledTimes(1)

    const row = host.querySelector<HTMLElement>('[data-playlist-marker-item]')
    expect(row).not.toBeNull()
    expect(row!.textContent).toContain('0:30 - 1:35')
    expect(row!.textContent).toContain('高光片段')

    row!.click()
    expect(onSeek).toHaveBeenCalledWith(m1)

    host.querySelector<HTMLButtonElement>('[data-playlist-marker-toggle]')!.click()
    await nextTick()
    expect(host.querySelector('[data-playlist-marker-item]')).toBeNull()
    host.querySelector<HTMLButtonElement>('[data-playlist-marker-toggle]')!.click()
    await nextTick()
    expect(host.querySelector('[data-playlist-marker-item]')).not.toBeNull()

    host.querySelector<HTMLInputElement>('[data-playlist-marker-segment-toggle] input')!.click()
    expect(onToggleSegmentOnly).toHaveBeenCalledTimes(1)

    const openMoreMenu = async () => {
      host.querySelector<HTMLButtonElement>('[data-playlist-marker-more]')!.click()
      await nextTick()
    }

    await openMoreMenu()
    findMenuItemByText('设为起点（入）')!.click()
    expect(onSetStart).toHaveBeenCalledWith('m1')

    await openMoreMenu()
    findMenuItemByText('设为出点（出）')!.click()
    expect(onSetEnd).toHaveBeenCalledWith('m1')

    await openMoreMenu()
    findMenuItemByText('清除出点')!.click()
    expect(onClearEnd).toHaveBeenCalledWith('m1')

    await openMoreMenu()
    findMenuItemByText('修改备注')!.click()
    await nextTick()

    const input = host.querySelector<HTMLInputElement>('[data-playlist-marker-item] input[type="text"]')
    expect(input).not.toBeNull()

    const spaceEvent = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true })
    const stopSpy = vi.spyOn(spaceEvent, 'stopPropagation')
    input!.dispatchEvent(spaceEvent)
    expect(stopSpy).toHaveBeenCalled()

    input!.value = '新名称'
    input!.dispatchEvent(new Event('input'))
    input!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await nextTick()
    expect(onUpdate).toHaveBeenCalledWith('m1', { label: '新名称' })

    await openMoreMenu()
    findMenuItemByText('删除打点')!.click()
    expect(onRemove).toHaveBeenCalledWith('m1')
  })

  it('缩略图就绪时按入点时间请求截图并绘制到 canvas', async () => {
    const drawImage = vi.fn()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage,
    } as unknown as CanvasRenderingContext2D)

    const fakeImg = { width: 320, height: 180 } as ImageBitmap
    const onThumbnailRequest = vi.fn().mockResolvedValue({
      type: 'Must',
      img: fakeImg,
      frameTime: 45,
    })

    const host = document.createElement('div')
    document.body.appendChild(host)
    const app = createApp(MarkerSection, {
      markers: [{ id: 'm1', time: 45, label: '截图片段' }],
      thumbnailsReady: true,
      onThumbnailRequest,
    })
    app.mount(host)
    apps.push(app)
    await nextTick()
    await Promise.resolve()
    await nextTick()

    expect(onThumbnailRequest).toHaveBeenCalledWith({
      type: 'Must',
      time: 45,
      isLast: true,
    })
    expect(drawImage).toHaveBeenCalledWith(fakeImg, 0, 0)
  })
})
