<template>
  <Dialog
    :open="Boolean(target)"
    size="md"
    title="配置文件夹 115 备注规则"
    description="规则以 [115M:FOLDER:v1] 无损写入该文件夹的 115 原生备注（保留手写文字），自动向下继承给子目录与视频。"
    cancel-text="关闭"
    @update:open="handleOpenChange"
  >
    <div v-if="target" class="flex flex-col gap-3 py-1 text-xs">
      <!-- 当前目标目录信息与远端刷新 -->
      <div class="bg-base-200/60 border-base-content/10 flex items-center justify-between gap-2 rounded-xl border px-3 py-2">
        <div class="flex min-w-0 flex-col gap-0.5">
          <div class="flex items-center gap-1.5 font-medium">
            <Icon :name="I.FOLDER_OPEN" class="text-primary shrink-0 text-sm" />
            <span class="truncate">{{ folderTitle }}</span>
            <span class="text-base-content/45 shrink-0 font-mono text-[10px]">#{{ target.cid }}</span>
          </div>
          <span v-if="folderFullPath" class="text-base-content/55 truncate text-[11px]">
            {{ folderFullPath }}
          </span>
        </div>
        <Button
          size="xs"
          variant="soft"
          class="shrink-0 rounded-full"
          :disabled="refreshing || saving"
          @click="handleRefreshFromDrive"
        >
          {{ refreshing ? '读取中…' : '从 115 读取最新' }}
        </Button>
      </div>

      <!-- 核心高频规则表单 -->
      <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <label class="flex flex-col gap-1">
          <span class="text-base-content/65 text-[11px]">刮削 / 归类模式</span>
          <select v-model="formMode" class="select select-xs select-bordered w-full">
            <option value="">默认（继承系统配置）</option>
            <option value="cinema">院线影视（cinema）</option>
            <option value="av">番号影视（av）</option>
            <option value="collection">强制归拢为合集（collection）</option>
            <option value="ignore">忽略索引（ignore）</option>
          </select>
        </label>

        <label class="flex flex-col gap-1">
          <span class="text-base-content/65 text-[11px]">去重区域策略</span>
          <select v-model="formDedupe" class="select select-xs select-bordered w-full">
            <option value="">默认（按体积与时间评分）</option>
            <option value="protect">保护区（永不自动勾选删除）</option>
            <option value="prefer">优先保留（同组优先保留）</option>
            <option value="temp">临时区（同组优先淘汰）</option>
          </select>
        </label>

        <div class="flex flex-col gap-1 sm:col-span-2">
          <div class="flex flex-wrap items-center justify-between gap-1">
            <span class="text-base-content/65 text-[11px]">关联演员（可选）</span>
            <span
              v-if="actorAutoDetected && topDetectedCandidate"
              class="bg-primary/15 text-primary rounded-full px-1.5 py-0.5 text-[10px] font-medium"
            >
              自动探测 · {{ formatCandidateHint(topDetectedCandidate) }}
            </span>
          </div>
          <div class="relative flex items-center">
            <input
              v-model="formActor"
              type="text"
              class="input input-xs input-bordered w-full pr-7"
              placeholder="自动探测或手动输入，如：城先梨乃"
              @input="actorAutoDetected = false"
            >
            <button
              v-if="formActor"
              type="button"
              class="text-base-content/45 hover:text-base-content absolute right-1.5 rounded p-0.5"
              title="清空关联演员"
              aria-label="清空关联演员"
              @click="clearActorInput"
            >
              <Icon :name="I.CLOSE" class="size-3" />
            </button>
          </div>
          <div v-if="alternativeCandidates.length > 0" class="flex flex-wrap items-center gap-1 pt-0.5">
            <span class="text-base-content/45 text-[10px]">候选：</span>
            <button
              v-for="cand in alternativeCandidates"
              :key="cand.name"
              type="button"
              class="border-base-content/15 bg-base-200/70 hover:border-primary/45 hover:text-primary cursor-pointer rounded-full border px-2 py-0.5 text-[10px] transition-colors"
              @click="selectCandidateActor(cand.name)"
            >
              {{ cand.name }}（{{ formatCandidateHint(cand) }}）
            </button>
          </div>
        </div>

        <label v-if="showTitleInput" class="flex flex-col gap-1 sm:col-span-2">
          <span class="text-base-content/65 text-[11px]">合集标题（可选）</span>
          <input
            v-model="formTitle"
            type="text"
            class="input input-xs input-bordered w-full"
            placeholder="留空则使用目录原名"
          >
        </label>

        <label class="flex items-center gap-2 pt-0.5 sm:col-span-2">
          <input
            v-model="formNotJunk"
            type="checkbox"
            class="checkbox checkbox-xs checkbox-primary"
          >
          <span class="text-[11px]">加入清理白名单（notJunk）</span>
        </label>
      </div>

      <div class="border-base-content/10 flex items-center justify-end gap-2 border-t pt-3">
        <Button
          size="xs"
          variant="ghost"
          class="text-error"
          :disabled="saving || refreshing"
          @click="save(true)"
        >
          清除规则
        </Button>
        <Button
          size="xs"
          color="primary"
          :disabled="saving || refreshing"
          @click="save(false)"
        >
          {{ saving ? '写入中…' : '保存并写入 115 备注' }}
        </Button>
      </div>
    </div>
  </Dialog>
</template>

<script setup lang="ts">
import type {
  DetectedFolderActorCandidate,
  FolderDedupePolicy,
  FolderMetaRule,
  FolderRuleMode,
} from '@/utils/mediaIndex'
import { Button, Dialog } from '@115master/ui'
import { computed, shallowRef, watch } from 'vue'
import { useToast } from '@/components'
import { I, Icon } from '@/icons'
import { useMediaLibraryStore } from '@/store/mediaLibrary'
import { folderPathResolver } from '@/utils/driveFolderPath'
import { detectFolderActors } from '@/utils/mediaIndex'

