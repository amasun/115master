<template>
  <div
    v-if="deleting || visible"
    class="ui-z-elevated pointer-events-none fixed right-0 bottom-16 left-[calc(var(--sider-width)+var(--rail2-width,0px))] flex justify-center px-4"
  >
    <div
      v-if="deleting"
      class="ui-glass-panel pointer-events-auto flex w-full max-w-2xl flex-col gap-2 rounded-2xl px-4 py-3 shadow-xl"
    >
      <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div class="flex min-w-0 flex-1 flex-col gap-0.5">
          <span class="font-medium tabular-nums">
            {{
              deleteProgress.phase === 'folders'
                ? `正在检查空目录：${deleteProgress.checkedFolders} / ${deleteProgress.totalFolders}（已清理 ${deleteProgress.deletedFolders} 个）`
                : `正在移入回收站：${deleteProgress.completedFiles} / ${deleteProgress.totalFiles} 个文件（成功 ${deleteProgress.deletedFiles} · 失败 ${deleteProgress.failedFiles}）· 目录 ${deleteProgress.completedDirs}/${deleteProgress.totalDirs}`
            }}
          </span>
          <span class="text-base-content/55 text-[11px]">
            每完成一个目录会立即同步本地库与列表，请勿刷新或关闭页面（可点右侧停止）
          </span>
        </div>
        <Button
          size="xs"
          variant="soft"
          color="error"
          class="shrink-0 rounded-full"
          @click="emit('abort')"
        >
          停止清理
        </Button>
      </div>
      <Progress :active="true" />
      <p v-if="deleteProgress.lastError" class="text-warning text-[11px]">
        最近异常：{{ deleteProgress.lastError }}
      </p>
    </div>

    <div
      v-else
      class="ui-glass-panel pointer-events-auto flex flex-wrap items-center gap-4 rounded-full px-5 py-2.5 shadow-xl"
    >
      <div class="text-xs">
        已选 <strong class="text-error tabular-nums">{{ selectedCount }}</strong> 项
        <span class="text-base-content/60 ml-1 tabular-nums">({{ format.fileSize(selectedSize) }})</span>
      </div>

      <label class="flex cursor-pointer items-center gap-1.5 text-xs text-[#A1A1AA]">
        <input
          v-model="deleteEmptyParentModel"
          type="checkbox"
          class="checkbox checkbox-xs"
        >
        <span>同时安全删除空/独立父目录</span>
      </label>

      <Button
        size="sm"
        color="error"
        class="rounded-full"
        @click="emit('execute')"
      >
        {{ `移入回收站 (${selectedCount})` }}
      </Button>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { SafeDeleteProgress } from '@/utils/mediaIndex'
import { Button, Progress } from '@115master/ui'
import { format } from '@115master/utils'

defineProps<{
  visible: boolean
  deleting: boolean
  selectedCount: number
  selectedSize: number
  deleteProgress: SafeDeleteProgress
}>()

const emit = defineEmits<{
  abort: []
  execute: []
}>()

const deleteEmptyParentModel = defineModel<boolean>('deleteEmptyParent', { required: true })
</script>
