<template>
  <Dialog
    :open="open"
    size="md"
    title="合并演员"
    description="将重复识别或存在多个曾用名的演员合并为同一位，合并后保留主名并将其他名字作为曾用名标签展示"
    @update:open="emit('update:open', $event)"
  >
    <div class="flex flex-col gap-4 py-1">
      <!-- 搜索追加其他演员 -->
      <div class="flex flex-col gap-1.5">
        <label class="text-base-content/75 text-xs font-medium">
          添加要合并的演员（已选 {{ selectedActors.length }} 位，至少 2 位）
        </label>
        <input
          v-model="searchKeyword"
          type="text"
          class="input input-sm input-bordered w-full rounded-xl bg-[#121215] text-xs"
          placeholder="输入演员姓名或曾用名搜索添加..."
        >
        <div
          v-if="searchResults.length > 0"
          class="max-h-36 overflow-y-auto rounded-xl border border-white/[0.08] bg-[#121215]/90 p-1.5"
        >
          <button
            v-for="actor in searchResults"
            :key="actor.key"
            type="button"
            class="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-white/[0.08]"
            @click="addActor(actor)"
          >
            <div class="flex min-w-0 items-center gap-2">
              <img
                v-if="getActorAvatar(actor)"
                :src="getActorAvatar(actor)"
                :alt="actor.name"
                referrerpolicy="no-referrer"
                class="size-6 shrink-0 rounded-full object-cover object-top"
              >
              <span
                v-else
                class="bg-base-content/10 text-base-content/70 flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold"
              >
                {{ actor.name.slice(0, 1) }}
              </span>
              <span class="truncate font-medium text-[#F4F4F5]">{{ actor.name }}</span>
              <span v-if="actor.aliases.length > 0" class="truncate text-[11px] text-[#71717A]">
                ({{ actor.aliases.slice(0, 2).join(' / ') }})
              </span>
            </div>
            <span class="shrink-0 text-[11px] text-[#A1A1AA] tabular-nums">
              + 添加 · {{ actor.count }} 部
            </span>
          </button>
        </div>
        <p
          v-else-if="searchKeyword.trim()"
          class="px-1 text-[11px] text-[#71717A]"
        >
          未找到匹配的未选演员
        </p>
      </div>

      <!-- 已选待合并列表 -->
      <div class="flex flex-col gap-1.5">
        <span class="text-base-content/75 text-xs font-medium">
          选择主显示名（点击设为合并后的主名）
        </span>
        <div v-if="selectedActors.length > 0" class="flex max-h-48 flex-col gap-1.5 overflow-y-auto pr-0.5">
          <div
            v-for="actor in selectedActors"
            :key="actor.key"
            class="flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs transition-colors"
            :class="selectedPrimaryKey === actor.key
              ? 'border-[#B6F508]/50 bg-[#B6F508]/[0.08]'
              : 'border-white/[0.08] bg-[#18181B] hover:bg-white/[0.04]'"
          >
            <label class="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5">
              <input
                v-model="selectedPrimaryKey"
                type="radio"
                name="actor-merge-primary"
                class="radio radio-xs radio-primary shrink-0"
                :value="actor.key"
                @change="primaryNameInput = actor.name"
              >
              <img
                v-if="getActorAvatar(actor)"
                :src="getActorAvatar(actor)"
                :alt="actor.name"
                referrerpolicy="no-referrer"
                class="size-7 shrink-0 rounded-full object-cover object-top"
              >
              <span
                v-else
                class="bg-base-content/10 text-base-content/70 flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
              >
                {{ actor.name.slice(0, 1) }}
              </span>
              <div class="flex min-w-0 flex-1 flex-col">
                <div class="flex items-center gap-1.5">
                  <span class="truncate font-semibold text-[#F4F4F5]">{{ actor.name }}</span>
                  <span
                    v-if="selectedPrimaryKey === actor.key"
                    class="rounded-full bg-[#B6F508]/20 px-1.5 py-0.5 text-[10px] font-medium text-[#B6F508]"
                  >
                    主名
                  </span>
                </div>
                <span class="text-[11px] text-[#71717A] tabular-nums">
                  {{ actor.count }} 部作品
                  <template v-if="actor.aliases.length > 0">
                    · 别名：{{ actor.aliases.slice(0, 3).join('、') }}
                  </template>
                </span>
              </div>
            </label>
            <button
              type="button"
              class="btn btn-ghost btn-xs btn-circle shrink-0 text-[#A1A1AA] hover:text-[#F4F4F5]"
              title="移出待合并列表"
              aria-label="移出待合并列表"
              @click="removeActor(actor.key)"
            >
              <Icon :name="I.CLOSE" class="text-xs" />
            </button>
          </div>
        </div>
      </div>

      <!-- 主名微调与曾用名预览 -->
      <div class="flex flex-col gap-2 rounded-xl border border-white/[0.06] bg-[#121215]/70 p-3 text-xs">
        <label class="flex flex-col gap-1">
          <span class="text-base-content/70 text-[11px]">最终主名（可微调）</span>
          <input
            v-model="primaryNameInput"
            type="text"
            class="input input-xs input-bordered w-full rounded-lg bg-[#18181B]"
            placeholder="输入合并后的主名"
          >
        </label>
        <div v-if="previewAliases.length > 0" class="flex flex-col gap-1">
          <span class="text-base-content/60 text-[11px]">合并后的曾用名标签：</span>
          <div class="flex flex-wrap gap-1">
            <span
              v-for="alias in previewAliases"
              :key="alias"
              class="rounded-full bg-white/[0.08] px-2 py-0.5 text-[11px] text-[#D4D4D8]"
            >
              {{ alias }}
            </span>
          </div>
        </div>
      </div>
    </div>

    <template #actions>
      <div class="flex items-center justify-end gap-2">
        <Button
          variant="ghost"
          size="sm"
          class="rounded-full"
          @click="emit('update:open', false)"
        >
          取消
        </Button>
        <Button
          color="primary"
          size="sm"
          class="rounded-full px-4"
          :disabled="!canSubmit"
          @click="handleConfirm"
        >
          确认合并（{{ selectedActors.length }} 位）
        </Button>
      </div>
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import type { ActorFacetStat } from '@/utils/mediaIndex'
import { Button, Dialog } from '@115master/ui'
import { computed, ref, shallowRef, watch } from 'vue'
import { useToast } from '@/components'
import { I, Icon } from '@/icons'
import { useMediaLibraryStore } from '@/store/mediaLibrary'
import { normalizeActressName } from '@/utils/actressNameMatcher'
import { normalizeActorMergeKey } from '@/utils/mediaIndex'

