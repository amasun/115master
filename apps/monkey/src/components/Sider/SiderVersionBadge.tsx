import { defineComponent } from 'vue'
import { useToast } from '@/components'
import { useVersionUpdateCheck } from '@/utils/versionUpdate'

const SiderVersionBadge = defineComponent({
  name: 'SiderVersionBadge',
  setup() {
    const toast = useToast()
    const {
      currentVersion,
      latestVersion,
      hasUpdate,
      checking,
      checkForUpdate,
      openUpdateDownload,
    } = useVersionUpdateCheck()

    async function handleClick() {
      if (hasUpdate.value) {
        openUpdateDownload()
        return
      }
      const res = await checkForUpdate(true)
      if (res.failed) {
        toast.error('检查脚本更新失败，请稍后重试')
        return
      }
      if (res.hasUpdate && res.latestVersion) {
        toast.success(`发现新版本 v${res.latestVersion}，再次点击即可更新`)
        return
      }
      toast.info(`当前已是最新版本 v${currentVersion}`)
    }

    return () => {
      if (hasUpdate.value && latestVersion.value) {
        return (
          <button
            type="button"
            class="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#B6F508]/45 bg-[#B6F508]/12 px-2 py-0.5 text-[10px] font-semibold text-[#B6F508] tabular-nums transition-colors hover:bg-[#B6F508]/20"
            title={`当前 v${currentVersion} → 最新 v${latestVersion.value}，点击触发 Tampermonkey 一键更新`}
            onClick={handleClick}
          >
            <span class="size-1.5 animate-pulse rounded-full bg-[#B6F508]" aria-hidden="true" />
            <span>{`新版 v${latestVersion.value}`}</span>
          </button>
        )
      }

      return (
        <button
          type="button"
          class="text-base-content/40 hover:text-base-content/75 cursor-pointer px-1 text-[10px] tabular-nums transition-colors select-none"
          title="点击检查脚本更新"
          disabled={checking.value}
          onClick={handleClick}
        >
          {checking.value ? '检查中...' : `v${currentVersion}`}
        </button>
      )
    }
  },
})

export default SiderVersionBadge
