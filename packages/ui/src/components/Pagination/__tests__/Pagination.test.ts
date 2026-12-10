// @vitest-environment jsdom

import type { PaginationLabels } from '../Pagination'
import { afterEach, describe, expect, it } from 'vitest'
import { createApp, h } from 'vue'
import { Pagination } from '../Pagination'

const apps: ReturnType<typeof createApp>[] = []

const labels: PaginationLabels = {
  previousPage: 'Previous page',
  nextPage: 'Next page',
  jumpToPage: 'Jump to page',
  pageSize: 'Items per page',
  pageSizeUnit: 'items',
}

function mount(surface: 'plain' | 'floating' = 'plain', embedded = false) {
  const host = document.createElement('div')
  const app = createApp({
    setup: () => () => h(Pagination, {
      surface,
      embedded,
      currentPage: 1,
      currentPageSize: 30,
      total: 90,
      showSizeChanger: false,
      labels,
      onCurrentPageChange: () => {},
      onPageSizeChange: () => {},
    }),
  })
  app.mount(host)
  apps.push(app)
  return host
}

afterEach(() => {
  apps.splice(0).forEach(app => app.unmount())
})

describe('pagination surface', () => {
  it('keeps the plain surface free of glass', () => {
    const root = mount().firstElementChild!
    const current = root.querySelector('[aria-current="page"]')

    expect(root.classList).toContain('ui-pill')
    expect(root.classList).toContain('ui-pill-md')
    expect(root.classList).not.toContain('ui-glass-floating')
    expect(current?.classList).toContain('btn-soft')
  })

  it('owns one floating glass surface and uses an inset selection lens', () => {
    const root = mount('floating').firstElementChild!
    const buttons = [...root.querySelectorAll('button')]
    const current = root.querySelector('[aria-current="page"]')

    expect(root.classList).toContain('ui-pill')
    expect(root.classList).toContain('ui-glass-floating')
    expect(buttons).toHaveLength(7)
    expect(current?.classList).toContain('ui-glass-inset')
    expect(buttons.filter(button => button !== current).every(button => button.classList.contains('btn-ghost'))).toBe(true)
    expect(root.querySelector('button.ui-glass-surface')).toBeNull()
    expect(root.querySelector('button.ui-glass-floating')).toBeNull()
    expect(root.querySelector('.btn-active')).toBeNull()
  })

  it('keeps the floating selection lens while embedded in another Glass surface', () => {
    const root = mount('floating', true).firstElementChild!

    expect(root.classList).not.toContain('ui-glass-floating')
    expect(root.querySelector('[aria-current="page"]')?.classList).toContain('ui-glass-inset')
  })

  it('renders a quick-jump page selector when showQuickJumper is enabled', () => {
    const host = document.createElement('div')
    const changed: number[] = []
    const app = createApp({
      setup: () => () => h(Pagination, {
        currentPage: 1,
        currentPageSize: 30,
        total: 90,
        showSizeChanger: false,
        showQuickJumper: true,
        labels,
        onCurrentPageChange: page => changed.push(page),
        onPageSizeChange: () => {},
      }),
    })
    app.mount(host)
    apps.push(app)

    const select = host.querySelector<HTMLSelectElement>('select[aria-label="Jump to page"]')
    expect(select).not.toBeNull()
    expect(select?.options).toHaveLength(3)
    select!.value = '3'
    select!.dispatchEvent(new Event('change'))
    expect(changed).toEqual([3])
  })

  it('expands visible page numbers up to 15 slots and compacts down to 7 slots', () => {
    const mountWithSlots = (currentPage: number, maxVisiblePages: number) => {
      const host = document.createElement('div')
      const app = createApp({
        setup: () => () => h(Pagination, {
          currentPage,
          currentPageSize: 10,
          total: 1000,
          showSizeChanger: false,
          maxVisiblePages,
          labels,
          onCurrentPageChange: () => {},
          onPageSizeChange: () => {},
        }),
      })
      app.mount(host)
      apps.push(app)
      return [...host.querySelectorAll('.hidden button')]
        .map(btn => btn.textContent?.trim())
        .filter(text => text && text !== '«' && text !== '»')
    }

    expect(mountWithSlots(1, 15)).toEqual([
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
      '7',
      '8',
      '9',
      '10',
      '11',
      '12',
      '13',
      '100',
    ])

    expect(mountWithSlots(50, 15)).toEqual([
      '1',
      '45',
      '46',
      '47',
      '48',
      '49',
      '50',
      '51',
      '52',
      '53',
      '54',
      '55',
      '100',
    ])

    expect(mountWithSlots(50, 7)).toEqual([
      '1',
      '49',
      '50',
      '51',
      '100',
    ])
  })
})
