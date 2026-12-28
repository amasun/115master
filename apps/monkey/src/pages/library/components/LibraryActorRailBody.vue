<template>
  <div class="flex min-h-0 flex-1 flex-col">
    <!-- 顶部搜索与分段切换 -->
    <div class="shrink-0 border-b border-white/[0.06] px-3 pt-3.5 pb-2.5">
      <div class="flex items-center gap-1.5">
        <div class="relative min-w-0 flex-1">
          <Icon
            :name="I.SEARCH"
            class="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-xs text-[#71717A]"
          />
          <input
            v-model="keyword"
            type="text"
            placeholder="搜演员"
            aria-label="搜演员"
            class="h-8 w-full rounded-lg border border-white/[0.08] bg-white/[0.04] pr-7 pl-7 text-xs text-[#F4F4F5] placeholder-[#71717A] transition-colors outline-none focus:border-[#B6F508]/50 focus:bg-white/[0.06]"
          >
          <button
            v-if="keyword"
            type="button"
            aria-label="清空搜索"
            class="absolute top-1/2 right-1.5 flex size-5 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full text-[#71717A] hover:bg-white/10 hover:text-[#F4F4F5]"
            @click="keyword = ''"
          >
            <Icon :name="I.CLOSE" class="text-[11px]" />
          </button>
        </div>
        <button
          type="button"
          aria-label="收起演员列表"
          title="收起演员列表"
          class="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[#71717A] transition-colors hover:bg-white/[0.06] hover:text-[#F4F4F5]"
          @click="store.setActorRailOpen(false)"
        >
          <Icon :name="I.CLOSE" class="text-sm" />
        </button>
      </div>

      <div class="mt-2 flex items-center gap-1 rounded-lg bg-white/[0.04] p-0.5 text-[11px]">
        <button
          type="button"
          class="flex-1 cursor-pointer rounded-md py-1 font-medium transition-colors"
          :class="scopeTab === 'all'
            ? 'bg-white/[0.1] text-[#F4F4F5]'
            : 'text-[#A1A1AA] hover:text-[#F4F4F5]'"
          @click="scopeTab = 'all'"
        >
          全部 ({{ baseActors.length }})
        </button>
        <button
          type="button"
          class="flex-1 cursor-pointer rounded-md py-1 font-medium transition-colors"
          :class="scopeTab === 'favorite'
            ? 'bg-white/[0.1] text-[#F4F4F5]'
            : 'text-[#A1A1AA] hover:text-[#F4F4F5]'"
          @click="scopeTab = 'favorite'"
        >
          收藏 ({{ favoriteCount }})
        </button>
      </div>
    </div>

    <!-- 纵向滚动演员列表 -->
    <div
      ref="scrollContainerRef"
      class="min-h-0 flex-1 overflow-y-auto px-2 py-2"
      @scroll.passive="handleScroll"
    >
      <div
        v-if="filteredActors.length === 0"
        class="flex h-32 items-center justify-center px-3 text-center text-xs text-[#71717A]"
      >
        {{ keyword.trim() ? '没有匹配的演员' : (scopeTab === 'favorite' ? '暂无收藏演员' : '暂无演员数据') }}
      </div>
      <ul v-else class="flex flex-col gap-0.5">
        <li
          v-for="actor in visibleActors"
          :key="actor.key"
        >
          <button
            type="button"
            :title="`${actor.name}（${actor.count} 部）`"
            class="flex h-10 w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2 text-left text-xs transition-colors"
            :class="isActorSelected(actor)
              ? 'bg-[#18181B] font-semibold text-[#F4F4F5] ring-1 ring-[#B6F508]/40'
              : 'text-[#D4D4D8] hover:bg-white/[0.05] hover:text-[#F4F4F5]'"
            @click="handleSelectActor(actor)"
          >
            <span class="flex min-w-0 flex-1 items-center gap-2.5">
              <span class="relative size-7 shrink-0 overflow-hidden rounded-full bg-white/[0.08]">
                <img
                  v-if="getActorAvatar(actor)"
                  :src="getActorAvatar(actor)"
                  :alt="actor.name"
                  loading="lazy"
                  decoding="async"
                  draggable="false"
                  referrerpolicy="no-referrer"
                  class="size-full object-cover object-top"
                  @error="markAvatarFailed(actor, getActorAvatar(actor))"
                >
                <span
                  v-else
                  class="flex size-full items-center justify-center text-[#71717A]"
                >
                  <Icon :name="I.PEOPLE" class="text-sm" />
                </span>
              </span>
              <span class="min-w-0 truncate">{{ actor.name }}</span>
              <Icon
                v-if="store.isActorFavorite(actor.key)"
                :name="I.HEART"
                filled
                class="shrink-0 text-[11px] text-rose-400"
              />
            </span>
            <span
              class="shrink-0 text-[11px] tabular-nums"
              :class="isActorSelected(actor) ? 'text-[#B6F508]' : 'text-[#71717A]'"
            >
              {{ actor.count }}
            </span>
          </button>
        </li>
      </ul>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { ActorFacetStat } from '@/utils/mediaIndex'
