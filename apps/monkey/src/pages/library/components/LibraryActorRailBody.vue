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
            :placeholder="searchPlaceholder"
            :aria-label="searchPlaceholder"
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

      <div
        role="tablist"
        aria-label="演员分类切换"
        class="mt-2 grid grid-cols-4 gap-0.5 rounded-lg bg-white/[0.04] p-0.5 text-[11px]"
      >
        <button
          v-for="tab in scopeTabs"
          :key="tab.value"
          type="button"
          role="tab"
          :aria-selected="scopeTab === tab.value"
          :title="`${tab.fullLabel} (${tab.count})`"
          class="cursor-pointer rounded-md py-1 font-medium transition-colors"
          :class="scopeTab === tab.value
            ? 'bg-white/[0.1] text-[#F4F4F5]'
            : 'text-[#A1A1AA] hover:text-[#F4F4F5]'"
          @click="scopeTab = tab.value"
        >
          {{ tab.label }}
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
        {{ emptyStateText }}
      </div>
      <ul v-else class="flex flex-col gap-0.5">
        <li
          v-for="actor in visibleActors"
          :key="actor.key"
        >
          <div
            :title="`${actor.name}（${actor.count} 部）`"
            class="group/actor-row flex h-10 w-full items-center gap-1 rounded-lg px-2 text-xs transition-colors"
            :class="isActorSelected(actor)
              ? 'bg-[#18181B] font-semibold text-[#F4F4F5] ring-1 ring-[#B6F508]/40'
              : 'text-[#D4D4D8] hover:bg-white/[0.05] hover:text-[#F4F4F5]'"
            @contextmenu.prevent="openActorMenu($event, actor)"
          >
            <button
              type="button"
              class="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left"
              @click="handleSelectActor(actor)"
            >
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
            </button>
            <button
              type="button"
              :aria-label="store.isActorFavorite(actor.key) ? '取消收藏' : '收藏演员'"
              :title="store.isActorFavorite(actor.key) ? '取消收藏' : '收藏演员'"
              class="flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md transition-all"
              :class="store.isActorFavorite(actor.key)
                ? 'text-rose-500 hover:bg-white/[0.08]'
                : 'text-rose-400/80 opacity-0 group-hover/actor-row:opacity-100 hover:bg-white/[0.08] hover:text-rose-500 focus-visible:opacity-100 max-sm:opacity-70'"
              @click="handleToggleFavorite(actor)"
            >
              <Icon
                :name="store.isActorFavorite(actor.key) ? I.HEART_FILL : I.HEART"
                size="custom"
                class="size-3.5"
              />
            </button>
            <span
              class="shrink-0 pl-0.5 text-[11px] tabular-nums"
              :class="isActorSelected(actor) ? 'text-[#B6F508]' : 'text-[#71717A]'"
            >
              {{ actor.count }}
            </span>
          </div>
        </li>
      </ul>
    </div>

    <ActorMergeDialog
      v-model:open="mergeDialogOpen"
      :initial-actors="mergeDialogInitialActors"
    />

    <ActionMenu
      aria-label="演员操作"
      :groups="actorMenuGroups"
      :open="menuOpen"
      :position="menuPosition"
      @update:open="menuOpen = $event"
    />
  </div>
</template>

<script setup lang="ts">
import type { ActionMenuGroup } from '@115master/ui'
import type { ActorFacetStat } from '@/utils/mediaIndex'
import { ActionMenu } from '@115master/ui'
import { useStorage } from '@vueuse/core'
import { computed, h, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAppDialog } from '@/app/dialog'
import { useToast } from '@/components'
import { I, Icon } from '@/icons'
import { useMediaLibraryStore } from '@/store/mediaLibrary'
import { actionIcon } from '@/utils/action'
import { normalizeActressName } from '@/utils/actressNameMatcher'
import { useActorGenderOverrides } from './actorGender'
import ActorMergeDialog from './ActorMergeDialog.vue'

type RailScopeTab = 'female' | 'favorite' | 'male' | 'hidden'

const props = defineProps<{
  mobile?: boolean
}>()

const RENDER_CHUNK_SIZE = 80

const store = useMediaLibraryStore()
const route = useRoute()
const router = useRouter()
const dialog = useAppDialog()
const toast = useToast()
const {
  genderOverrides,
  isMaleActor: isMaleActorBase,
  setActorGender: setActorGenderOverride,
  resetActorGender: resetActorGenderOverride,
} = useActorGenderOverrides()

