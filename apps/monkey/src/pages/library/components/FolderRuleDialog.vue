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

      <!-- 规则表单 -->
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

        <label class="flex flex-col gap-1">
          <span class="text-base-content/65 text-[11px]">压片策略（video-compressor）</span>
          <select v-model="formCompress" class="select select-xs select-bordered w-full">
            <option value="">默认（跟随全局预设）</option>
            <option value="skip">跳过压制（原盘典藏）</option>
            <option value="L1">L1 平衡压制</option>
            <option value="L2">L2 紧凑压制</option>
          </select>
        </label>

        <label class="flex flex-col gap-1">
          <span class="text-base-content/65 text-[11px]">目录默认旋转角度</span>
          <select v-model="formRot" class="select select-xs select-bordered w-full">
            <option value="">默认（0°）</option>
            <option value="90">顺时针 90°</option>
            <option value="180">旋转 180°</option>
            <option value="270">顺时针 270°</option>
            <option value="-90">逆时针 90°（-90°）</option>
          </select>
        </label>

        <label class="flex flex-col gap-1">
          <span class="text-base-content/65 text-[11px]">自动跳过片头（秒，可选）</span>
          <input
            v-model="formSkipIntro"
            type="number"
            min="0"
            max="7200"
            class="input input-xs input-bordered w-full"
            placeholder="0 表示不跳过"
          >
        </label>

        <label class="flex flex-col gap-1">
          <span class="text-base-content/65 text-[11px]">关联演员（可选）</span>
          <input
            v-model="formActor"
            type="text"
            class="input input-xs input-bordered w-full"
            placeholder="如：城先梨乃"
          >
        </label>

        <label class="flex flex-col gap-1">
          <span class="text-base-content/65 text-[11px]">合集标题（可选）</span>
          <input
            v-model="formTitle"
            type="text"
            class="input input-xs input-bordered w-full"
            placeholder="留空则使用目录原名"
          >
        </label>

        <label class="flex items-center gap-2 self-end pb-1">
          <input
            v-model="formNotJunk"
            type="checkbox"
            class="checkbox checkbox-xs checkbox-primary"
          >
          <span class="text-[11px]">加入清理白名单（notJunk）</span>
        </label>
      </div>

      <label class="flex flex-col gap-1">
        <span class="text-base-content/65 text-[11px]">合集简介（可选）</span>
        <input
          v-model="formOverview"
          type="text"
          class="input input-xs input-bordered w-full"
          placeholder="写入 115 文件夹备注（无损保留原手写文字）"
        >
      </label>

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
  FolderCompressPolicy,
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

const store = useMediaLibraryStore()
const toast = useToast()

const target = computed(() => store.folderRuleDialogTarget)
const saving = shallowRef(false)
const refreshing = shallowRef(false)

const formMode = shallowRef<FolderRuleMode | ''>('')
const formDedupe = shallowRef<FolderDedupePolicy | ''>('')
const formCompress = shallowRef<FolderCompressPolicy | ''>('')
const formRot = shallowRef('')
const formSkipIntro = shallowRef('')
const formActor = shallowRef('')
const formTitle = shallowRef('')
const formOverview = shallowRef('')
const formNotJunk = shallowRef(false)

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

function hydrateForm(rule?: FolderMetaRule | null) {
  formMode.value = rule?.mode ?? ''
  formDedupe.value = rule?.dedupe ?? ''
  formCompress.value = rule?.compress ?? ''
  formRot.value = rule?.rot !== undefined ? String(rule.rot) : ''
  formSkipIntro.value = rule?.skipIntro !== undefined ? String(rule.skipIntro) : ''
  formActor.value = rule?.actor ?? ''
  formTitle.value = rule?.title ?? ''
  formOverview.value = rule?.overview ?? ''
  formNotJunk.value = Boolean(rule?.notJunk)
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
  const parsedRot = formRot.value ? Number(formRot.value) : undefined
  const parsedSkipIntro = String(formSkipIntro.value).trim() ? Number(String(formSkipIntro.value).trim()) : undefined
  const nextRule: FolderMetaRule | null = clear
    ? null
    : {
        ...(formMode.value ? { mode: formMode.value } : {}),
        ...(formNotJunk.value ? { notJunk: true } : {}),
        ...(formActor.value.trim() ? { actor: formActor.value.trim() } : {}),
        ...(formTitle.value.trim() ? { title: formTitle.value.trim() } : {}),
        ...(formOverview.value.trim() ? { overview: formOverview.value.trim() } : {}),
        ...(formDedupe.value ? { dedupe: formDedupe.value } : {}),
        ...(parsedRot !== undefined && Number.isFinite(parsedRot) && parsedRot !== 0 ? { rot: parsedRot } : {}),
        ...(parsedSkipIntro !== undefined && Number.isFinite(parsedSkipIntro) && parsedSkipIntro > 0
          ? { skipIntro: Math.round(parsedSkipIntro) }
          : {}),
        ...(formCompress.value ? { compress: formCompress.value } : {}),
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
