// @vitest-environment jsdom
import type { App } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, nextTick, ref } from 'vue'
import { DRAG_SELECT_KEY_ATTR, syncReactiveSet, useDragMultiSelect } from '../useDragMultiSelect'

const apps: App[] = []

function makeRect(left: number, top: number, right: number, bottom: number): DOMRect {
  return {
    left,
    top,
    right,
    bottom,
    width: right - left,
    height: bottom - top,
    x: left,
    y: top,
    toJSON: () => ({}),
  }
}

function mouse(type: string, options: MouseEventInit = {}) {
  return new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, ...options })
}

interface SetupOptions {
  initialKeys?: string[]
  initialSelected?: string[]
  distance?: number
  requireMetaOrCtrl?: boolean
  onDragStart?: (info: { additive: boolean }) => void
  onDragEnd?: (info: { additive: boolean, totalSelected: number }) => void
}

function setupGrid(opts: SetupOptions = {}) {
  const root = document.createElement('div')
  document.body.appendChild(root)

  const items = ref(opts.initialKeys ?? ['a', 'b', 'c', 'd'])
  const selected = ref(new Set<string>(opts.initialSelected ?? []))
  const container = ref<HTMLElement>()
  const onCardClick = vi.fn()
  const onInnerButtonClick = vi.fn()
  let bind!: ReturnType<typeof useDragMultiSelect>

  const app = createApp(defineComponent({
    setup() {
      bind = useDragMultiSelect({
        container: () => container.value,
        orderedKeys: () => items.value,
        getSelectedKeys: () => selected.value,
        setSelectedKeys: (next) => {
          selected.value = new Set(next)
        },
        distance: opts.distance,
        requireMetaOrCtrl: opts.requireMetaOrCtrl,
        onDragStart: opts.onDragStart,
        onDragEnd: opts.onDragEnd,
      })
      return () => h(
        'div',
        { ref: container, class: 'grid-container' },
        items.value.map(key => h(
          'article',
          {
            [DRAG_SELECT_KEY_ATTR]: key,
            class: 'card',
            onClick: () => onCardClick(key),
          },
          [
            h('img', { src: 'x.jpg', class: 'cover' }),
            h('button', { type: 'button', class: 'inner-btn', onClick: () => onInnerButtonClick(key) }, 'play'),
          ],
        )),
      )
    },
  }))

  app.mount(root)
  apps.push(app)

  function layoutDefaultRects() {
    const el = container.value!
    Object.defineProperty(el, 'clientWidth', { configurable: true, value: 400 })
    Object.defineProperty(el, 'clientHeight', { configurable: true, value: 400 })
    Object.defineProperty(el, 'scrollWidth', { configurable: true, value: 400 })
    Object.defineProperty(el, 'scrollHeight', { configurable: true, value: 400 })
    el.getBoundingClientRect = () => makeRect(0, 0, 400, 400)

    const cards = [...el.querySelectorAll<HTMLElement>('.card')]
    const rects: Record<string, DOMRect> = {
      a: makeRect(10, 10, 90, 90),
      b: makeRect(110, 10, 190, 90),
      c: makeRect(210, 10, 290, 90),
      d: makeRect(310, 10, 390, 90),
    }
    cards.forEach((card) => {
      const key = card.getAttribute(DRAG_SELECT_KEY_ATTR)!
      card.getBoundingClientRect = () => rects[key] ?? makeRect(0, 0, 0, 0)
    })
  }

  return {
    bind,
    items,
    selected,
    container: () => container.value!,
    cards: () => [...container.value!.querySelectorAll<HTMLElement>('.card')],
    onCardClick,
    onInnerButtonClick,
    layoutDefaultRects,
  }
}

beforeEach(() => {
  vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1))
  vi.stubGlobal('cancelAnimationFrame', vi.fn())
})

afterEach(() => {
  vi.useRealTimers()
  apps.splice(0).forEach(app => app.unmount())
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
})

