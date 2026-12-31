import type { PlayerContext } from '../usePlayerProvide'
import type { Subtitle } from '@/components/XPlayer/types'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'
import { useSubtitles } from '../useSubtitles'

const scopes: ReturnType<typeof effectScope>[] = []

afterEach(() => {
  scopes.splice(0).forEach(scope => scope.stop())
})

function createSubtitle(id: string, isDefault = false): Subtitle {
  return {
    id,
    url: `https://subs.test/${id}.srt`,
    format: 'srt',
    label: id,
    srclang: 'zh-CN',
    kind: 'subtitles',
    default: isDefault,
  }
}

function setup(options: { autoLoadSubtitle?: boolean } = {}) {
  const subtitles = ref<Subtitle[] | null>(null)
  const autoLoadSubtitle = ref(options.autoLoadSubtitle ?? true)
  const logger = {
    info: vi.fn(),
  }
  const ctx = {
    logger,
    rootProps: {
      subtitles,
      subtitlesLoading: ref(false),
      subtitlesReady: ref(true),
      autoLoadSubtitle: autoLoadSubtitle.value,
      onSubtitleChange: vi.fn(),
    },
    rootPropsVm: {
      autoLoadSubtitle,
    },
  } as unknown as PlayerContext
  const scope = effectScope()
  const state = scope.run(() => useSubtitles(ctx))!
  scopes.push(scope)
  return { autoLoadSubtitle, logger, state, subtitles }
}

describe('useSubtitles', () => {
  it('首次加载没有历史偏好时自动启用 No.1', async () => {
    /**
     * ============================================================================
     * 步骤1：加载无默认标记的字幕列表
     * ============================================================================
     * 目标：确认排序后的首条字幕自动成为当前字幕。
     * 数据源：两条无 default 标记的字幕 fixture。
     * 操作：
     * 1) 写入字幕列表。
     * 2) 等待 watcher 完成并核对当前字幕。
     */
    const { logger, state, subtitles } = setup()
    logger.info('开始验证字幕 No.1 自动选择')

    /** 1.1 写入排序后的字幕列表 */
    subtitles.value = [createSubtitle('first'), createSubtitle('second')]
    await nextTick()

    /** 1.2 核对当前字幕 */
    expect(state.current.value?.id).toBe('first')
    logger.info('字幕 No.1 自动选择验证完成')
  })

  it('首次加载优先启用 default 字幕', async () => {
    const { logger, state, subtitles } = setup()
    logger.info('开始验证 default 字幕优先级')

    /** 1.1 写入带 default 标记的字幕列表 */
    subtitles.value = [createSubtitle('first'), createSubtitle('preferred', true)]
    await nextTick()

    /** 1.2 核对 default 字幕优先于 No.1 */
    expect(state.current.value?.id).toBe('preferred')
    logger.info('default 字幕优先级验证完成')
  })

  it('空字幕列表保持关闭', async () => {
    const { logger, state, subtitles } = setup()
    logger.info('开始验证空字幕列表')

    /** 1.1 写入空字幕列表 */
    subtitles.value = []
    await nextTick()

    /** 1.2 核对播放器没有当前字幕 */
    expect(state.current.value).toBeNull()
    logger.info('空字幕列表验证完成')
  })

  it('字幕列表刷新后保留用户明确选择和关闭状态', async () => {
    const { logger, state, subtitles } = setup()
    logger.info('开始验证字幕明确偏好恢复')

    /** 1.1 用户选择 No.2，刷新后的新对象仍按 id 恢复 */
    const firstList = [createSubtitle('first'), createSubtitle('second')]
    subtitles.value = firstList
    await nextTick()
    state.change(firstList[1])
    subtitles.value = [createSubtitle('second'), createSubtitle('first')]
    await nextTick()
    expect(state.current.value?.id).toBe('second')

    /** 1.2 用户明确关闭后，后续列表刷新保持关闭 */
    state.change(null)
    subtitles.value = [createSubtitle('first'), createSubtitle('second')]
    await nextTick()
    expect(state.current.value).toBeNull()
    logger.info('字幕明确偏好恢复验证完成')
  })

  it('默认开启字幕为关闭时，加载非空或带 default 标记字幕列表仍保持关闭', async () => {
    const { state, subtitles } = setup({ autoLoadSubtitle: false })

    subtitles.value = [createSubtitle('first'), createSubtitle('preferred', true)]
    await nextTick()

    expect(state.current.value).toBeNull()
  })

  it('手动开关字幕会同步全局默认开启字幕偏好，且关闭状态下 toggleEnabled 可重新启用并更新偏好', async () => {
    const { autoLoadSubtitle, state, subtitles } = setup({ autoLoadSubtitle: true })
    const list = [createSubtitle('first'), createSubtitle('second')]
    subtitles.value = list
    await nextTick()
    expect(state.current.value?.id).toBe('first')

    /** 关闭字幕后，全局默认开启字幕同步变为 false */
    state.change(null)
    expect(autoLoadSubtitle.value).toBe(false)

    /** 选中具体字幕后，全局默认开启字幕同步变为 true */
    state.change(list[1])
    expect(autoLoadSubtitle.value).toBe(true)

    /** 在默认关闭状态下调用 toggleEnabled，应启用首条字幕并同步开启偏好 */
    const offCtx = setup({ autoLoadSubtitle: false })
    offCtx.subtitles.value = [createSubtitle('a'), createSubtitle('b')]
    await nextTick()
    expect(offCtx.state.current.value).toBeNull()

    offCtx.state.toggleEnabled()
    expect(offCtx.state.current.value?.id).toBe('a')
    expect(offCtx.autoLoadSubtitle.value).toBe(true)
  })

  it('无外挂字幕时 toggleEnabled 可关闭并恢复内嵌字幕轨', async () => {
    const playerCore = ref({
      subtitleTrackId: 3 as number | null,
      subtitleTracks: [{ id: 3, label: '中文内嵌', supported: true }],
      setSubtitleTrack: vi.fn((id: number | null) => {
        playerCore.value.subtitleTrackId = id
      }),
    })
    const setSubtitleTrack = playerCore.value.setSubtitleTrack
    const subtitles = ref<Subtitle[] | null>([])
    const autoLoadSubtitle = ref(true)
    const state = useSubtitles({
      rootProps: { subtitles, autoLoadSubtitle: true },
      rootPropsVm: { autoLoadSubtitle },
      playerCore,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    } as unknown as Parameters<typeof useSubtitles>[0])

    state.toggleEnabled()
    expect(setSubtitleTrack).toHaveBeenLastCalledWith(null)
    expect(playerCore.value.subtitleTrackId).toBeNull()

    state.toggleEnabled()
    expect(setSubtitleTrack).toHaveBeenLastCalledWith(3)
    expect(playerCore.value.subtitleTrackId).toBe(3)
  })
})
