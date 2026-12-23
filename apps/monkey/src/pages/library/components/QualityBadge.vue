<template>
  <Tooltip :placement="placement" :open-delay="180">
    <span
      class="quality-badge"
      :class="[style.badgeClass, size === 'md' ? 'quality-badge-md' : 'quality-badge-sm']"
    >
      <Icon :name="I.QUALITY" size="custom" class="quality-badge-icon" />
      <span>{{ grade }}</span>
      <span class="quality-badge-sep" />
      <span>{{ score }}</span>
      <span v-if="showTierLabel" class="quality-badge-tier">{{ style.label }}</span>
    </span>
    <template #content>
      <div class="flex w-56 flex-col gap-1.5 p-0.5 text-left text-xs leading-relaxed">
        <div class="flex items-center justify-between gap-2 border-b border-white/10 pb-1">
          <span class="inline-flex items-center gap-1.5 font-semibold" :class="style.text">
            <Icon :name="I.QUALITY" class="text-sm" />
            <span>画质等级 {{ grade }} · {{ style.label }}</span>
          </span>
          <span class="font-mono font-bold tabular-nums">{{ score }} / 100</span>
        </div>
        <p v-if="multiVersion" class="text-[11px] opacity-80">
          多版本作品，显示当前最高画质分
        </p>
        <p v-if="qAt" class="text-[11px] opacity-70">
          评估日期：{{ qAt }}
        </p>
        <div class="flex flex-wrap items-center gap-x-2 gap-y-0.5 border-t border-white/10 pt-1 text-[10px] opacity-75">
          <span class="inline-flex items-center gap-1"><span class="size-1.5 rounded-full bg-amber-400" />S≥85 金</span>
          <span class="inline-flex items-center gap-1"><span class="size-1.5 rounded-full bg-slate-300" />A≥75 银</span>
          <span class="inline-flex items-center gap-1"><span class="size-1.5 rounded-full bg-orange-400" />B≥60 铜</span>
          <span class="inline-flex items-center gap-1"><span class="size-1.5 rounded-full bg-zinc-400" />C&lt;60 铁</span>
        </div>
        <p class="text-[10px] opacity-55">
          TOPIQ-NR 无参考抽帧评估
        </p>
      </div>
    </template>
  </Tooltip>
</template>

<script setup lang="ts">
import type { TooltipPlacement } from '@115master/ui'
import { Tooltip } from '@115master/ui'
import { computed } from 'vue'
import { I, Icon } from '@/icons'
import { getQualityGrade, QUALITY_GRADE_STYLE } from '@/utils/mediaIndex'

const props = withDefaults(defineProps<{
  score: number
  size?: 'sm' | 'md'
  showTierLabel?: boolean
  qAt?: string
  multiVersion?: boolean
  placement?: TooltipPlacement
}>(), {
  size: 'sm',
  showTierLabel: false,
  placement: 'top',
})

const grade = computed(() => getQualityGrade(props.score))
const style = computed(() => QUALITY_GRADE_STYLE[grade.value])
</script>