describe('useDragMultiSelect', () => {
  it('selects intersected items on mouse drag and swallows trailing click', async () => {
    const onDragStart = vi.fn()
    const onDragEnd = vi.fn()
    const view = setupGrid({ onDragStart, onDragEnd })
    await nextTick()
    view.layoutDefaultRects()

    const box = view.container().querySelector<HTMLElement>('.ui-collection-selection-box')!
    expect(box).not.toBeNull()

    view.cards()[0]!.dispatchEvent(mouse('mousedown', { clientX: 20, clientY: 20 }))
    document.dispatchEvent(mouse('mousemove', { clientX: 150, clientY: 60 }))

    expect(view.bind.dragging.value).toBe(true)
    expect(onDragStart).toHaveBeenCalledWith({ additive: false })
    expect([...view.selected.value]).toEqual(['a', 'b'])
    expect(box.style.display).toBe('block')

    document.dispatchEvent(mouse('mouseup', { clientX: 150, clientY: 60 }))
    expect(view.bind.dragging.value).toBe(false)
    expect(box.style.display).toBe('none')
    expect(onDragEnd).toHaveBeenCalledWith({ additive: false, totalSelected: 2 })

    // Trailing click after mouseup should be swallowed
    view.cards()[1]!.dispatchEvent(mouse('click', { clientX: 150, clientY: 60 }))
    expect(view.onCardClick).not.toHaveBeenCalled()
  })

  it('rolls back items that leave the marquee before mouseup', async () => {
    const view = setupGrid()
    await nextTick()
    view.layoutDefaultRects()

    view.container().dispatchEvent(mouse('mousedown', { clientX: 5, clientY: 20 }))
    document.dispatchEvent(mouse('mousemove', { clientX: 250, clientY: 60 }))
    expect([...view.selected.value]).toEqual(['a', 'b', 'c'])

    // Shrink back before releasing
    document.dispatchEvent(mouse('mousemove', { clientX: 140, clientY: 60 }))
    expect([...view.selected.value]).toEqual(['a', 'b'])

    document.dispatchEvent(mouse('mouseup', { clientX: 140, clientY: 60 }))
    expect([...view.selected.value]).toEqual(['a', 'b'])
  })

  it('supports Shift+Drag multi-segment additive selection across multiple drags and offscreen items', async () => {
    const view = setupGrid({ initialSelected: ['offscreen-1'] })
    await nextTick()
    view.layoutDefaultRects()

    // Segment 1 with Shift+Drag keeps pre-existing offscreen-1 and adds 'a'
    view.container().dispatchEvent(mouse('mousedown', { clientX: 15, clientY: 20, shiftKey: true }))
    document.dispatchEvent(mouse('mousemove', { clientX: 50, clientY: 50, shiftKey: true }))
    document.dispatchEvent(mouse('mouseup', { clientX: 50, clientY: 50, shiftKey: true }))
    expect([...view.selected.value]).toEqual(['offscreen-1', 'a'])

    // Segment 2 with Shift+Drag adds 'c' and 'd', then shrinks to 'd' only before mouseup -> 'a' and 'offscreen-1' stay
    view.container().dispatchEvent(mouse('mousedown', { clientX: 350, clientY: 20, shiftKey: true }))
    document.dispatchEvent(mouse('mousemove', { clientX: 240, clientY: 50, shiftKey: true }))
    expect([...view.selected.value]).toEqual(['offscreen-1', 'a', 'c', 'd'])

    document.dispatchEvent(mouse('mousemove', { clientX: 320, clientY: 50, shiftKey: true }))
    expect([...view.selected.value]).toEqual(['offscreen-1', 'a', 'd'])

    document.dispatchEvent(mouse('mouseup', { clientX: 320, clientY: 50, shiftKey: true }))
    expect([...view.selected.value]).toEqual(['offscreen-1', 'a', 'd'])
  })

  it('does not start drag for sub-threshold movement and allows normal click', async () => {
    const view = setupGrid()
    await nextTick()
    view.layoutDefaultRects()

    view.cards()[0]!.dispatchEvent(mouse('mousedown', { clientX: 20, clientY: 20 }))
    document.dispatchEvent(mouse('mousemove', { clientX: 23, clientY: 23 }))
    expect(view.bind.dragging.value).toBe(false)

    document.dispatchEvent(mouse('mouseup', { clientX: 23, clientY: 23 }))
    view.cards()[0]!.dispatchEvent(mouse('click', { clientX: 23, clientY: 23 }))
    expect(view.onCardClick).toHaveBeenCalledWith('a')
  })

  it('ignores mousedown on inner buttons and prevents native dragstart on cover images', async () => {
    const view = setupGrid()
    await nextTick()
    view.layoutDefaultRects()

    const innerBtn = view.cards()[0]!.querySelector<HTMLButtonElement>('.inner-btn')!
    innerBtn.dispatchEvent(mouse('mousedown', { clientX: 20, clientY: 20 }))
    document.dispatchEvent(mouse('mousemove', { clientX: 250, clientY: 60 }))
    expect(view.bind.dragging.value).toBe(false)
    expect(view.selected.value.size).toBe(0)

    const coverImg = view.cards()[0]!.querySelector<HTMLImageElement>('.cover')!
    const dragEvent = new Event('dragstart', { bubbles: true, cancelable: true })
    coverImg.dispatchEvent(dragEvent)
    expect(dragEvent.defaultPrevented).toBe(true)
  })

  it('supports Shift+Click contiguous range selection via selectItemClick', async () => {
    const view = setupGrid()
    await nextTick()

    expect(view.bind.selectItemClick('b', { shiftKey: false })).toBe(true)
    expect([...view.selected.value]).toEqual(['b'])

    expect(view.bind.selectItemClick('d', { shiftKey: true })).toBe(true)
    expect([...view.selected.value]).toEqual(['b', 'c', 'd'])
  })

  it('syncs reactive Set cleanly with syncReactiveSet', () => {
    const target = new Set(['old', 'keep'])
    syncReactiveSet(target, new Set(['keep', 'added']))
    expect([...target]).toEqual(['keep', 'added'])
  })

  it('requires Cmd/Ctrl to start drag selection when requireMetaOrCtrl is true', async () => {
    const view = setupGrid({ requireMetaOrCtrl: true })
    await nextTick()
    view.layoutDefaultRects()

    // 普通拖拽不触发框选，允许正常选中文字
    view.cards()[0]!.dispatchEvent(mouse('mousedown', { clientX: 20, clientY: 20 }))
    document.dispatchEvent(mouse('mousemove', { clientX: 250, clientY: 60 }))
    expect(view.bind.dragging.value).toBe(false)
    expect(view.selected.value.size).toBe(0)
    document.dispatchEvent(mouse('mouseup', { clientX: 250, clientY: 60 }))

    // 按住 Cmd (metaKey) 或 Ctrl (ctrlKey) 拖拽可开启连选
    view.cards()[0]!.dispatchEvent(mouse('mousedown', { clientX: 20, clientY: 20, metaKey: true }))
    document.dispatchEvent(mouse('mousemove', { clientX: 250, clientY: 60, metaKey: true }))
    expect(view.bind.dragging.value).toBe(true)
    expect([...view.selected.value]).toEqual(['a', 'b', 'c'])
    document.dispatchEvent(mouse('mouseup', { clientX: 250, clientY: 60, metaKey: true }))

    view.cards()[3]!.dispatchEvent(mouse('mousedown', { clientX: 315, clientY: 20, ctrlKey: true }))
    document.dispatchEvent(mouse('mousemove', { clientX: 360, clientY: 60, ctrlKey: true }))
    expect(view.bind.dragging.value).toBe(true)
    expect([...view.selected.value]).toEqual(['a', 'b', 'c', 'd'])
    document.dispatchEvent(mouse('mouseup', { clientX: 360, clientY: 60, ctrlKey: true }))
  })
})
