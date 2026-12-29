import type { ShallowRef } from 'vue'
import { useEventListener } from '@vueuse/core'
import { onScopeDispose, shallowRef, watchEffect } from 'vue'

export const DRAG_SELECT_KEY_ATTR = 'data-drag-select-key'

const EDGE = 72
const SPEED = 14
const DEFAULT_DISTANCE = 8
const IGNORED_SELECTOR = 'button, a, select, textarea, input:not([type="checkbox"]), [role="menuitem"], [contenteditable], [data-drag-select-ignore]'

interface Point {
  x: number
  y: number
}

export interface UseDragMultiSelectOptions {
  /** 列表或网格容器元素 */
  container: () => HTMLElement | undefined
  /** 当前视图中所有可选项目的有序 key 列表（用于 Shift + Click 区间选择） */
  orderedKeys: () => readonly string[]
  /** 读取当前已选 key 集合 */
  getSelectedKeys: () => ReadonlySet<string>
  /** 批量写入最新已选 key 集合 */
  setSelectedKeys: (next: ReadonlySet<string>) => void
  /** 是否启用拖拽框选 */
  enabled?: () => boolean
  /** 是否必须按住 Cmd/Ctrl 键才允许启动拖拽框选（未按修饰键时放行普通文本选中） */
  requireMetaOrCtrl?: boolean
  /** 触发拖拽框选的最小鼠标位移（px，默认 8） */
  distance?: number
  /** 开始进入拖拽框选时回调 */
  onDragStart?: (info: { additive: boolean }) => void
  /** 结束拖拽框选时回调 */
  onDragEnd?: (info: { additive: boolean, totalSelected: number }) => void
}

export interface UseDragMultiSelectReturn {
  /** 当前是否处于拖拽框选进行中 */
  dragging: ShallowRef<boolean>
  /**
   * 处理条目点击（支持 Shift + Click 连续区间选择，否则切换当前项选中状态）
   * @returns 更新后当前项是否处于选中态
   */
  selectItemClick: (key: string, event?: Pick<MouseEvent, 'shiftKey'>) => boolean
  /** 重置锚点（例如清空选择或退出选择模式时） */
  resetAnchor: () => void
}

/**
 * 将目标 Set 就地同步为期望集合（供 reactive(new Set()) 场景复用）
 */
export function syncReactiveSet(target: Set<string>, next: ReadonlySet<string>) {
  target.forEach((key) => {
    if (!next.has(key))
      target.delete(key)
  })
  next.forEach((key) => {
    if (!target.has(key))
      target.add(key)
  })
}

function asElement(target: EventTarget | null): Element | undefined {
  const el = target as Element | null
  if (!el || typeof el.matches !== 'function' || typeof el.closest !== 'function')
    return undefined
  return el
}

function isIgnoredTarget(target: EventTarget | null): boolean {
  const el = asElement(target)
  return Boolean(el?.matches(IGNORED_SELECTOR) || el?.closest(IGNORED_SELECTOR))
}

function resolveScroller(container: HTMLElement): HTMLElement | Window {
  let current: HTMLElement | null = container
  while (current) {
    const style = getComputedStyle(current)
    if (/auto|scroll/.test(style.overflowY) && current.scrollHeight > current.clientHeight)
      return current
    current = current.parentElement
  }
  return window
}

function setsEqual(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size)
    return false
  for (const item of a) {
    if (!b.has(item))
      return false
  }
  return true
}

/**
 * 鼠标按住滑动框选 + Shift+Drag 多段加选 + Shift+Click 区间选择组合式能力
 */
