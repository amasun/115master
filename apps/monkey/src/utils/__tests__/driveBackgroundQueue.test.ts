import { describe, expect, it } from 'vitest'
import { backgroundDriveQueueState, enqueueBackgroundDriveTask } from '../driveBackgroundQueue'

describe('driveBackgroundQueue', () => {
  it('限制并发上限并按队列顺序完成所有任务', async () => {
    let active = 0
    let maxActive = 0
    const completed: string[] = []

    const createDelayedTask = (id: string, delayMs: number) => async () => {
      active += 1
      maxActive = Math.max(maxActive, active)
      await new Promise(resolve => setTimeout(resolve, delayMs))
      active -= 1
      completed.push(id)
    }

    await Promise.all([
      enqueueBackgroundDriveTask('t1', createDelayedTask('t1', 20)),
      enqueueBackgroundDriveTask('t2', createDelayedTask('t2', 20)),
      enqueueBackgroundDriveTask('t3', createDelayedTask('t3', 10)),
      enqueueBackgroundDriveTask('t4', createDelayedTask('t4', 10)),
    ])

    expect(maxActive).toBeLessThanOrEqual(2)
    expect(completed).toHaveLength(4)
    expect(backgroundDriveQueueState.pendingCount).toBe(0)
    expect(backgroundDriveQueueState.runningCount).toBe(0)
  })

  it('单个任务抛出异常时不影响后续任务继续执行', async () => {
    const executed: string[] = []

    await Promise.all([
      enqueueBackgroundDriveTask('fail-task', async () => {
        throw new Error('模拟 115 接口异常')
      }),
      enqueueBackgroundDriveTask('ok-task', async () => {
        executed.push('ok')
      }),
    ])

    expect(executed).toEqual(['ok'])
    expect(backgroundDriveQueueState.runningCount).toBe(0)
    expect(backgroundDriveQueueState.pendingCount).toBe(0)
  })
})
