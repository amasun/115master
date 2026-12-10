// @vitest-environment jsdom

import type { MarkerItem } from '@/components/XPlayer/types'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick } from 'vue'
import MarkerSection from '../MarkerSection.vue'

const apps: ReturnType<typeof createApp>[] = []

describe('playlist MarkerSection 播放列表打点区', () => {
  afterEach(() => {
    apps.splice(0).forEach(app => app.unmount())
    document.body.innerHTML = ''
    vi.restoreAllMocks()
  })

  it('无打点时显示空状态，支持折叠展开与快捷打入/出点', async () => {
    const onMarkIn = vi.fn()
    const onMarkOut = vi.fn()

    const host = document.createElement('div')
    document.body.appendChild(host)
    const app = createApp(MarkerSection, {
      markers: [],
      onMarkIn,
      onMarkOut,
    })
    app.mount(host)
    apps.push(app)
    await nextTick()

    expect(host.textContent).toContain('当前影片打点')
    expect(host.textContent).toContain('暂无打点')
    expect(host.textContent).toContain('出点非必填')

    host.querySelector<HTMLButtonElement>('[data-playlist-marker-in]')!.click()
    expect(onMarkIn).toHaveBeenCalledTimes(1)

    host.querySelector<HTMLButtonElement>('[data-playlist-marker-out]')!.click()
    expect(onMarkOut).toHaveBeenCalledTimes(1)

    // 折叠后隐藏空状态提示
    host.querySelector<HTMLButtonElement>('[data-playlist-marker-toggle]')!.click()
    await nextTick()
    expect(host.textContent).not.toContain('暂无打点')
  })

  it('展示打点卡片与时间范围，支持跳转、设入出点、行内改名（Esc取消/回车保存）与删除', async () => {
    const m1: MarkerItem = { id: 'm1', time: 30, endTime: 95, label: '高光片段' }
    const onSeek = vi.fn()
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

    const row = host.querySelector<HTMLElement>('[data-playlist-marker-item]')
    expect(row).not.toBeNull()
    expect(row!.textContent).toContain('0:30 - 1:35')
    expect(row!.textContent).toContain('高光片段')

    row!.click()
    expect(onSeek).toHaveBeenCalledWith(m1)

    host.querySelector<HTMLButtonElement>('[data-playlist-marker-set-in]')!.click()
    expect(onSetStart).toHaveBeenCalledWith('m1')

    host.querySelector<HTMLButtonElement>('[data-playlist-marker-set-out]')!.click()
    expect(onSetEnd).toHaveBeenCalledWith('m1')

    host.querySelector<HTMLButtonElement>('[data-playlist-marker-clear-out]')!.click()
    expect(onClearEnd).toHaveBeenCalledWith('m1')

    host.querySelector<HTMLInputElement>('[data-playlist-marker-segment-toggle] input')!.click()
    expect(onToggleSegmentOnly).toHaveBeenCalledTimes(1)

    // 行内编辑：输入并阻止冒泡
    host.querySelector<HTMLButtonElement>('[data-playlist-marker-edit]')!.click()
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

    host.querySelector<HTMLButtonElement>('[data-playlist-marker-delete]')!.click()
    expect(onRemove).toHaveBeenCalledWith('m1')
  })

  it('缩略图就绪时按入点时间请求截图并绘制到 canvas', async () => {
    const drawImage = vi.fn()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage,
    } as unknown as CanvasRenderingContext2D)

    const fakeImg = { width: 320, height: 180 } as ImageBitmap
    const onThumbnailRequest = vi.fn().mockResolvedValue({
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
