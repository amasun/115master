import type { AutoTagCategory, AutoTagFacetCount, AutoTagId } from './autoTags'
import type { QualityGradeFilter } from './videoQuality'
import type {
  IndexedVideo,
  IndexedVideoLabel,
  IndexProgress,
  VideoIndexSnapshot,
} from '@/utils/superSearch'
import type { CustomScrapeMode } from '@/utils/userSettings'

export type {
  AutoTagCategory,
  AutoTagFacetCount,
  AutoTagId,
  IndexedVideo,
  IndexedVideoLabel,
  IndexProgress,
  VideoIndexSnapshot,
}

export type MediaKind = 'jav' | 'movie' | 'tv' | 'collection' | 'unknown'

export type ManualCollectionScope = 'jav' | 'cinema'

export type UncensoredKind = 'ltx' | 'lada' | 'native' | 'cracked'

export type LibraryRecentDays = 7 | 30

export interface ManualCollection {
  id: string
  title: string
  scope: ManualCollectionScope
  sectionId?: string
  fids: string[]
  coverUrl?: string
  coverReferer?: string
  overview?: string
  genres?: string[]
  actors?: string[]
  createdAt: number
  updatedAt: number
}

export interface MediaPlaylistItem {
  mediaKey: string
  /** 冗余记录源文件 fid，用于作品刮削/改绑番号导致 mediaKey 变化后自动回退定位 */
  fids?: string[]
  addedAt: number
}

export interface MediaPlaylist {
  id: string
  name: string
  description?: string
  /** 是否置顶到左侧主栏目区（与物理栏目并列展示） */
  pinnedToSider?: boolean
  items: MediaPlaylistItem[]
  createdAt: number
  updatedAt: number
}

export interface CollectionCustomMeta {
  cid: string
  title?: string
  overview?: string
  genres?: string[]
  actors?: string[]
  updatedAt: number
}

export type LibraryView = 'all' | 'cinema' | 'starred' | 'marked' | 'history' | `section:${string}` | `playlist:${string}`

export type LibrarySortBy = 'mtime' | 'releaseDate' | 'rating' | 'duration' | 'size' | 'title' | 'playlistOrder' | 'watchedAt' | 'quality'

export type LibraryScrapeFilter = 'all' | 'scraped' | 'unscraped'

export interface MediaCoverCandidate {
  url: string
  referer?: string
}

export interface MediaActor {
  name: string
  url?: string
  avatarUrl?: string
  avatarReferer?: string
  /** 性别：1 女演员，0 男演员 */
  sex?: 0 | 1
}

export interface MediaPreview {
  thumbnail?: string
  raw?: string
}

export interface UnifiedMediaMeta {
  mediaKey: string
  kind: MediaKind
  externalId: string
  title: string
  originalTitle?: string
  overview?: string
  coverUrl?: string
  coverReferer?: string
  coverFallbacks?: MediaCoverCandidate[]
  posterUrl?: string
  backdropUrl?: string
  previews?: MediaPreview[]
  releaseDate?: string
  year?: number
  countries?: string[]
  duration?: number
  rating?: number
  ratingCount?: number
  directors: string[]
  actors: MediaActor[]
  genres: string[]
  studio?: string
  publisher?: string
  source: string
  detailUrl?: string
  schemaVersion?: number
  updatedAt: number
}

export interface LibraryFileItem {
  fid: string
  cid: string
  pickCode: string
  sha1?: string
  name: string
  size: number
  duration: number
  mtime: number
  starred?: boolean
  labels?: IndexedVideoLabel[]
}

export interface LibraryEntry {
  mediaKey: string
  kind: MediaKind
  externalId?: string
  sectionId?: string
  collectionScope?: ManualCollectionScope
  customScrapeMode?: CustomScrapeMode
  meta: UnifiedMediaMeta | null
  files: LibraryFileItem[]
  latestMtime: number
  markerCount: number
  totalSize: number
  maxDuration: number
  starred: boolean
  isLtx?: boolean
  uncensoredKind?: UncensoredKind
  driveLabels: IndexedVideoLabel[]
}

export interface LibraryFilterState {
  view: LibraryView
  keyword: string
  actor?: string
  genre?: string
  director?: string
  publisher?: string
  year?: number
  driveLabel?: string
  autoTag?: AutoTagId
  scrapeStatus: LibraryScrapeFilter
  recentDays?: LibraryRecentDays
  onlyStarred: boolean
  onlyMarked: boolean
  onlyLtx?: boolean
  onlyUncensored?: boolean
  uncensoredKind?: UncensoredKind
  /** 画质等级多选筛选（仅库内存在画质评分时由 UI 暴露；空/undefined 表示不筛选） */
  qualityGrades?: QualityGradeFilter[]
  sortBy: LibrarySortBy
  sortAsc: boolean
}

export interface FacetCount {
  name: string
  count: number
}

export interface DriveLabelFacetCount {
  id: string
  name: string
  color?: string
  count: number
}

export interface ActorFacetStat extends FacetCount {
  key: string
  aliases: string[]
  scrapedCount: number
  markedCount: number
  totalSize: number
  latestMtime: number
  avatarUrl?: string
  /** 性别：1 女演员，0 男演员 */
  sex?: 0 | 1
}
