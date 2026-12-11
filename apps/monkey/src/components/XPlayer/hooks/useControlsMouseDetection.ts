import type { Ref } from 'vue'
import { useMouseInElement } from '@vueuse/core'
import { onUnmounted, watch } from 'vue'
import { usePlayerContext } from './usePlayerProvide'

/**
 * 控制栏鼠标检测 Hook
 */
export function useControlsMouseDetection(elementRef: Ref<HTMLElement | null>) {
  const { controls } = usePlayerContext()
  const token = Symbol('controls-hover')

  const { isOutside } = useMouseInElement(elementRef)

  const setHovered = (hovered: boolean) => {
    if (hovered) {
      if (controls.enterHover)
        controls.enterHover(token)
      else
        controls.setHovering(true)
      return
    }
    if (controls.leaveHover)
      controls.leaveHover(token)
    else
      controls.setHovering(false)
  }

  watch(isOutside, (outside, _, onCleanup) => {
    if (!outside) {
      setHovered(true)

      onCleanup(() => {
        setHovered(false)
      })
    }
  })

  onUnmounted(() => {
    setHovered(false)
  })

  return {
    isOutside,
  }
}
