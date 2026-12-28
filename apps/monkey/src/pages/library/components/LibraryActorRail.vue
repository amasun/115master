<template>
  <!-- 桌面端紧邻主侧边栏右侧的演员快捷列表 rail2 -->
  <aside
    v-if="isVisible && !isMobile"
    aria-label="演员列表"
    class="ui-glass-panel ui-z-header sticky top-2 my-2 ml-2 flex h-[calc(100dvh-1rem)] w-60 shrink-0 flex-col overflow-hidden rounded-2xl max-sm:hidden"
  >
    <LibraryActorRailBody />
  </aside>

  <!-- 移动端底部抽屉 -->
  <Drawer
    v-if="isMobile"
    :open="isVisible"
    label="演员列表"
    placement="bottom"
    size="lg"
    style="--ui-drawer-size: min(80dvh, 44rem)"
    @update:open="store.setActorRailOpen"
  >
    <LibraryActorRailBody mobile />
  </Drawer>
</template>

<script setup lang="ts">
import { Drawer } from '@115master/ui'
import { useMediaQuery } from '@vueuse/core'
import { computed, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useMediaLibraryStore } from '@/store/mediaLibrary'
import LibraryActorRailBody from './LibraryActorRailBody.vue'

const store = useMediaLibraryStore()
const route = useRoute()
const isMobile = useMediaQuery('(max-width: 639px)')

const isVisible = computed(() =>
  store.actorRailOpen && route.name !== 'library-actors',
)

watch(
  [isVisible, () => store.libraryIndex.actorStats.length],
  ([visible, len]) => {
    if (visible && len > 0)
      store.ensureActorAvatarsMatched()
  },
  { immediate: true },
)
</script>