const store = useMediaLibraryStore()
const toast = useToast()

const target = computed(() => store.folderRuleDialogTarget)
const saving = shallowRef(false)
const refreshing = shallowRef(false)

const formMode = shallowRef<FolderRuleMode | ''>('')
const formDedupe = shallowRef<FolderDedupePolicy | ''>('')
const formActor = shallowRef('')
const formTitle = shallowRef('')
const formNotJunk = shallowRef(false)
const actorAutoDetected = shallowRef(false)

const cachedFolderInfo = computed(() => {
  void folderPathResolver.version.value
  const cid = target.value?.cid
  return cid ? folderPathResolver.getCached(cid) : undefined
})

const folderTitle = computed(() =>
  cachedFolderInfo.value?.name
  || target.value?.name
  || (target.value?.cid ? `目录 #${target.value.cid}` : ''),
)

const folderFullPath = computed(() => cachedFolderInfo.value?.fullPath || '')

const existingRule = computed(() => {
  const cid = target.value?.cid
  return cid ? store.folderRules[cid] : undefined
})

const showTitleInput = computed(() =>
  formMode.value === 'collection' || Boolean(existingRule.value?.title) || Boolean(formTitle.value.trim()),
)

const detectedActors = computed(() => {
  const cid = target.value?.cid
  if (!cid)
    return []
  void folderPathResolver.version.value
  return detectFolderActors({
    cid,
    folderName: folderTitle.value,
    entries: store.entries,
    actorStats: store.libraryIndex.actorStats,
    folderPathLookup: id => folderPathResolver.getCached(id) ?? undefined,
    limit: 4,
  })
})

const topDetectedCandidate = computed(() => detectedActors.value[0] ?? null)

const alternativeCandidates = computed(() =>
  detectedActors.value
    .filter(cand => cand.name !== formActor.value.trim())
    .slice(0, 3),
)

function formatCandidateHint(candidate: DetectedFolderActorCandidate): string {
  if (candidate.matchedByFolderName && candidate.workCount > 0)
    return `目录名命中 · ${candidate.workCount}/${candidate.totalEntries} 部`
  if (candidate.matchedByFolderName)
    return '目录名命中'
  return `${candidate.workCount}/${candidate.totalEntries} 部`
}

function hydrateForm(rule?: FolderMetaRule | null) {
  formMode.value = rule?.mode ?? ''
  formDedupe.value = rule?.dedupe ?? ''
  formTitle.value = rule?.title ?? ''
  formNotJunk.value = Boolean(rule?.notJunk)

  if (rule?.actor) {
    formActor.value = rule.actor
    actorAutoDetected.value = false
  }
  else if (detectedActors.value.length > 0) {
    formActor.value = detectedActors.value[0]!.name
    actorAutoDetected.value = true
  }
  else {
    formActor.value = ''
    actorAutoDetected.value = false
  }
}

watch(
  target,
  (next) => {
    if (!next)
      return
    folderPathResolver.prefetch([next.cid])
    hydrateForm(store.folderRules[next.cid])
  },
  { immediate: true },
)

function clearActorInput() {
  formActor.value = ''
  actorAutoDetected.value = false
}

function selectCandidateActor(name: string) {
  formActor.value = name
  actorAutoDetected.value = false
}

function handleOpenChange(open: boolean) {
  if (!open)
    store.closeFolderRuleDialog()
}

async function handleRefreshFromDrive() {
  const cid = target.value?.cid
  if (!cid || refreshing.value)
    return
  refreshing.value = true
  try {
    const res = await store.refreshFolderRule(cid)
    hydrateForm(res.rule)
    toast.success(res.rule ? '已从 115 读取最新目录规则' : '该目录暂无 115 备注规则')
  }
  catch (error) {
    toast.error(`读取 115 备注失败：${error instanceof Error ? error.message : '未知错误'}`)
  }
  finally {
    refreshing.value = false
  }
}

async function save(clear = false) {
  const cid = target.value?.cid
  if (!cid || saving.value)
    return
  saving.value = true

  const prev = store.folderRules[cid]
  const nextRule: FolderMetaRule | null = clear
    ? null
    : {
        ...(formMode.value ? { mode: formMode.value } : {}),
        ...(formNotJunk.value ? { notJunk: true } : {}),
        ...(formActor.value.trim() ? { actor: formActor.value.trim() } : {}),
        ...(formTitle.value.trim() ? { title: formTitle.value.trim() } : {}),
        ...(formDedupe.value ? { dedupe: formDedupe.value } : {}),
        ...(prev?.overview ? { overview: prev.overview } : {}),
        ...(prev?.rot !== undefined ? { rot: prev.rot } : {}),
        ...(prev?.skipIntro !== undefined ? { skipIntro: prev.skipIntro } : {}),
        ...(prev?.skipOutro !== undefined ? { skipOutro: prev.skipOutro } : {}),
        ...(prev?.compress ? { compress: prev.compress } : {}),
      }

  try {
    const res = await store.saveFolderRule(cid, nextRule)
    toast.success(res.rule ? '目录规则已写入 115 文件夹备注' : '已清除该目录的 115 备注规则')
    store.closeFolderRuleDialog()
  }
  catch (error) {
    toast.error(`写入目录规则失败：${error instanceof Error ? error.message : '未知错误'}`)
  }
  finally {
    saving.value = false
  }
}
</script>
