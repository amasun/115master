// @vitest-environment jsdom

import type { PlayerContext } from '../usePlayerProvide'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, nextTick, ref } from 'vue'
import { useControls } from '../useControls'

const apps: ReturnType<typeof createApp>[] = []

function mountControlsHost() {
  const rootEl = document.createElement('div')
  document.body.appendChild(rootEl)
  const rootRef = ref<HTMLElement | null>(rootEl)
  const showPlaylist = ref(false)
  let controls!: ReturnType<typeof useControls>

  const Host = defineComponent({
    setup() {
      const ctx = {
        refs: { rootRef },
        rootPropsVm: { showPlaylist },
      } as unknown as PlayerContext
      controls = useControls(ctx)
      return () => null
    },
  })

  const mountEl = document.createElement('div')
  document.body.appendChild(mountEl)
  const app = createApp(Host)
  app.mount(mountEl)
  apps.push(app)

  return { rootEl, controls }
}

describe('useControls hover & visibility', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    apps.splice(0).forEach(app => app.unmount())
    document.body.innerHTML = ''
    vi.useRealTimers()
  })

  it('reveals hidden controls immediately on mouseenter / pointermove without waiting for throttle', async () => {
    const { rootEl, controls } = mountControlsHost()
    await nextTick()

    // Initial move schedules auto-hide after 1000ms
    rootEl.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }))
    vi.advanceTimersByTime(1100)
    expect(controls.visible.value).toBe(false)

    // Immediately hovering back with mouseenter/pointermove must reveal synchronously
    rootEl.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }))
    expect(controls.visible.value).toBe(true)

    vi.advanceTimersByTime(1100)
    expect(controls.visible.value).toBe(false)

    rootEl.dispatchEvent(new Event('pointermove', { bubbles: true }))
    expect(controls.visible.value).toBe(true)
  })

  it('cancels pending mouseleave hide timer when pointer re-enters quickly', async () => {
    const { rootEl, controls } = mountControlsHost()
    await nextTick()

    expect(controls.visible.value).toBe(true)

    rootEl.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false }))
    vi.advanceTimersByTime(10)
    rootEl.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }))
    vi.advanceTimersByTime(50)

    expect(controls.visible.value).toBe(true)
  })

  it('keeps isHovering true until all hover tokens leave', async () => {
    const { controls } = mountControlsHost()
    await nextTick()

    const headerToken = Symbol('header')
    const barToken = Symbol('bar')

    controls.enterHover(headerToken)
    controls.enterHover(barToken)
    expect(controls.isHovering.value).toBe(true)

    controls.leaveHover(headerToken)
    expect(controls.isHovering.value).toBe(true)

    controls.leaveHover(barToken)
    expect(controls.isHovering.value).toBe(false)
  })
})
