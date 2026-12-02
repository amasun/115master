export const PAGE_SIZE_OPTIONS = [20, 50, 100, 200] as const
export const DEFAULT_DUP_PAGE_SIZE = 20
export const DEFAULT_JUNK_PAGE_SIZE = 50

export function normalizePageSize(value: unknown, fallback: number): number {
  const num = typeof value === 'number' ? value : Number(value)
  if (PAGE_SIZE_OPTIONS.includes(num as (typeof PAGE_SIZE_OPTIONS)[number]))
    return num
  return fallback
}

export function buildPaginationItems(current: number, total: number): Array<number | 'ellipsis'> {
  if (total <= 7)
    return Array.from({ length: total }, (_, index) => index + 1)

  const items: Array<number | 'ellipsis'> = [1]
  const start = Math.max(2, current - 1)
  const end = Math.min(total - 1, current + 1)

  if (start > 2)
    items.push('ellipsis')
  for (let page = start; page <= end; page += 1)
    items.push(page)
  if (end < total - 1)
    items.push('ellipsis')

  items.push(total)
  return items
}
