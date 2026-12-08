<template>
  <div class="flex flex-col gap-3">
    <!-- 物理栏目 / 逻辑片单 双模式切换 -->
    <div v-if="allowModeSwitch" class="grid grid-cols-2 gap-2">
      <button
        type="button"
        class="flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 text-left transition-colors"
        :class="activeMode === 'section'
          ? 'border-[#B6F508]/60 bg-[#B6F508]/10 text-[#F4F4F5]'
          : 'border-white/10 bg-white/[0.03] text-[#A1A1AA] hover:bg-white/[0.06] hover:text-[#F4F4F5]'"
        @click="$emit('update:mode', 'section')"
      >
        <Icon
          :name="I.FOLDER_OPEN"
          :filled="activeMode === 'section'"
          class="mt-0.5 shrink-0 text-lg"
          :class="activeMode === 'section' ? 'text-[#B6F508]' : 'text-[#A1A1AA]'"
        />
        <span class="flex min-w-0 flex-col gap-0.5">
          <span class="text-xs font-semibold">物理目录栏目</span>
          <span class="text-[11px] leading-snug opacity-70">绑定 115 目录与专属刮削模式，按物理路径隔离来源</span>
        </span>
      </button>

      <button
        type="button"
        class="flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 text-left transition-colors"
        :class="activeMode === 'playlist'
          ? 'border-[#B6F508]/60 bg-[#B6F508]/10 text-[#F4F4F5]'
          : 'border-white/10 bg-white/[0.03] text-[#A1A1AA] hover:bg-white/[0.06] hover:text-[#F4F4F5]'"
        @click="$emit('update:mode', 'playlist')"
      >
        <Icon
          :name="I.PLAYLIST"
          class="mt-0.5 shrink-0 text-lg"
          :class="activeMode === 'playlist' ? 'text-[#B6F508]' : 'text-[#A1A1AA]'"
        />
        <span class="flex min-w-0 flex-col gap-0.5">
          <span class="text-xs font-semibold">逻辑片单</span>
          <span class="text-[11px] leading-snug opacity-70">不移动网盘原文件，跨目录/跨栏目自由收藏与排序</span>
        </span>
      </button>
    </div>

    <template v-if="activeMode === 'section'">
      <div class="grid gap-3 sm:grid-cols-2">
        <label class="flex flex-col gap-1 text-xs">
          <span class="text-base-content/80 font-medium">栏目名称</span>
          <input
            :value="name"
            type="text"
            maxlength="24"
            placeholder="例如：纪录片、自拍合集、无码精选"
            class="input input-sm input-bordered bg-base-100/80 rounded-xl text-xs"
            @input="$emit('update:name', ($event.target as HTMLInputElement).value)"
          >
        </label>

        <label class="flex flex-col gap-1 text-xs">
          <span class="text-base-content/80 font-medium">专属刮削模式</span>
          <select
            :value="scrapeMode"
            aria-label="专属刮削模式"
            class="select select-sm select-bordered bg-base-100/80 rounded-xl text-xs"
            @change="$emit('update:scrapeMode', ($event.target as HTMLSelectElement).value as CustomScrapeMode)"
          >
            <option value="jav">
              番号刮削（JavBus / AVBASE 等）
            </option>
            <option value="cinema">
              院线刮削（TMDB / 豆瓣）
            </option>
            <option value="folder_collection">
              目录合集（按文件夹聚合，不刮削）
            </option>
            <option value="none">
              纯本地平铺（不刮削）
            </option>
          </select>
        </label>
      </div>

      <IndexFolderPickerContent
        :model-value="folders"
        :fixed-category="scrapeMode === 'cinema' ? 'cinema' : 'jav'"
        description="至少选择一个 115 目录绑定到该自建栏目，目录内视频将独立展示在此栏目中。"
        @update:model-value="$emit('update:folders', $event)"
      />
    </template>

    <template v-else>
      <label class="flex flex-col gap-1 text-xs">
        <span class="text-base-content/80 font-medium">片单名称</span>
        <input
          :value="name"
          type="text"
          maxlength="40"
          placeholder="例如：周末待看、经典高分、跨库合集..."
          class="input input-sm input-bordered bg-base-100/80 rounded-xl text-xs"
          @input="$emit('update:name', ($event.target as HTMLInputElement).value)"
        >
      </label>

      <label class="flex flex-col gap-1 text-xs">
        <span class="text-base-content/80 font-medium">片单简介（可选）</span>
        <textarea
          :value="description"
          rows="3"
          maxlength="200"
          placeholder="输入片单备注或收藏说明..."
          class="textarea textarea-bordered bg-base-100/80 rounded-xl text-xs"
          @input="$emit('update:description', ($event.target as HTMLTextAreaElement).value)"
        />
      </label>

      <div class="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5 text-xs leading-relaxed text-[#A1A1AA]">
        创建后可通过作品卡片右键「加入片单」或批量多选收录作品，随时支持在片单右键或顶栏「整理到物理目录」一键落盘归档。
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import type { CustomScrapeMode, IndexRootFolder } from '@/utils/userSettings'
import { computed } from 'vue'
import IndexFolderPickerContent from '@/components/IndexFolderPicker/IndexFolderPickerContent.vue'
import { I, Icon } from '@/icons'

const props = withDefaults(defineProps<{
  name: string
  scrapeMode: CustomScrapeMode
  folders: IndexRootFolder[]
  mode?: 'section' | 'playlist'
  allowModeSwitch?: boolean
  description?: string
}>(), {
  mode: 'section',
  allowModeSwitch: false,
  description: '',
})

defineEmits<{
  'update:name': [value: string]
  'update:scrapeMode': [value: CustomScrapeMode]
  'update:folders': [value: IndexRootFolder[]]
  'update:mode': [value: 'section' | 'playlist']
  'update:description': [value: string]
}>()

const activeMode = computed(() => (props.allowModeSwitch ? props.mode : 'section'))
</script>
