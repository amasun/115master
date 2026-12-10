import type {
  ComponentPublicInstance,
  ExtractPublicPropTypes,
  PropType,
} from 'vue'
import { computed, defineComponent, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Button } from '../Button/Button'
import { Pill } from '../Pill/Pill'

type VisiblePage = number | 'ellipsis'

export type PaginationSurface = 'plain' | 'floating'

export interface PaginationLabels {
  previousPage: string
  nextPage: string
  jumpToPage: string
  pageSize: string
  pageSizeUnit: string
}

const options = [30, 50, 100, 300, 500, 1000] as const

const surfaces: Record<PaginationSurface, 'plain' | 'glass-floating'> = {
  plain: 'plain',
  floating: 'glass-floating',
}

const props = {
  surface: {
    type: String as PropType<PaginationSurface>,
    default: 'plain',
  },
  embedded: {
    type: Boolean,
    default: false,
  },
  currentPage: {
    type: Number,
    required: true,
  },
  currentPageSize: {
    type: Number,
    required: true,
  },
  total: {
    type: Number,
    required: true,
  },
  pageSizeOptions: {
    type: Array as PropType<readonly number[]>,
    default: () => options,
  },
  showSizeChanger: {
    type: Boolean,
    default: true,
  },
  showQuickJumper: {
    type: Boolean,
    default: false,
  },
  maxVisiblePages: {
    type: Number,
    default: undefined,
  },
  labels: {
    type: Object as PropType<PaginationLabels>,
    required: true,
  },
  onPageSizeChange: {
    type: Function as PropType<(size: number) => void>,
    required: true,
  },
  onCurrentPageChange: {
    type: Function as PropType<(page: number) => void>,
    required: true,
  },
} as const

export type PaginationProps = ExtractPublicPropTypes<typeof props>

function range(start: number, end: number) {
  return Array.from({ length: end - start + 1 }, (_, index) => start + index)
}

function normalizePageSlots(maxSlots: number): number {
  const clamped = Math.min(15, Math.max(7, Math.floor(maxSlots)))
  return clamped % 2 === 1 ? clamped : clamped - 1
}

function computeAdaptivePageSlots(
  containerWidth: number,
  options: { showSizeChanger: boolean, showQuickJumper: boolean },
): number {
  if (!Number.isFinite(containerWidth) || containerWidth <= 0)
    return 7
  const reserved = 128 + (options.showSizeChanger ? 128 : 0) + (options.showQuickJumper ? 112 : 0)
  const raw = Math.floor((containerWidth - reserved) / 48)
  return normalizePageSlots(raw)
}

function buildVisiblePages(
  currentPage: number,
  totalPages: number,
  maxSlots: number,
): VisiblePage[] {
  const slots = normalizePageSlots(maxSlots)
  if (totalPages <= slots)
    return range(1, totalPages)

  const sideCount = Math.floor((slots - 5) / 2)
  const edgeCount = slots - 2

  if (currentPage <= sideCount + 3)
    return [...range(1, edgeCount), 'ellipsis', totalPages]

  if (currentPage >= totalPages - (sideCount + 2))
    return [1, 'ellipsis', ...range(totalPages - edgeCount + 1, totalPages)]

  return [
    1,
    'ellipsis',
    ...range(currentPage - sideCount, currentPage + sideCount),
    'ellipsis',
    totalPages,
  ]
}

/**
 * An application-agnostic controlled pagination navigator. Callers own the
 * current state, localized labels and state-changing callbacks.
 */
