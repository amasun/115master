<template>
  <section v-if="canFetchComments" ref="sectionRef" class="flex flex-col gap-3">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="flex items-center gap-2">
        <h2 class="text-base-content text-base font-semibold">
          站外热评
        </h2>
        <span
          v-if="!loading && bundle"
          class="text-base-content/55 text-xs tabular-nums"
        >
          ({{ bundle.items.length }})
        </span>
      </div>

      <div class="flex flex-wrap items-center gap-1.5">
        <div class="bg-base-200/70 border-base-content/8 inline-flex items-center rounded-full border p-0.5 text-xs">
          <button
            v-for="option in SORT_OPTIONS"
            :key="option.value"
            type="button"
            class="rounded-full px-2.5 py-1 transition-colors"
            :class="sortBy === option.value
              ? 'bg-primary text-primary-content font-medium'
              : 'text-base-content/70 hover:text-base-content'"
            @click="sortBy = option.value"
          >
            {{ option.label }}
          </button>
        </div>

        <Button
          variant="ghost"
          size="xs"
          class="gap-1 rounded-full px-2.5 text-xs"
          :disabled="loading"
          @click="loadComments(true)"
        >
          <Icon :name="I.RESTART" class="text-sm" :class="{ 'animate-spin': loading }" />
          <span>{{ loading ? '拉取中' : '刷新' }}</span>
        </Button>
      </div>
    </div>

    <!-- 来源状态筛选栏 -->
    <div v-if="bundle && bundle.sources.length > 0" class="flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        class="rounded-full border px-2.5 py-1 text-xs transition-colors"
        :class="activeSource === 'ALL'
          ? 'bg-primary/15 border-primary/40 text-primary font-medium'
          : 'bg-base-200/60 border-base-content/10 text-base-content/75 hover:text-base-content'"
        @click="activeSource = 'ALL'"
      >
        全部 ({{ bundle.items.length }})
      </button>

      <template v-for="sourceStatus in bundle.sources" :key="sourceStatus.source">
        <button
          v-if="sourceStatus.status === 'ok'"
          type="button"
          class="rounded-full border px-2.5 py-1 text-xs transition-colors"
          :class="activeSource === sourceStatus.source
            ? 'bg-primary/15 border-primary/40 text-primary font-medium'
            : 'bg-base-200/60 border-base-content/10 text-base-content/75 hover:text-base-content'"
          @click="activeSource = sourceStatus.source"
        >
          {{ sourceStatus.source }} ({{ sourceStatus.count }})
        </button>

        <span
          v-else
          class="bg-base-200/40 border-base-content/8 text-base-content/45 rounded-full border px-2.5 py-1 text-xs"
          :title="sourceStatus.error || (sourceStatus.status === 'unreachable' ? '站点暂不可达或触发验证' : '暂无评论')"
        >
          {{ sourceStatus.source }} · {{ sourceStatus.status === 'unreachable' ? '不可达' : '无评论' }}
        </span>
      </template>
    </div>

    <!-- 加载骨架 -->
    <div v-if="loading" class="grid grid-cols-1 gap-3 md:grid-cols-2">
      <div
        v-for="n in 4"
        :key="n"
        class="bg-base-200/55 border-base-content/8 flex flex-col gap-2.5 rounded-2xl border p-4"
      >
        <div class="flex items-center justify-between">
          <div class="skeleton h-4 w-28 rounded" />
          <div class="skeleton h-4 w-16 rounded" />
        </div>
        <div class="skeleton h-3.5 w-full rounded" />
        <div class="skeleton h-3.5 w-4/5 rounded" />
      </div>
    </div>

    <!-- 评论列表 -->
    <template v-else-if="visibleComments.length > 0">
      <div class="grid grid-cols-1 gap-3 md:grid-cols-2">
        <article
          v-for="item in visibleComments"
          :key="item.id"
          class="bg-base-200/55 border-base-content/8 flex flex-col justify-between gap-2.5 rounded-2xl border p-4"
        >
          <div class="flex flex-col gap-2">
            <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div class="flex min-w-0 items-center gap-2">
                <span class="bg-primary/12 text-primary shrink-0 rounded-md px-1.5 py-0.5 font-medium">
                  {{ item.source }}
                </span>
                <span v-if="item.author" class="text-base-content/80 truncate font-medium">
                  {{ item.author }}
                </span>
                <span v-if="item.rating" class="inline-flex shrink-0 items-center gap-0.5 text-amber-400">
                  <Icon :name="I.STAR_FILL" class="text-xs" />
                  <span class="font-mono font-medium">{{ item.rating.toFixed(1) }}</span>
                </span>
              </div>

              <div class="text-base-content/50 flex shrink-0 items-center gap-2">
                <span v-if="item.likes" class="inline-flex items-center gap-0.5 tabular-nums">
                  <Icon :name="I.HEART" class="text-xs" />
                  {{ item.likes }}
                </span>
                <span v-if="item.date" class="tabular-nums">{{ item.date }}</span>
                <a
                  v-if="item.sourceUrl"
                  :href="item.sourceUrl"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="hover:text-primary transition-colors"
                  title="查看原站评论"
                  aria-label="查看原站评论"
                >
                  <Icon :name="I.EXPORT" class="text-xs" />
                </a>
              </div>
            </div>

            <h3 v-if="item.title" class="text-base-content text-sm font-semibold">
              {{ item.title }}
            </h3>

            <p
              class="text-base-content/85 text-xs leading-relaxed whitespace-pre-line"
              :class="{ 'line-clamp-4': !expandedIds.has(item.id) }"
            >
              {{ item.content }}
            </p>
          </div>

          <button
            v-if="item.content.length > 140 || item.content.includes('\n')"
            type="button"
            class="text-primary self-start text-xs font-medium hover:underline"
            @click="toggleExpand(item.id)"
          >
            {{ expandedIds.has(item.id) ? '收起全文' : '展开全文' }}
          </button>
        </article>
      </div>

      <div v-if="filteredComments.length > visibleLimit" class="flex justify-center pt-1">
        <Button
          variant="ghost"
          size="sm"
          class="rounded-full px-5 text-xs"
          @click="visibleLimit += 8"
        >
          展开更多评论（剩余 {{ filteredComments.length - visibleLimit }} 条）
        </Button>
      </div>
    </template>

    <!-- 空态 / 不可达态 -->
    <div
      v-else-if="bundle"
      class="bg-base-200/45 border-base-content/8 flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-xs"
    >
      <span class="text-base-content/60">
        {{ emptyHintText }}
      </span>
      <Button
        variant="ghost"
        size="xs"
        class="rounded-full"
        @click="loadComments(true)"
      >
        重试拉取
      </Button>
    </div>
  </section>
