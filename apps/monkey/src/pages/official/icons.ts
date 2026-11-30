import { getOfflineIcon, I } from '@/icons'

/** 新版页面控制条使用的 Phosphor 离线图标（常规 bold，开启态 fill）。 */
export const officialIcons = {
  eye: getOfflineIcon(I.PREVIEW_ON),
  eyeOff: getOfflineIcon(I.PREVIEW_OFF),
  close: getOfflineIcon(I.CLOSE),
  documentText: getOfflineIcon(I.DOCUMENT),
  documentTextActive: getOfflineIcon(I.DOCUMENT, true),
  person: getOfflineIcon(I.ACCOUNT),
  personActive: getOfflineIcon(I.ACCOUNT, true),
  settings: getOfflineIcon(I.SETTINGS),
  search: getOfflineIcon(I.SEARCH),
  rocket: getOfflineIcon(I.ROCKET_LAUNCH),
}

const SIDEBAR_LIBRARY_OUTER_PATH = 'M18.76 7.99C23.25 7.99 26.89 11.63 26.89 16.11C26.89 20.6 23.25 24.24 18.76 24.24C17.4 24.24 16.13 23.91 15 23.32C13.87 23.91 12.6 24.24 11.24 24.24C6.75 24.24 3.11 20.6 3.11 16.11C3.11 11.63 6.75 7.99 11.24 7.99C12.6 7.99 13.87 8.32 15 8.91C16.13 8.32 17.41 7.99 18.76 7.99Z'

/** 115 原生侧边栏「影视库」默认态 SVG（精简版，保留原轮廓与 #6F8396 描边）。 */
export const SIDEBAR_LIBRARY_ICON_NORMAL = `<svg viewBox="2.1 3.2 25.8 25.8" fill="none" stroke="#6F8396" stroke-width="2" stroke-linejoin="round" aria-hidden="true" class="w-6 h-6 min-[3008px]:w-10 min-[3008px]:h-10 mb-1 block group-hover:hidden"><path d="${SIDEBAR_LIBRARY_OUTER_PATH}"/><path d="M18.76 7.99C20.99 7.99 23.01 8.89 24.48 10.34C19.69 14.64 16.69 19.4 15.52 23.56C15.34 23.49 15.17 23.41 15 23.32C14.84 23.4 14.67 23.48 14.5 23.56C13.48 19.29 10.72 14.58 5.61 10.26C7.07 8.85 9.05 7.99 11.24 7.99C12.59 7.99 13.87 8.32 15 8.91C16.13 8.32 17.41 7.99 18.76 7.99Z"/><path d="M15 13.82v.04" stroke-linecap="round"/></svg>`

/** 115 原生侧边栏「影视库」悬浮态 SVG（精简版，保留原填充与 #2877F8 蓝/#FFD1D1 粉配色）。 */
export const SIDEBAR_LIBRARY_ICON_HOVER = `<svg viewBox="2.1 3.2 25.8 25.8" fill="none" aria-hidden="true" class="w-6 h-6 min-[3008px]:w-10 min-[3008px]:h-10 mb-1 opacity-100 hidden group-hover:block"><path d="M14.92 18.62C18.96 18.62 21.43 14.67 26.39 15.72C26.34 19.98 22.87 23.4 18.61 23.4C17.31 23.4 16.08 23.08 15 22.52C13.92 23.08 12.69 23.4 11.39 23.4C7.41 23.4 4.12 20.41 3.66 16.55C8.95 16.19 10.98 18.62 14.92 18.62Z" fill="#FFD1D1"/><path d="${SIDEBAR_LIBRARY_OUTER_PATH}" stroke="#2877F8" stroke-width="2" stroke-linejoin="round"/><path d="M14.98 12.33C15.53 12.33 15.98 12.77 15.98 13.33V15.23L17.62 13.58C18.01 13.19 18.65 13.19 19.04 13.58C19.43 13.97 19.43 14.61 19.04 15L15.98 18.06V22.96C15.98 23.51 15.53 23.96 14.98 23.96C14.42 23.96 13.98 23.51 13.98 22.96V18.01L10.96 15C10.57 14.61 10.57 13.97 10.96 13.58C11.36 13.19 11.99 13.19 12.38 13.58L13.98 15.18V13.33C13.98 12.77 14.42 12.33 14.98 12.33Z" fill="#2877F8"/></svg>`