import { computed, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { I, Icon } from '@/icons'
import { useMediaLibraryStore } from '@/store/mediaLibrary'
import { normalizeActressName } from '@/utils/actressNameMatcher'

const props = defineProps<{
  mobile?: boolean
}>()

const RENDER_CHUNK_SIZE = 80

const store = useMediaLibraryStore()
const route = useRoute()
const router = useRouter()

const keyword = shallowRef('')
const scopeTab = shallowRef<'all' | 'favorite'>('all')
const renderLimit = shallowRef(RENDER_CHUNK_SIZE)
const scrollContainerRef = shallowRef<HTMLElement | null>(null)
const failedAvatarUrls = ref<Set<string>>(new Set())

const baseActors = computed(() =>
  store.libraryIndex.actorStats
    .filter(actor => !store.isActorHidden(actor.key))
    .slice()
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-Hans-CN')),
)

const favoriteCount = computed(() =>
  baseActors.value.filter(actor => store.isActorFavorite(actor.key)).length,
)

const filteredActors = computed(() => {
  const list = scopeTab.value === 'favorite'
    ? baseActors.value.filter(actor => store.isActorFavorite(actor.key))
    : baseActors.value

  const q = keyword.value.trim().toLowerCase()
  if (!q)
    return list
  const normQ = normalizeActressName(q)

  return list.filter((actor) => {
    if (actor.name.toLowerCase().includes(q))
      return true
    if (normQ && normalizeActressName(actor.name).includes(normQ))
      return true
    return actor.aliases.some((alias) => {
      if (alias.toLowerCase().includes(q))
        return true
      return Boolean(normQ && normalizeActressName(alias).includes(normQ))
    })
  })
})

const visibleActors = computed(() =>
  filteredActors.value.slice(0, renderLimit.value),
)

watch([keyword, scopeTab], () => {
  renderLimit.value = RENDER_CHUNK_SIZE
  if (scrollContainerRef.value)
    scrollContainerRef.value.scrollTop = 0
})

function handleScroll(event: Event) {
  const el = event.target as HTMLElement | null
  if (!el)
    return
  if (renderLimit.value >= filteredActors.value.length)
    return
  if (el.scrollTop + el.clientHeight >= el.scrollHeight - 120) {
    renderLimit.value += RENDER_CHUNK_SIZE
  }
}

function getActorAvatar(actor: ActorFacetStat): string {
  const candidates = store.getActorAvatarCandidates(actor)
  return candidates.find(url => !failedAvatarUrls.value.has(url)) ?? ''
}

function markAvatarFailed(actor: ActorFacetStat, url: string) {
  if (!url)
    return
  const nextFailed = new Set(failedAvatarUrls.value)
  nextFailed.add(url)
  failedAvatarUrls.value = nextFailed

  const hasNextCandidate = store.getActorAvatarCandidates(actor).some(candidate => !nextFailed.has(candidate))
  if (!hasNextCandidate)
    void store.proxyFailedActorAvatar(actor, url)
}

function isActorSelected(actor: ActorFacetStat): boolean {
  const active = store.filter.actor
  if (!active)
    return false
  if (active === actor.name)
    return true
  return normalizeActressName(active) === actor.key
}

function handleSelectActor(actor: ActorFacetStat) {
  const nextName = isActorSelected(actor) ? undefined : actor.name
  store.selectActor(nextName, { filterOnly: true })
  if (route.name !== 'library')
    void router.push({ name: 'library' })
  if (props.mobile)
    store.setActorRailOpen(false)
}
</script>