</template>

<script setup lang="ts">
import type {
  LibraryEntry,
  MediaCommentsBundle,
  MediaCommentSortBy,
  MediaCommentSource,
} from '@/utils/mediaIndex'
import { Button } from '@115master/ui'
import { useIntersectionObserver } from '@vueuse/core'
import { computed, onUnmounted, reactive, ref, shallowRef, watch } from 'vue'
import { I, Icon } from '@/icons'
import { fetchMediaComments, mergeAndSortComments } from '@/utils/mediaIndex'

const props = defineProps<{
  entry: LibraryEntry
}>()

const SORT_OPTIONS: Array<{ value: MediaCommentSortBy, label: string }> = [
  { value: 'smart', label: '综合' },
  { value: 'likes', label: '高赞' },
  { value: 'date', label: '最新' },
]

const sectionRef = ref<HTMLElement>()
const hasEnteredViewport = shallowRef(typeof IntersectionObserver === 'undefined')
const loading = shallowRef(false)
const bundle = shallowRef<MediaCommentsBundle | null>(null)
const sortBy = shallowRef<MediaCommentSortBy>('smart')
const activeSource = shallowRef<'ALL' | MediaCommentSource>('ALL')
const visibleLimit = shallowRef(8)
const expandedIds = reactive(new Set<string>())
let requestSeq = 0
let activeController: AbortController | null = null

const canFetchComments = computed(() => {
  if (props.entry.kind === 'jav')
    return Boolean(props.entry.externalId || props.entry.meta?.externalId)
  if (props.entry.kind === 'movie' || props.entry.kind === 'tv')
    return Boolean(props.entry.meta?.title || props.entry.meta?.originalTitle)
  return false
})

const filteredComments = computed(() => {
  const list = bundle.value?.items ?? []
  const bySource = activeSource.value === 'ALL'
    ? list
    : list.filter(item => item.source === activeSource.value)
  return mergeAndSortComments(bySource, sortBy.value)
})

const visibleComments = computed(() => {
  return filteredComments.value.slice(0, visibleLimit.value)
})

const emptyHintText = computed(() => {
  const sources = bundle.value?.sources ?? []
  if (sources.length === 0)
    return '当前作品暂未匹配到可拉取评论的资源站点。'
  const unreachableCount = sources.filter(item => item.status === 'unreachable').length
  if (unreachableCount === sources.length)
    return '已尝试的站点当前均不可达或触发了安全验证，可稍后重试。'
  return '各可达资源站点暂无该作品评论。'
})

function toggleExpand(id: string) {
  if (expandedIds.has(id))
    expandedIds.delete(id)
  else
    expandedIds.add(id)
}

const { stop: stopObserving } = useIntersectionObserver(
  sectionRef,
  (entries) => {
    if (!entries.some(item => item.isIntersecting))
      return
    hasEnteredViewport.value = true
    stopObserving()
  },
  { rootMargin: '320px 0px' },
)

async function loadComments(forceRefresh = false) {
  activeController?.abort()
  activeController = null
  if (!canFetchComments.value) {
    bundle.value = null
    return
  }
  const controller = new AbortController()
  activeController = controller
  const currentSeq = ++requestSeq
  loading.value = true
  try {
    const result = await fetchMediaComments(props.entry, {
      forceRefresh,
      signal: controller.signal,
    })
    if (currentSeq !== requestSeq || controller.signal.aborted)
      return
    bundle.value = result
  }
  finally {
    if (currentSeq === requestSeq) {
      loading.value = false
      if (activeController === controller)
        activeController = null
    }
  }
}

watch(
  () => [props.entry.mediaKey, props.entry.kind, props.entry.externalId, props.entry.meta?.detailUrl],
  () => {
    activeController?.abort()
    activeController = null
    activeSource.value = 'ALL'
    visibleLimit.value = 8
    expandedIds.clear()
    bundle.value = null
    if (hasEnteredViewport.value)
      void loadComments(false)
  },
  { immediate: true },
)

watch(hasEnteredViewport, (visible) => {
  if (visible && !bundle.value && !loading.value)
    void loadComments(false)
})

onUnmounted(() => {
  stopObserving()
  activeController?.abort()
  activeController = null
})
</script>
