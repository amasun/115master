import { debounce, throttle } from 'lodash'
import { onUnmounted, shallowRef } from 'vue'
import { drive115 } from '@/utils/drive115Instance'

/**
 * 历史记录
 */
export function useDataHistory() {
  /** 是否初始化 */
  const isinit = shallowRef(false)
  /** 文件提取码 */
  const pickcode = shallowRef('')
  /** 最后播放时间 */
  const lastTime = shallowRef(0)
  /** 请求序号（防乱序覆盖） */
  let fetchSeq = 0

  /** 保存历史记录 */
  const postHistory = async (time: number) => {
    if (!isinit.value || !pickcode.value) {
      return
    }
    try {
      await drive115.file.updateFilesHistory({
        op: 'update',
        pick_code: pickcode.value,
        share_id: '0',
        category: '1',
        definition: '0',
        time,
      })
    }
    catch {
      // 忽略上报失败，避免未捕获异常
    }
  }

  /** 处理时间更新 */
  const handleTimeupdate = throttle((time: number) => {
    void postHistory(time)
  }, 5000)

  /** 处理跳转 */
  const handleSeek = debounce((time: number) => {
    void postHistory(time)
  }, 2000)

  /** 获取历史记录 */
  const fetch = async (_pickcode: string) => {
    const seq = ++fetchSeq
    pickcode.value = _pickcode
    try {
      const res = await drive115.file.getFilesHistory({
        fetch: 'one',
        pick_code: _pickcode,
        share_id: '0',
        category: '1',
      })
      if (seq !== fetchSeq || pickcode.value !== _pickcode) {
        return
      }
      if (!Number.isNaN(res.data.time)) {
        lastTime.value = Number(res.data.time ?? 0)
      }
    }
    finally {
      if (seq === fetchSeq && pickcode.value === _pickcode) {
        isinit.value = true
      }
    }
  }

  /** 清除 */
  const clear = () => {
    ++fetchSeq
    handleTimeupdate.cancel()
    handleSeek.cancel()
    isinit.value = false
    pickcode.value = ''
    lastTime.value = 0
  }

  onUnmounted(() => {
    ++fetchSeq
    handleTimeupdate.cancel()
    handleSeek.cancel()
    isinit.value = false
  })

  return {
    isinit,
    lastTime,
    handleTimeupdate,
    handleSeek,
    fetch,
    clear,
  }
}
