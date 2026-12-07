// @vitest-environment jsdom

import type { PlayerContext } from '../usePlayerProvide'
import type { MarkerItem } from '@/components/XPlayer/types'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'
import { EventMitt, EVENTS } from '@/components/XPlayer/events'
import { useMarkers } from '../useMarkers'

describe('useMarkers', () => {
  let scope: ReturnType<typeof effectScope>

  beforeEach(() => {
    scope = effectScope()
  })

  afterEach(() => {
    scope.stop()
  })

  function setup(initialMarkers: MarkerItem[] = [], initialTime = 0) {
    const markersRef = ref<MarkerItem[]>(initialMarkers)
    const currentTimeRef = ref(initialTime)
    const seekMock = vi.fn((time: number) => {
      currentTimeRef.value = time
    })
    const rootEmitMock = vi.fn()
    const hudShowMock = vi.fn()

    const ctx = {
      rootProps: {
        markers: markersRef.value,
      },
      playerCore: ref({
        currentTime: currentTimeRef.value,
        seek: seekMock,
      }),
      rootEmit: rootEmitMock,
      hud: {
        show: hudShowMock,
      },
    } as unknown as PlayerContext

    let hook!: ReturnType<typeof useMarkers>
    scope.run(() => {
      hook = useMarkers(ctx)
    })

    return {
      hook,
      markersRef,
      currentTimeRef,
      seekMock,
      rootEmitMock,
      hudShowMock,
      ctx,
    }
  }

  it('addAtCurrentTime 获取当前播放时间发出 markerAdd 事件并弹出 HUD 反馈', () => {
    const { hook, rootEmitMock, hudShowMock, ctx } = setup([], 85)
    // 模拟当前播放时间 85 秒 (1分25秒)
    if (ctx.playerCore.value) {
      ctx.playerCore.value.currentTime = 85
    }

    hook.addAtCurrentTime()

    expect(rootEmitMock).toHaveBeenCalledWith('markerAdd', 85)
    expect(hudShowMock).toHaveBeenCalledWith(
      expect.objectContaining({
        title: '已打点 1:25',
      }),
    )
  })

  it('seekTo 跳转到指定打点时间并显示备注或时间 HUD', () => {
    const markerWithLabel: MarkerItem = { id: 'm1', time: 120, label: '片头结束' }
    const markerWithoutLabel: MarkerItem = { id: 'm2', time: 300, label: '' }

    const { hook, seekMock, hudShowMock } = setup([markerWithLabel, markerWithoutLabel])

    hook.seekTo(markerWithLabel)
    expect(seekMock).toHaveBeenCalledWith(120)
    expect(hudShowMock).toHaveBeenCalledWith(
      expect.objectContaining({
        title: '打点：片头结束',
      }),
    )

    hook.seekTo(markerWithoutLabel)
    expect(seekMock).toHaveBeenCalledWith(300)
    expect(hudShowMock).toHaveBeenCalledWith(
      expect.objectContaining({
        title: '打点 5:00',
      }),
    )
  })

  it('seekPrev 与 seekNext 行为正确处理容差与边界', () => {
    const markers: MarkerItem[] = [
      { id: 'm1', time: 10, label: '点1' },
      { id: 'm2', time: 30, label: '点2' },
      { id: 'm3', time: 60, label: '点3' },
    ]

    const { hook, seekMock, hudShowMock, ctx } = setup(markers, 35)

    // 当前在 35 秒（距离 30 秒大于 tolerance 2 秒），seekPrev 应回到 30 秒 (m2)
    if (ctx.playerCore.value) {
      ctx.playerCore.value.currentTime = 35
    }
    hook.seekPrev()
    expect(seekMock).toHaveBeenCalledWith(30)

    // 当前在 31 秒（距离 30 秒在 2 秒以内），seekPrev 应回到上一个 10 秒 (m1)
    if (ctx.playerCore.value) {
      ctx.playerCore.value.currentTime = 31
    }
    hook.seekPrev()
    expect(seekMock).toHaveBeenCalledWith(10)

    // 当前在 5 秒（在第一个打点之前），seekPrev 应提示没有更多打点
    if (ctx.playerCore.value) {
      ctx.playerCore.value.currentTime = 5
    }
    seekMock.mockClear()
    hudShowMock.mockClear()
    hook.seekPrev()
    expect(seekMock).not.toHaveBeenCalled()
    expect(hudShowMock).toHaveBeenCalledWith(
      expect.objectContaining({
        title: '没有更多打点',
      }),
    )

    // 当前在 35 秒，seekNext 应跳到 60 秒 (m3)
    if (ctx.playerCore.value) {
      ctx.playerCore.value.currentTime = 35
    }
    seekMock.mockClear()
    hook.seekNext()
    expect(seekMock).toHaveBeenCalledWith(60)

    // 当前在 70 秒（在最后一个打点之后），seekNext 应提示没有更多打点
    if (ctx.playerCore.value) {
      ctx.playerCore.value.currentTime = 70
    }
    seekMock.mockClear()
    hudShowMock.mockClear()
    hook.seekNext()
    expect(seekMock).not.toHaveBeenCalled()
    expect(hudShowMock).toHaveBeenCalledWith(
      expect.objectContaining({
        title: '没有更多打点',
      }),
    )
  })

  it('update 与 remove 正确发出 markerUpdate 与 markerRemove 事件', () => {
    const { hook, rootEmitMock } = setup()

    hook.update('m1', { label: '新备注', time: 15 })
    expect(rootEmitMock).toHaveBeenCalledWith('markerUpdate', 'm1', { label: '新备注', time: 15 })

    hook.remove('m1')
    expect(rootEmitMock).toHaveBeenCalledWith('markerRemove', 'm1')
  })

  it('markInAtCurrentTime 与 markOutAtCurrentTime 支持只打起点或配对出入点', () => {
    const markersRef = ref<MarkerItem[]>([])
    const currentTimeRef = ref(30)
    const rootEmitMock = vi.fn()
    const hudShowMock = vi.fn()

    const ctx = {
      rootProps: {
        get markers() {
          return markersRef.value
        },
      },
      playerCore: ref({
        get currentTime() {
          return currentTimeRef.value
        },
        duration: 1200,
        seek: vi.fn(),
      }),
      rootEmit: rootEmitMock,
      hud: { show: hudShowMock },
    } as unknown as PlayerContext

    let hook!: ReturnType<typeof useMarkers>
    scope.run(() => {
      hook = useMarkers(ctx)
    })

    // 1. 仅按起点键：立即保存为单点
    hook.markInAtCurrentTime()
    expect(rootEmitMock).toHaveBeenCalledWith('markerAdd', 30)
    expect(hudShowMock).toHaveBeenCalledWith(expect.objectContaining({ title: '已标记起点 0:30' }))

    // 模拟异步写回列表后，在更晚位置按出点键自动闭合为区间
    markersRef.value = [{ id: 'm-in', time: 30, label: '' }]
    currentTimeRef.value = 95
    hook.markOutAtCurrentTime()
    expect(rootEmitMock).toHaveBeenCalledWith('markerUpdate', 'm-in', { endTime: 95 })
    expect(hudShowMock).toHaveBeenCalledWith(expect.objectContaining({ title: '已标记区间 0:30 - 1:35' }))

    // 清除出点恢复单点
    hook.clearMarkerEnd('m-in')
    expect(rootEmitMock).toHaveBeenCalledWith('markerUpdate', 'm-in', { endTime: null })
  })

  it('只播打点片段模式：单点播 +5 分钟，出入点完整播，段间自动跳转与末尾暂停', async () => {
    const markersRef = ref<MarkerItem[]>([
      { id: 'm1', time: 60, label: '单点' }, // [60, 360] (5分钟)
      { id: 'm2', time: 500, endTime: 920, label: '长片段' }, // [500, 920] (7分钟完整播)
    ])
    const currentTimeRef = ref(10)
    const pausedRef = ref(false)
    const eventMitt = new EventMitt()
    const seekMock = vi.fn((time: number) => {
      currentTimeRef.value = time
    })
    const pauseMock = vi.fn(() => {
      pausedRef.value = true
    })
    const playMock = vi.fn(() => {
      pausedRef.value = false
    })
    const hudShowMock = vi.fn()

    const ctx = {
      rootProps: {
        get markers() {
          return markersRef.value
        },
      },
      playerCore: ref({
        get currentTime() {
          return currentTimeRef.value
        },
        get paused() {
          return pausedRef.value
        },
        duration: 1500,
        canplay: true,
        seek: seekMock,
        pause: pauseMock,
        play: playMock,
      }),
      eventMitt,
      rootEmit: vi.fn(),
      hud: { show: hudShowMock },
    } as unknown as PlayerContext

    let hook!: ReturnType<typeof useMarkers>
    scope.run(() => {
      hook = useMarkers(ctx)
    })

    expect(hook.segments.value).toEqual([
      { start: 60, end: 360 },
      { start: 500, end: 920 },
    ])

    // 开启只播片段：在段外 10s 自动跳到第一段起点 60s
    hook.toggleSegmentOnlyMode(true)
    expect(hook.segmentOnlyMode.value).toBe(true)
    expect(seekMock).toHaveBeenCalledWith(60)
    eventMitt.emit(EVENTS.SEEKED, ctx)

    // 第一段播放到 360s（超过单点 +5 分钟）触发跳到第二段 500s
    seekMock.mockClear()
    currentTimeRef.value = 360
    eventMitt.emit(EVENTS.TIMEUPDATE, ctx)
    expect(seekMock).toHaveBeenCalledWith(500)
    eventMitt.emit(EVENTS.SEEKED, ctx)

    // 第二段处于 700s（出入点区间内），保持 stay 不跳转
    seekMock.mockClear()
    currentTimeRef.value = 700
    eventMitt.emit(EVENTS.TIMEUPDATE, ctx)
    expect(seekMock).not.toHaveBeenCalled()

    // 播完第二段 920s，自动暂停并提示播放完毕
    currentTimeRef.value = 920
    eventMitt.emit(EVENTS.TIMEUPDATE, ctx)
    await nextTick()
    expect(pauseMock).toHaveBeenCalledTimes(1)
    expect(hudShowMock).toHaveBeenCalledWith(expect.objectContaining({ title: '打点片段已播放完毕' }))

    // 用户再次点击播放，自动回到首段 60s
    seekMock.mockClear()
    pausedRef.value = false
    await nextTick()
    expect(seekMock).toHaveBeenCalledWith(60)
  })
})