const props = defineProps<{
  open: boolean
  initialActors: ActorFacetStat[]
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  'merged': [canonicalName: string]
}>()

const store = useMediaLibraryStore()
const toast = useToast()

const selectedActors = ref<ActorFacetStat[]>([])
const selectedPrimaryKey = shallowRef('')
const primaryNameInput = shallowRef('')
const searchKeyword = shallowRef('')

watch(
  () => props.open,
  (isOpen) => {
    if (!isOpen)
      return
    const sorted = [...props.initialActors].sort(
      (a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN'),
    )
    selectedActors.value = sorted
    selectedPrimaryKey.value = sorted[0]?.key ?? ''
    primaryNameInput.value = sorted[0]?.name ?? ''
    searchKeyword.value = ''
  },
  { immediate: true },
)

const selectedKeySet = computed(() => new Set(selectedActors.value.map(item => item.key)))

const searchResults = computed(() => {
  const raw = searchKeyword.value.trim().toLowerCase()
  if (!raw)
    return []
  const normalized = normalizeActressName(raw)
  return store.libraryIndex.actorStats
    .filter((actor) => {
      if (selectedKeySet.value.has(actor.key))
        return false
      const names = [actor.name, ...actor.aliases]
      return names.some((name) => {
        if (name.toLowerCase().includes(raw))
          return true
        return Boolean(normalized) && normalizeActressName(name).includes(normalized)
      })
    })
    .slice(0, 12)
})

const previewAliases = computed(() => {
  const primary = primaryNameInput.value.trim()
  const primaryKey = normalizeActorMergeKey(primary)
  const seen = new Set<string>(primaryKey ? [primaryKey] : [])
  const list: string[] = []

  for (const actor of selectedActors.value) {
    for (const candidate of [actor.name, ...actor.aliases]) {
      const trimmed = candidate.trim()
      const key = normalizeActorMergeKey(trimmed)
      if (!trimmed || !key || seen.has(key))
        continue
      seen.add(key)
      list.push(trimmed)
    }
  }
  return list
})

const canSubmit = computed(() =>
  selectedActors.value.length >= 2 && Boolean(primaryNameInput.value.trim()),
)

function getActorAvatar(actor: ActorFacetStat): string {
  return store.getActorAvatarUrl(actor)
}

function addActor(actor: ActorFacetStat) {
  if (selectedKeySet.value.has(actor.key))
    return
  selectedActors.value = [...selectedActors.value, actor]
  if (!selectedPrimaryKey.value) {
    selectedPrimaryKey.value = actor.key
    primaryNameInput.value = actor.name
  }
  searchKeyword.value = ''
}

function removeActor(key: string) {
  selectedActors.value = selectedActors.value.filter(item => item.key !== key)
  if (selectedPrimaryKey.value === key) {
    const next = selectedActors.value[0]
    selectedPrimaryKey.value = next?.key ?? ''
    primaryNameInput.value = next?.name ?? ''
  }
}

function handleConfirm() {
  if (!canSubmit.value)
    return
  const canonical = primaryNameInput.value.trim()
  const aliases = previewAliases.value
  const result = store.mergeActors(canonical, aliases)
  if (!result) {
    toast.error('演员合并失败，请检查演员名称')
    return
  }
  toast.success(`已合并 ${selectedActors.value.length} 位演员为「${result.canonical}」`)
  emit('merged', result.canonical)
  emit('update:open', false)
}
</script>
