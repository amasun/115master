<template>
  <section class="flex flex-col gap-4">
    <div class="rounded-2xl border border-white/[0.06] bg-[#18181B] p-5">
      <h2 class="text-base font-semibold text-[#F4F4F5]">
        如何在影视库中批量整理与移动文件
      </h2>
      <p class="mt-1 text-xs leading-relaxed text-[#A1A1AA]">
        文件整理依托各菜单的海报墙多选与筛选能力完成，可先精准筛选目标作品再统一执行批量移动、打标签、星标或删除。
      </p>

      <div class="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
        <div class="rounded-xl border border-white/[0.06] bg-[#121215] p-4">
          <div class="text-xs font-semibold text-[#B6F508]">
            1. 在其他菜单中筛选文件
          </div>
          <p class="mt-1.5 text-xs leading-relaxed text-[#A1A1AA]">
            前往「番号影视」「院线影视」「演员」「星标收藏」「标签」或自建栏目，结合顶部搜索与筛选栏（年份、片商、题材、标签、刮削状态等）定位目标作品。
          </p>
        </div>

        <div class="rounded-xl border border-white/[0.06] bg-[#121215] p-4">
          <div class="text-xs font-semibold text-[#B6F508]">
            2. 开启批量操作
          </div>
          <p class="mt-1.5 text-xs leading-relaxed text-[#A1A1AA]">
            直接在海报墙上按住鼠标滑动框选（或按住 <kbd class="kbd kbd-xs">Shift</kbd> 拖动多段加选），也可点击顶部栏右侧「批量操作」进入多选，支持 <kbd class="kbd kbd-xs">Shift</kbd> + 点击连续范围选片或「全选当前页」。
          </p>
        </div>

        <div class="rounded-xl border border-white/[0.06] bg-[#121215] p-4">
          <div class="text-xs font-semibold text-[#B6F508]">
            3. 批量移动、删除或其他操作
          </div>
          <p class="mt-1.5 text-xs leading-relaxed text-[#A1A1AA]">
            选中至少 1 部作品后，底部操作栏支持一键<strong>批量移动</strong>到指定网盘目录、<strong>批量打标签</strong>、<strong>批量星标</strong>或<strong>批量移入回收站</strong>，操作结果实时同步本地片库。
          </p>
        </div>
      </div>

      <div class="mt-4 flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          color="primary"
          class="rounded-full"
          @click="emit('navigateView', 'all')"
        >
          前往番号影视
        </Button>
        <Button
          v-if="enableCinemaLibrary"
          size="sm"
          variant="soft"
          class="rounded-full"
          @click="emit('navigateView', 'cinema')"
        >
          前往院线影视
        </Button>
        <Button
          size="sm"
          variant="ghost"
          class="rounded-full"
          @click="emit('navigateView', 'starred')"
        >
          前往星标收藏
        </Button>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { Button } from '@115master/ui'

defineProps<{
  enableCinemaLibrary: boolean
}>()

const emit = defineEmits<{
  navigateView: [view: 'all' | 'cinema' | 'starred']
}>()
</script>