export function useDragMultiSelect(options: UseDragMultiSelectOptions): UseDragMultiSelectReturn {
  const dragging = shallowRef(false)
  const threshold = options.distance ?? DEFAULT_DISTANCE

  const host = shallowRef<HTMLElement>()
  const box = shallowRef<HTMLElement>()
  const scroller = shallowRef<HTMLElement | Window>()

  let pressed = false
  let additive = false
  let anchorKey: string | undefined
  let frame = 0
  let savedUserSelect = ''
  let savedPosition = ''
  let adjustedPosition = false

  const startClient: Point = { x: 0, y: 0 }
  const pointerClient: Point = { x: 0, y: 0 }
  const startLocal: Point = { x: 0, y: 0 }
  const endLocal: Point = { x: 0, y: 0 }

  const base = new Set<string>()
  const hits = new Set<string>()

  let swallowHandler: ((event: MouseEvent) => void) | undefined
  let swallowTimer: ReturnType<typeof setTimeout> | undefined

  function isEnabled(): boolean {
    return options.enabled ? options.enabled() : true
  }

  function clamp(value: number, min: number, max: number): number {
    return Math.min(Math.max(value, min), Math.max(min, max))
  }

  function toLocalPoint(clientX: number, clientY: number): Point {
    const container = host.value
    if (!container)
      return { x: clientX, y: clientY }
    const rect = container.getBoundingClientRect()
    const maxW = Math.max(container.scrollWidth, container.clientWidth)
    const maxH = Math.max(container.scrollHeight, container.clientHeight)
    return {
      x: clamp(clientX - rect.left + container.scrollLeft, 0, maxW),
      y: clamp(clientY - rect.top + container.scrollTop, 0, maxH),
    }
  }

  function getMarqueeRect() {
    return {
      left: Math.min(startLocal.x, endLocal.x),
      top: Math.min(startLocal.y, endLocal.y),
      width: Math.abs(endLocal.x - startLocal.x),
      height: Math.abs(endLocal.y - startLocal.y),
    }
  }

  function intersects(node: HTMLElement, container: HTMLElement): boolean {
    const bounds = container.getBoundingClientRect()
    const rect = node.getBoundingClientRect()
    const marquee = getMarqueeRect()
    const left = rect.left - bounds.left + container.scrollLeft
    const top = rect.top - bounds.top + container.scrollTop
    const right = rect.right - bounds.left + container.scrollLeft
    const bottom = rect.bottom - bounds.top + container.scrollTop
    return !(
      marquee.left > right
      || marquee.left + marquee.width < left
      || marquee.top > bottom
      || marquee.top + marquee.height < top
    )
  }

  function updateBox() {
    if (!box.value)
      return
    const rect = getMarqueeRect()
    box.value.style.display = dragging.value ? 'block' : 'none'
    box.value.style.left = `${rect.left}px`
    box.value.style.top = `${rect.top}px`
    box.value.style.width = `${rect.width}px`
    box.value.style.height = `${rect.height}px`
  }

  function updateSelection() {
    const container = host.value
    if (!container || !dragging.value)
      return

    const mounted = new Set<string>()
    const current = new Set<string>()
    container.querySelectorAll<HTMLElement>(`[${DRAG_SELECT_KEY_ATTR}]`).forEach((node) => {
      const key = node.getAttribute(DRAG_SELECT_KEY_ATTR)
      if (!key)
        return
      mounted.add(key)
      if (intersects(node, container))
        current.add(key)
    })

    const unmountedHits = [...hits].filter(key => !mounted.has(key))
    hits.clear()
    unmountedHits.forEach(key => hits.add(key))
    current.forEach(key => hits.add(key))

    const next = new Set<string>(base)
    hits.forEach(key => next.add(key))

    const prev = options.getSelectedKeys()
    if (!setsEqual(prev, next))
      options.setSelectedKeys(next)
  }

  function clearSwallow() {
    if (swallowHandler)
      document.removeEventListener('click', swallowHandler, true)
    if (swallowTimer !== undefined)
      clearTimeout(swallowTimer)
    swallowHandler = undefined
    swallowTimer = undefined
  }

  function swallowNextClick() {
    clearSwallow()
    swallowHandler = (event: MouseEvent) => {
      event.preventDefault()
      event.stopPropagation()
      clearSwallow()
    }
    document.addEventListener('click', swallowHandler, true)
    swallowTimer = setTimeout(clearSwallow, 80)
  }

  function beginSelection() {
    const container = host.value
    if (!container)
      return
    scroller.value = resolveScroller(container)
    dragging.value = true
    hits.clear()
    base.clear()
    if (additive) {
      options.getSelectedKeys().forEach(key => base.add(key))
    }
    else {
      if (options.getSelectedKeys().size > 0)
        options.setSelectedKeys(new Set())
    }
    savedUserSelect = container.style.userSelect
    container.style.userSelect = 'none'
    options.onDragStart?.({ additive })
    updateBox()
    updateSelection()
    frame = requestAnimationFrame(autoScroll)
  }

  function endSelection() {
    pressed = false
    if (!dragging.value)
      return
    dragging.value = false
    cancelAnimationFrame(frame)
    frame = 0
    if (host.value)
      host.value.style.userSelect = savedUserSelect
    updateBox()
    swallowNextClick()
    const currentSelected = options.getSelectedKeys()
    if (hits.size > 0) {
      const hitList = [...hits]
      anchorKey = hitList[hitList.length - 1]
    }
    else if (currentSelected.size === 0) {
      anchorKey = undefined
    }
    options.onDragEnd?.({ additive, totalSelected: currentSelected.size })
  }

  function autoScroll() {
    if (!dragging.value)
      return
    const target = scroller.value
    if (target) {
      const isWindow = target === window
      const bounds = isWindow ? null : (target as HTMLElement).getBoundingClientRect()
      const top = isWindow ? 0 : Math.max(0, bounds!.top)
      const bottom = isWindow ? window.innerHeight : Math.min(window.innerHeight, bounds!.bottom)
      const above = pointerClient.y < top + EDGE
      const below = pointerClient.y > bottom - EDGE
      if (bottom > top && (above || below)) {
        const ratio = above
          ? (top + EDGE - pointerClient.y) / EDGE
          : (pointerClient.y - bottom + EDGE) / EDGE
        const delta = Math.ceil(SPEED * Math.min(1, Math.max(0, ratio))) * (above ? -1 : 1)
        if (isWindow)
          window.scrollBy(0, delta)
        else
          (target as HTMLElement).scrollBy({ behavior: 'auto', top: delta })
        const nextEnd = toLocalPoint(pointerClient.x, pointerClient.y)
        endLocal.x = nextEnd.x
        endLocal.y = nextEnd.y
        updateBox()
        updateSelection()
      }
    }
    frame = requestAnimationFrame(autoScroll)
  }

  function onMouseDown(event: MouseEvent) {
    clearSwallow()
    if (event.button !== 0 || !isEnabled() || isIgnoredTarget(event.target))
      return
    if (options.requireMetaOrCtrl && !(event.metaKey || event.ctrlKey))
      return
    pressed = true
    additive = event.shiftKey || event.metaKey || event.ctrlKey
    startClient.x = event.clientX
    startClient.y = event.clientY
    pointerClient.x = event.clientX
    pointerClient.y = event.clientY
    const local = toLocalPoint(event.clientX, event.clientY)
    startLocal.x = local.x
    startLocal.y = local.y
    endLocal.x = local.x
    endLocal.y = local.y
  }

  function onMouseMove(event: MouseEvent) {
    if (!pressed)
      return
    pointerClient.x = event.clientX
    pointerClient.y = event.clientY
    const local = toLocalPoint(event.clientX, event.clientY)
    endLocal.x = local.x
    endLocal.y = local.y
    if (!dragging.value) {
      const dist = Math.hypot(event.clientX - startClient.x, event.clientY - startClient.y)
      if (dist < threshold)
        return
      if (event.shiftKey || event.metaKey || event.ctrlKey)
        additive = true
      beginSelection()
      return
    }
    updateBox()
    updateSelection()
  }

  function onScroll() {
    if (!dragging.value)
      return
    const local = toLocalPoint(pointerClient.x, pointerClient.y)
    endLocal.x = local.x
    endLocal.y = local.y
    updateBox()
    updateSelection()
  }

  function onDragStart(event: DragEvent) {
    if (!isEnabled() || isIgnoredTarget(event.target))
      return
    event.preventDefault()
  }

  function selectItemClick(key: string, event?: Pick<MouseEvent, 'shiftKey'>): boolean {
    const keys = options.orderedKeys()
    const next = new Set(options.getSelectedKeys())
    if (event?.shiftKey && anchorKey !== undefined) {
      const fromIndex = keys.indexOf(anchorKey)
      const toIndex = keys.indexOf(key)
      if (fromIndex >= 0 && toIndex >= 0) {
        const start = Math.min(fromIndex, toIndex)
        const end = Math.max(fromIndex, toIndex)
        for (let i = start; i <= end; i += 1)
          next.add(keys[i]!)
        anchorKey = key
        options.setSelectedKeys(next)
        return next.has(key)
      }
    }

    if (next.has(key))
      next.delete(key)
    else
      next.add(key)
    anchorKey = key
    options.setSelectedKeys(next)
    return next.has(key)
  }

  function resetAnchor() {
    anchorKey = undefined
  }

  watchEffect(() => {
    const container = options.container()
    if (!container)
      return
    if (host.value && host.value !== container && adjustedPosition) {
      host.value.style.position = savedPosition
      adjustedPosition = false
    }
    host.value = container
    if (getComputedStyle(container).position === 'static') {
      savedPosition = container.style.position
      container.style.position = 'relative'
      adjustedPosition = true
    }
    if (!box.value) {
      const el = document.createElement('div')
      el.className = 'ui-collection-selection-box'
      el.style.zIndex = '15'
      el.style.borderRadius = '8px'
      box.value = el
    }
    if (!container.contains(box.value))
      container.appendChild(box.value)
  })

  useEventListener(options.container, 'mousedown', onMouseDown)
  useEventListener(options.container, 'dragstart', onDragStart)
  useEventListener(document, 'mousemove', onMouseMove)
  useEventListener(document, 'mouseup', endSelection)
  useEventListener(window, 'blur', endSelection)
  useEventListener(window, 'scroll', onScroll, { passive: true })
  useEventListener(scroller, 'scroll', onScroll, { passive: true })

  onScopeDispose(() => {
    clearSwallow()
    cancelAnimationFrame(frame)
    if (host.value) {
      host.value.style.userSelect = savedUserSelect
      if (adjustedPosition)
        host.value.style.position = savedPosition
    }
    box.value?.remove()
  })

  return {
    dragging,
    selectItemClick,
    resetAnchor,
  }
}