const keyword = shallowRef('')
const scopeTab = useStorage<RailScopeTab>('115master:library:actor-rail-tab', 'female')
const renderLimit = shallowRef(RENDER_CHUNK_SIZE)
const scrollContainerRef = shallowRef<HTMLElement | null>(null)
const failedAvatarUrls = ref<Set<string>>(new Set())

const menuTarget = shallowRef<ActorFacetStat | undefined>(undefined)
const menuOpen = shallowRef(false)
const menuPosition = shallowRef({ x: 0, y: 0 })
const mergeDialogOpen = shallowRef(false)
const mergeDialogInitialActors = shallowRef<ActorFacetStat[]>([])

const allSortedActors = computed(() =>
  store.libraryIndex.actorStats
    .slice()
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-Hans-CN')),
)

const visibleBaseActors = computed(() =>
  allSortedActors.value.filter(actor => !store.isActorHidden(actor.key)),
)

const hiddenActors = computed(() =>
  allSortedActors.value.filter(actor => store.isActorHidden(actor.key)),
)

const femaleActors = computed(() =>
  visibleBaseActors.value.filter(actor => !isMaleActorBase(actor, store)),
)

const maleActors = computed(() =>
  visibleBaseActors.value.filter(actor => isMaleActorBase(actor, store)),
)

const favoriteActors = computed(() =>
  visibleBaseActors.value.filter(actor => store.isActorFavorite(actor.key)),
)

const scopeTabs = computed<Array<{ value: RailScopeTab, label: string, fullLabel: string, count: number }>>(() => [
  { value: 'female', label: '女', fullLabel: '女演员', count: femaleActors.value.length },
  { value: 'favorite', label: '收藏', fullLabel: '收藏演员', count: favoriteActors.value.length },
  { value: 'male', label: '男', fullLabel: '男演员', count: maleActors.value.length },
  { value: 'hidden', label: '隐藏', fullLabel: '已隐藏演员', count: hiddenActors.value.length },
])

const currentTabList = computed(() => {
  switch (scopeTab.value) {
    case 'favorite':
      return favoriteActors.value
    case 'male':
      return maleActors.value
    case 'hidden':
      return hiddenActors.value
    default:
      return femaleActors.value
  }
})

const searchPlaceholder = computed(() => {
  switch (scopeTab.value) {
    case 'favorite':
      return `搜收藏 (${currentTabList.value.length})`
    case 'male':
      return `搜男演员 (${currentTabList.value.length})`
    case 'hidden':
      return `搜已隐藏 (${currentTabList.value.length})`
    default:
      return `搜女演员 (${currentTabList.value.length})`
  }
})

const emptyStateText = computed(() => {
  if (keyword.value.trim())
    return '没有匹配的演员'
  switch (scopeTab.value) {
    case 'favorite':
      return '暂无收藏演员'
    case 'male':
      return '暂无男演员数据'
    case 'hidden':
      return '暂无隐藏演员'
    default:
      return '暂无女演员数据'
  }
})