export const Pagination = defineComponent({
  name: 'Pagination',

  props,

  setup(props) {
    const jump = ref('')
    const rootRef = ref<ComponentPublicInstance | HTMLElement | null>(null)
    const containerWidth = ref<number>(typeof window !== 'undefined' ? window.innerWidth : 0)
    let resizeObserver: ResizeObserver | undefined

    function updateViewportFallbackWidth() {
      if (typeof window !== 'undefined')
        containerWidth.value = window.innerWidth
    }

    onMounted(() => {
      const rootValue = rootRef.value
      const el = rootValue instanceof HTMLElement
        ? rootValue
        : (rootValue?.$el as HTMLElement | undefined)
      const target = el?.parentElement

      if (target && typeof ResizeObserver !== 'undefined') {
        if (target.clientWidth > 0)
          containerWidth.value = target.clientWidth
        resizeObserver = new ResizeObserver((entries) => {
          const width = entries[0]?.contentRect.width || target.clientWidth
          if (width > 0)
            containerWidth.value = width
        })
        resizeObserver.observe(target)
      }
      else if (typeof window !== 'undefined') {
        window.addEventListener('resize', updateViewportFallbackWidth)
      }
    })

    onBeforeUnmount(() => {
      resizeObserver?.disconnect()
      if (typeof window !== 'undefined')
        window.removeEventListener('resize', updateViewportFallbackWidth)
    })

    watch(() => props.currentPage, () => {
      jump.value = ''
    })

    const count = computed(() => props.currentPageSize > 0
      ? Math.max(1, Math.ceil(Math.max(0, props.total) / props.currentPageSize))
      : 1)
    const first = computed(() => props.currentPage <= 1)
    const last = computed(() => props.currentPage >= count.value)
    const maxSlots = computed(() => (
      props.maxVisiblePages !== undefined
        ? normalizePageSlots(props.maxVisiblePages)
        : computeAdaptivePageSlots(containerWidth.value, {
            showSizeChanger: props.showSizeChanger,
            showQuickJumper: props.showQuickJumper && count.value > 1,
          })
    ))
    const pages = computed<VisiblePage[]>(() =>
      buildVisiblePages(props.currentPage, count.value, maxSlots.value),
    )

    function changeSize(event: Event) {
      props.onPageSizeChange(Number((event.target as HTMLSelectElement).value))
    }

    function changePage(event: Event) {
      const page = Number((event.target as HTMLSelectElement).value)
      if (page >= 1 && page <= count.value && page !== props.currentPage)
        props.onCurrentPageChange(page)
    }

    function input(event: Event) {
      jump.value = (event.target as HTMLInputElement).value.replace(/\D/g, '')
    }

    function submit() {
      const page = Number(jump.value)

      if (page < 1 || page > count.value || page === props.currentPage) {
        jump.value = ''
        return
      }

      props.onCurrentPageChange(page)
      jump.value = ''
    }

    function keydown(event: KeyboardEvent) {
      if (event.key === 'Enter')
        submit()
    }

    return () => {
      const labels = {
        previousPage: props.labels.previousPage.trim(),
        nextPage: props.labels.nextPage.trim(),
        jumpToPage: props.labels.jumpToPage.trim(),
        pageSize: props.labels.pageSize.trim(),
        pageSizeUnit: props.labels.pageSizeUnit.trim(),
      }

      if (!labels.previousPage || !labels.nextPage || !labels.jumpToPage)
        throw new Error('Pagination requires non-empty navigation labels.')
      if (props.showSizeChanger && !labels.pageSize)
        throw new Error('Pagination requires pageSize label when showSizeChanger is enabled.')

      const jumpInput = (mobile = false) => (
        <input
          type="text"
          inputmode="numeric"
          pattern="[0-9]*"
          class={[
            'input input-ghost input-md',
            'text-base-content/70 focus:bg-base-content/10 focus:text-base-content/80',
            'rounded-full px-2 text-center text-sm focus:outline-none',
            mobile ? 'w-24' : 'w-14 px-1',
          ]}
          aria-label={labels.jumpToPage}
          placeholder={mobile ? `${props.currentPage}/${count.value}` : '…'}
          value={jump.value}
          onInput={input}
          onKeydown={keydown}
        />
      )

      return (
        <Pill
          ref={rootRef}
          as="div"
          variant={props.embedded ? 'plain' : surfaces[props.surface]}
          size="md"
          class="h-auto max-w-full items-center px-3 py-1.5"
          data-ui-pagination=""
        >
          <div class="drop-shadow-base-200/50 flex items-center gap-1 drop-shadow-sm md:hidden">
            <Button
              variant="ghost"
              size="md"
              shape="circle"
              class="text-lg"
              disabled={first.value}
              aria-label={labels.previousPage}
              onClick={() => props.onCurrentPageChange(props.currentPage - 1)}
            >
              «
            </Button>

            {jumpInput(true)}

            <Button
              variant="ghost"
              size="md"
              shape="circle"
              class="text-lg"
              disabled={last.value}
              aria-label={labels.nextPage}
              onClick={() => props.onCurrentPageChange(props.currentPage + 1)}
            >
              »
            </Button>
          </div>

          <div class="drop-shadow-base-200/50 hidden items-center gap-1 drop-shadow-sm md:flex">
            <Button
              variant="ghost"
              size="md"
              shape="circle"
              class="text-lg"
              disabled={first.value}
              aria-label={labels.previousPage}
              onClick={() => props.onCurrentPageChange(props.currentPage - 1)}
            >
              «
            </Button>

            {pages.value.map((page, index) => {
              if (page === 'ellipsis') {
                const lastEllipsis = pages.value.lastIndexOf('ellipsis') === index

                return lastEllipsis
                  ? jumpInput()
                  : (
                      <span class="flex size-12 items-center justify-center" aria-hidden="true">
                        …
                      </span>
                    )
              }

              const active = page === props.currentPage

              return (
                <Button
                  variant={active
                    ? props.surface === 'floating' ? 'glass-inset' : 'soft'
                    : 'ghost'}
                  size="md"
                  shape="circle"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => props.onCurrentPageChange(page)}
                >
                  {page}
                </Button>
              )
            })}

            <Button
              variant="ghost"
              size="md"
              shape="circle"
              class="text-lg"
              disabled={last.value}
              aria-label={labels.nextPage}
              onClick={() => props.onCurrentPageChange(props.currentPage + 1)}
            >
              »
            </Button>
          </div>

          {props.showSizeChanger && (
            <div class="ml-4 hidden items-center gap-2 md:flex">
              <select
                class="select select-ghost select-sm text-base-content/80 cursor-pointer rounded-xl focus:outline-none"
                aria-label={labels.pageSize}
                value={props.currentPageSize}
                onChange={changeSize}
              >
                {props.pageSizeOptions.map(size => (
                  <option key={size} value={size}>
                    {size}
                    {labels.pageSizeUnit && ` ${labels.pageSizeUnit}`}
                  </option>
                ))}
              </select>
            </div>
          )}

          {props.showQuickJumper && count.value > 1 && (
            <div class="ml-2 hidden items-center gap-1 md:flex">
              {count.value <= 500
                ? (
                    <select
                      class="select select-ghost select-sm text-base-content/80 cursor-pointer rounded-xl tabular-nums focus:outline-none"
                      aria-label={labels.jumpToPage}
                      value={props.currentPage}
                      onChange={changePage}
                    >
                      {range(1, count.value).map(page => (
                        <option key={page} value={page}>
                          {`${page} / ${count.value}`}
                        </option>
                      ))}
                    </select>
                  )
                : jumpInput(true)}
            </div>
          )}
        </Pill>
      )
    }
  },
})
