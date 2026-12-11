import type { ComputedRef, ShallowRef } from 'vue'
import type { PlayerContext } from './usePlayerProvide'
import type { MarkerItem, MarkerStorageMode } from '@/components/XPlayer/types'
import type { Marker, MarkerSegment } from '@/utils/markers'
import { computed, onScopeDispose, shallowRef, watch } from 'vue'
import { EVENTS } from '@/components/XPlayer/events'
import { I } from '@/icons'
import {
  buildSegments,
  DEFAULT_MARKER_SEGMENT_SECONDS,
  findNextMarker,
  findPrevMarker,
  formatMarkerRange,
  formatMarkerTime,
  nextSegmentAction,
} from '@/utils/markers'

/**
 * 打点功能管理 Hook 返回接口
 */
export interface UseMarkersReturn {
  /** 当前打点列表（按时间排序） */
  list: ComputedRef<MarkerItem[]>
  /** 当前打点保存方式 */
  storageMode: ComputedRef<MarkerStorageMode>
  /** 当前选中的打点起点 ID */
  activeInMarkerId: ShallowRef<string | null>
  /** 刚创建的待快速命名打点 */
  quickRenameMarker: ShallowRef<MarkerItem | null>
  /** 关闭快速命名浮窗 */
  dismissQuickRename: () => void
  /** 是否开启只播放打点片段模式 */
  segmentOnlyMode: ShallowRef<boolean>
  /** 当前有效打点片段列表（单点 +5 分钟，出入点完整区间） */
  segments: ComputedRef<MarkerSegment[]>
  /** 在当前播放位置打点 */
  addAtCurrentTime: () => void
  /** 标记当前位置为打点起点（无出点时直接作为单打点保存） */
  markInAtCurrentTime: () => void
  /** 标记当前位置为打点出点（闭合最近起点或前置打点） */
  markOutAtCurrentTime: () => void
  /** 将指定打点的起点设为当前播放位置 */
  setMarkerStartAtCurrentTime: (id: string) => void
  /** 将指定打点的出点设为当前播放位置 */
  setMarkerEndAtCurrentTime: (id: string) => void
  /** 清除指定打点的出点（恢复为单点） */
  clearMarkerEnd: (id: string) => void
  /** 开启 / 关闭只播放打点片段模式 */
  toggleSegmentOnlyMode: (force?: boolean) => void
  /** 跳转到指定打点 */
  seekTo: (marker: MarkerItem) => void
  /** 跳转到上一个打点 */
  seekPrev: () => void
  /** 跳转到下一个打点 */
  seekNext: () => void
  /** 更新打点备注、起点或出点 */
  update: (id: string, patch: { time?: number, endTime?: number | null, label?: string }) => void
  /** 删除打点 */
  remove: (id: string) => void
}

/**
 * 播放器打点功能 Hook
 * @param ctx 播放器上下文
 */