const filteredActors = computed(() => {
  const list = currentTabList.value
  const q = keyword.value.trim().toLowerCase()
  if (!q)
    return list
  const normQ = normalizeActressName(q)

  return list.filter((actor) => {
    if (actor.name.toLowerCase().includes(q))
      return true
    if (normQ && normalizeActressName(actor.name).includes(normQ))
      return true
    const note = store.getActorNote(actor.key).trim().toLowerCase()
    if (note && note.includes(q))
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

function handleOpenActorDetail(actor: ActorFacetStat) {
  store.setActorFilter(actor.name)
  store.scrollTop = 0
  if (route.name !== 'library')
    void router.push({ name: 'library' })
  if (props.mobile)
    store.setActorRailOpen(false)
}

function handleToggleFavorite(actor: ActorFacetStat) {
  const favorited = store.toggleFavoriteActor(actor.key)
  toast.success(favorited ? `已收藏「${actor.name}」` : `已取消收藏「${actor.name}」`)
}

function setActorGender(actor: ActorFacetStat, sex: 0 | 1) {
  setActorGenderOverride(actor, sex)
  toast.success(sex === 0 ? `已将「${actor.name}」标记为男演员` : `已将「${actor.name}」标记为女演员`)
}

function resetActorGender(actor: ActorFacetStat) {
  if (genderOverrides.value[actor.key] === undefined)
    return
  resetActorGenderOverride(actor)
  toast.success(`已恢复「${actor.name}」的自动性别判定`)
}

async function handleEditActorNote(actor: ActorFacetStat) {
  const draft = ref(store.getActorNote(actor.key))
  const confirmed = await dialog.confirm({
    title: `编辑演员备注 · ${actor.name}`,
    confirmText: '保存',
    cancelText: '取消',
    content: () => h('div', { class: 'flex flex-col gap-2 py-1 text-sm' }, [
      h('p', { class: 'text-base-content/70 text-xs' }, '可用于记录外貌特征、偏好或观影笔记（支持在演员页与片库顶部搜索；曾用名请使用演员资料页的「+ 曾用名」）'),
      h('input', {
        type: 'text',
        class: 'input input-sm input-bordered w-full rounded-xl',
        placeholder: '输入备注名，留空即清除',
        value: draft.value,
        autofocus: true,
        onInput: (event: Event) => {
          draft.value = (event.target as HTMLInputElement).value
        },
      }),
    ]),
  })
  if (!confirmed)
    return
  store.setActorNote(actor.key, draft.value)
  toast.success(draft.value.trim() ? `已保存「${actor.name}」的备注` : `已清除「${actor.name}」的备注`)
}

function openMergeDialogForActor(actor: ActorFacetStat) {
  mergeDialogInitialActors.value = [actor]
  mergeDialogOpen.value = true
}

function openActorMenu(event: MouseEvent, actor: ActorFacetStat) {
  menuTarget.value = actor
  menuPosition.value = { x: event.clientX, y: event.clientY }
  menuOpen.value = true
}

const actorMenuGroups = computed<ActionMenuGroup[]>(() => {
  const target = menuTarget.value
  if (!target)
    return []
  const male = isMaleActorBase(target, store)
  const hasOverride = genderOverrides.value[target.key] !== undefined

  return [
    [
      {
        id: 'open-detail',
        label: '查看演员详情页',
        leading: actionIcon(I.LIBRARY),
        onSelect: () => handleOpenActorDetail(target),
      },
      {
        id: 'toggle-favorite',
        label: store.isActorFavorite(target.key) ? '取消收藏' : '收藏演员',
        leading: actionIcon(store.isActorFavorite(target.key) ? I.HEART_FILL : I.HEART),
        onSelect: () => handleToggleFavorite(target),
      },
      {
        id: 'change-avatar',
        label: '更换头像',
        leading: actionIcon(I.RENAME),
        onSelect: () => store.openAvatarPicker(target),
      },
      {
        id: 'edit-note',
        label: store.getActorNote(target.key) ? '编辑备注' : '添加备注',
        leading: actionIcon(I.DOCUMENT),
        onSelect: () => void handleEditActorNote(target),
      },
      {
        id: 'merge-actor',
        label: '合并到其他演员...',
        leading: actionIcon(I.PEOPLE),
        onSelect: () => openMergeDialogForActor(target),
      },
    ],
    [
      {
        id: 'mark-gender',
        label: male ? '标记为女演员' : '标记为男演员',
        leading: actionIcon(male ? I.GENDER_FEMALE : I.GENDER_MALE),
        onSelect: () => setActorGender(target, male ? 1 : 0),
      },
      ...(hasOverride
        ? [{
            id: 'reset-gender',
            label: '恢复自动判定',
            leading: actionIcon(I.RESTART),
            onSelect: () => resetActorGender(target),
          }]
        : []),
    ],
    [
      store.isActorHidden(target.key)
        ? {
            id: 'unhide-actor',
            label: '取消隐藏',
            leading: actionIcon(I.VIEW),
            onSelect: () => {
              store.unhideActor(target.key)
              toast.success(`已取消隐藏「${target.name}」`)
            },
          }
        : {
            id: 'hide-actor',
            label: '隐藏演员',
            leading: actionIcon(I.PREVIEW_OFF),
            onSelect: () => {
              store.hideActor(target.key)
              toast.success(`已隐藏「${target.name}」，可在「隐藏」标签查看`)
            },
          },
    ],
  ]
})
</script>