export function useMarkers(ctx: PlayerContext): UseMarkersReturn {
  /** 打点列表（时间升序） */
  const list = computed<MarkerItem[]>(() => {
    const raw = ctx.rootProps.markers ?? []
    return [...raw].sort((a, b) => {
      if (a.time !== b.time) {
        return a.time - b.time
      }
      return a.id.localeCompare(b.id)
    })
  })

  /** 当前打点保存方式 */
  const storageMode = computed<MarkerStorageMode>(() => ctx.rootProps.markerStorageMode ?? 'local')

  /** 当前选中的起点打点 ID */
  const activeInMarkerId = shallowRef<string | null>(null)
  /** 刚打下但尚未从 props 同步回列表的起点时间 */
  const pendingInTime = shallowRef<number | null>(null)
  /** 刚创建的待快速命名打点 */
  const quickRenameMarker = shallowRef<MarkerItem | null>(null)
  /** 刚打下但尚未从 props 同步回列表的快速命名时间 */
  const pendingQuickRenameTime = shallowRef<number | null>(null)
  /** 是否开启只播放打点片段模式 */
  const segmentOnlyMode = shallowRef(Boolean(ctx.rootProps.initialSegmentOnlyMode))

  /** 计算打点播放片段（单点播放 +5 分钟，出入点完整播放） */
  const segments = computed<MarkerSegment[]>(() => {
    const rawDuration = ctx.playerCore.value?.duration
    const duration = typeof rawDuration === 'number' && Number.isFinite(rawDuration) && rawDuration > 0
      ? rawDuration
      : undefined
    const markerDocs: Marker[] = list.value.map(item => ({
      id: item.id,
      time: item.time,
      ...(item.endTime !== undefined ? { endTime: item.endTime } : {}),
      label: item.label,
      createdAt: 0,
      updatedAt: 0,
    }))
    return buildSegments(markerDocs, DEFAULT_MARKER_SEGMENT_SECONDS, duration)
  })

  let pendingSeekTarget: number | null = null
  let pendingSeekAt = 0
  let segmentPlaybackEnded = false
  let initialSegmentApplied = false

  function resetSegmentSeekGuard() {
    pendingSeekTarget = null
    pendingSeekAt = 0
  }

  /** 当列表异步更新时自动绑定刚创建的起点 ID 与快速命名浮窗 */
  watch(list, (items) => {
    if (pendingInTime.value !== null && activeInMarkerId.value === null) {
      const targetTime = pendingInTime.value
      const matched = items.find(item => Math.abs(item.time - targetTime) < 0.5)
      if (matched) {
        activeInMarkerId.value = matched.id
        pendingInTime.value = null
      }
    }
    if (pendingQuickRenameTime.value !== null) {
      const targetTime = pendingQuickRenameTime.value
      const matched = items.find(item => Math.abs(item.time - targetTime) < 0.5)
      if (matched) {
        quickRenameMarker.value = matched
        pendingQuickRenameTime.value = null
        ctx.controls?.show?.()
      }
    }
    if (quickRenameMarker.value && !items.some(item => item.id === quickRenameMarker.value?.id)) {
      quickRenameMarker.value = null
    }
    if (activeInMarkerId.value && !items.some(item => item.id === activeInMarkerId.value)) {
      activeInMarkerId.value = null
    }
    if (segmentOnlyMode.value && items.length === 0) {
      segmentOnlyMode.value = false
      segmentPlaybackEnded = false
      resetSegmentSeekGuard()
    }
  })

  /** 跳转到指定打点 */
  function seekTo(marker: MarkerItem): void {
    segmentPlaybackEnded = false
    resetSegmentSeekGuard()
    ctx.playerCore.value?.seek(marker.time)
    const rangeLabel = formatMarkerRange(marker.time, marker.endTime)
    const title = marker.label ? `打点：${marker.label}` : `打点 ${rangeLabel}`
    ctx.hud.show({
      title,
      icon: I.MARKER,
    })
  }

  /** 关闭快速命名浮窗 */
  function dismissQuickRename(): void {
    quickRenameMarker.value = null
    pendingQuickRenameTime.value = null
  }

  /** 在当前播放位置打点 */
  function addAtCurrentTime(): void {
    const time = ctx.playerCore.value?.currentTime ?? 0
    pendingInTime.value = time
    pendingQuickRenameTime.value = time
    activeInMarkerId.value = null
    ctx.controls?.show?.()
    ctx.controls?.lockControlsWithTimeoutUnlock?.(4500)
    ctx.rootEmit('markerAdd', time)
    ctx.hud.show({
      title: `已打点 ${formatMarkerTime(time)}`,
      icon: I.MARKER,
    })
  }

  /** 标记当前位置为打点起点（无出点时直接作为单打点可用） */
  function markInAtCurrentTime(): void {
    const time = ctx.playerCore.value?.currentTime ?? 0
    const existing = list.value.find(item => Math.abs(item.time - time) < 0.3)
    if (existing) {
      activeInMarkerId.value = existing.id
      pendingInTime.value = existing.time
      ctx.hud.show({
        title: `已选中起点 ${formatMarkerTime(existing.time)}`,
        icon: I.MARKER,
      })
      return
    }
    pendingInTime.value = time
    pendingQuickRenameTime.value = time
    activeInMarkerId.value = null
    ctx.controls?.show?.()
    ctx.controls?.lockControlsWithTimeoutUnlock?.(4500)
    ctx.rootEmit('markerAdd', time)
    ctx.hud.show({
      title: `已标记起点 ${formatMarkerTime(time)}`,
      icon: I.MARKER,
    })
  }

  function resolveOutTarget(time: number): MarkerItem | null {
    const cutoff = time - 0.05
    if (activeInMarkerId.value) {
      const active = list.value.find(item => item.id === activeInMarkerId.value)
      if (active && active.time < cutoff)
        return active
    }
    if (pendingInTime.value !== null && pendingInTime.value < cutoff) {
      const pTime = pendingInTime.value
      const matched = list.value.find(item => Math.abs(item.time - pTime) < 0.5 && item.time < cutoff)
      if (matched)
        return matched
    }
    const candidates = list.value.filter(item => item.time < cutoff)
    if (candidates.length === 0)
      return null
    const withoutEnd = candidates.filter(item => !(item.endTime !== undefined && item.endTime > item.time))
    return (withoutEnd.length > 0 ? withoutEnd[withoutEnd.length - 1] : candidates[candidates.length - 1]) ?? null
  }

  /** 标记当前位置为打点出点 */
  function markOutAtCurrentTime(): void {
    const time = ctx.playerCore.value?.currentTime ?? 0
    const target = resolveOutTarget(time)
    if (!target) {
      ctx.hud.show({
        title: '请先在更早位置标记起点',
        icon: I.MARKER,
      })
      return
    }
    activeInMarkerId.value = target.id
    pendingInTime.value = null
    ctx.rootEmit('markerUpdate', target.id, { endTime: time })
    ctx.hud.show({
      title: `已标记区间 ${formatMarkerRange(target.time, time)}`,
      icon: I.MARKER,
    })
  }

  /** 将指定打点的起点设为当前播放位置 */
  function setMarkerStartAtCurrentTime(id: string): void {
    const time = ctx.playerCore.value?.currentTime ?? 0
    activeInMarkerId.value = id
    ctx.rootEmit('markerUpdate', id, { time })
    ctx.hud.show({
      title: `已设起点 ${formatMarkerTime(time)}`,
      icon: I.MARKER,
    })
  }

  /** 将指定打点的出点设为当前播放位置 */
  function setMarkerEndAtCurrentTime(id: string): void {
    const time = ctx.playerCore.value?.currentTime ?? 0
    const target = list.value.find(item => item.id === id)
    if (!target || time <= target.time + 0.05) {
      ctx.hud.show({
        title: target ? `出点需晚于起点 ${formatMarkerTime(target.time)}` : '未找到目标打点',
        icon: I.MARKER,
      })
      return
    }
    activeInMarkerId.value = id
    ctx.rootEmit('markerUpdate', id, { endTime: time })
    ctx.hud.show({
      title: `已设区间 ${formatMarkerRange(target.time, time)}`,
      icon: I.MARKER,
    })
  }

  /** 清除指定打点的出点（恢复为单点） */
  function clearMarkerEnd(id: string): void {
    ctx.rootEmit('markerUpdate', id, { endTime: null })
    ctx.hud.show({
      title: '已清除出点（单点模式）',
      icon: I.MARKER,
    })
  }

  /** 对齐到当前或下一打点片段 */
  function alignToSegmentPlayback(silent = false): void {
    const segs = segments.value
    if (segs.length === 0)
      return
    const currentTime = ctx.playerCore.value?.currentTime ?? 0
    const action = nextSegmentAction(segs, currentTime)
    if (action.type === 'stay') {
      segmentPlaybackEnded = false
      return
    }
    if (action.type === 'seek') {
      segmentPlaybackEnded = false
      pendingSeekTarget = action.time
      pendingSeekAt = Date.now()
      ctx.playerCore.value?.seek(action.time)
      if (!silent) {
        ctx.hud.show({
          title: `跳至打点片段 ${formatMarkerTime(action.time)}`,
          icon: I.MARKER,
        })
      }
      return
    }
    const firstStart = segs[0]?.start
    if (firstStart !== undefined) {
      segmentPlaybackEnded = false
      pendingSeekTarget = firstStart
      pendingSeekAt = Date.now()
      ctx.playerCore.value?.seek(firstStart)
      void ctx.playerCore.value?.play?.()
    }
  }

  /** 开启 / 关闭只播放打点片段模式 */
  function toggleSegmentOnlyMode(force?: boolean): void {
    const next = force !== undefined ? force : !segmentOnlyMode.value
    if (!next) {
      segmentOnlyMode.value = false
      segmentPlaybackEnded = false
      resetSegmentSeekGuard()
      ctx.hud.show({
        title: '只播打点片段：已关闭',
        icon: I.MARKER,
      })
      return
    }
    if (segments.value.length === 0) {
      segmentOnlyMode.value = false
      ctx.hud.show({
        title: '当前视频暂无打点',
        icon: I.MARKER,
      })
      return
    }
    segmentOnlyMode.value = true
    segmentPlaybackEnded = false
    resetSegmentSeekGuard()
    alignToSegmentPlayback(true)
    ctx.hud.show({
      title: `只播打点片段：已开启（${segments.value.length} 段）`,
      icon: I.MARKER,
    })
  }

  /** 处理时间更新：驱动片段连播与末尾自动暂停 */
  function handleSegmentTimeupdate(): void {
    if (!segmentOnlyMode.value || ctx.progressBar?.isDragging?.value)
      return
    const segs = segments.value
    if (segs.length === 0) {
      segmentOnlyMode.value = false
      return
    }
    const currentTime = ctx.playerCore.value?.currentTime ?? 0
    if (pendingSeekTarget !== null) {
      if (Math.abs(currentTime - pendingSeekTarget) <= 1.5) {
        resetSegmentSeekGuard()
      }
      else if (Date.now() - pendingSeekAt < 1500) {
        return
      }
      else {
        resetSegmentSeekGuard()
      }
    }

    const action = nextSegmentAction(segs, currentTime)
    if (action.type === 'stay') {
      segmentPlaybackEnded = false
      return
    }
    if (action.type === 'seek') {
      segmentPlaybackEnded = false
      pendingSeekTarget = action.time
      pendingSeekAt = Date.now()
      ctx.playerCore.value?.seek(action.time)
      ctx.hud.show({
        title: `下一打点片段 ${formatMarkerTime(action.time)}`,
        icon: I.MARKER,
      })
      return
    }
    if (!segmentPlaybackEnded) {
      segmentPlaybackEnded = true
      ctx.playerCore.value?.pause?.()
      ctx.hud.show({
        title: '打点片段已播放完毕',
        icon: I.MARKER,
      })
    }
  }

  ctx.eventMitt?.on(EVENTS.TIMEUPDATE, handleSegmentTimeupdate)
  ctx.eventMitt?.on(EVENTS.SEEKED, resetSegmentSeekGuard)
  onScopeDispose(() => {
    ctx.eventMitt?.off(EVENTS.TIMEUPDATE, handleSegmentTimeupdate)
    ctx.eventMitt?.off(EVENTS.SEEKED, resetSegmentSeekGuard)
  })

  /** 片段全部播完暂停后，若用户再次点击播放则从第一个打点片段重头连播 */
  watch(
    () => ctx.playerCore.value?.paused,
    (paused, wasPaused) => {
      if (!segmentOnlyMode.value || !segmentPlaybackEnded || !wasPaused || paused !== false)
        return
      const segs = segments.value
      if (segs.length === 0)
        return
      const currentTime = ctx.playerCore.value?.currentTime ?? 0
      const action = nextSegmentAction(segs, currentTime)
      if (action.type === 'ended') {
        segmentPlaybackEnded = false
        pendingSeekTarget = segs[0]!.start
        pendingSeekAt = Date.now()
        ctx.playerCore.value?.seek(segs[0]!.start)
      }
    },
  )

  /** 外部以 initialSegmentOnlyMode 打开播放器时，等打点与播放器就绪后自动对齐首段 */
  watch(
    [() => ctx.rootProps.initialSegmentOnlyMode, () => segments.value.length, () => ctx.playerCore.value?.canplay],
    ([initial, segLen, canplay]) => {
      if (!initial || initialSegmentApplied || !canplay || segLen === 0)
        return
      initialSegmentApplied = true
      segmentOnlyMode.value = true
      alignToSegmentPlayback(true)
    },
    { immediate: true },
  )

  /** 跳转到上一个打点 */
  function seekPrev(): void {
    const currentTime = ctx.playerCore.value?.currentTime ?? 0
    const target = findPrevMarker(list.value, currentTime)
    if (target) {
      seekTo(target)
      return
    }

    ctx.hud.show({
      title: '没有更多打点',
      icon: I.MARKER,
    })
  }

  /** 跳转到下一个打点 */
  function seekNext(): void {
    const currentTime = ctx.playerCore.value?.currentTime ?? 0
    const target = findNextMarker(list.value, currentTime)
    if (target) {
      seekTo(target)
      return
    }

    ctx.hud.show({
      title: '没有更多打点',
      icon: I.MARKER,
    })
  }

  /** 更新打点 */
  function update(id: string, patch: { time?: number, endTime?: number | null, label?: string }): void {
    ctx.rootEmit('markerUpdate', id, patch)
  }

  /** 删除打点 */
  function remove(id: string): void {
    if (activeInMarkerId.value === id)
      activeInMarkerId.value = null
    if (quickRenameMarker.value?.id === id)
      quickRenameMarker.value = null
    ctx.rootEmit('markerRemove', id)
  }

  return {
    list,
    storageMode,
    activeInMarkerId,
    quickRenameMarker,
    dismissQuickRename,
    segmentOnlyMode,
    segments,
    addAtCurrentTime,
    markInAtCurrentTime,
    markOutAtCurrentTime,
    setMarkerStartAtCurrentTime,
    setMarkerEndAtCurrentTime,
    clearMarkerEnd,
    toggleSegmentOnlyMode,
    seekTo,
    seekPrev,
    seekNext,
    update,
    remove,
  }
}
