import { Logger } from '@115master/shared'
import PKG from '@/../package.json'

function shouldEnableQuietMode(): boolean {
  if (!import.meta.env.PROD) {
    return false
  }
  try {
    return typeof localStorage === 'undefined' || localStorage.getItem('115master_debug_log') !== '1'
  }
  catch {
    return true
  }
}

/**
 * 应用日志
 */
export class AppLogger extends Logger {
  constructor(...names: string[]) {
    super(PKG.name, ...names)
    if (shouldEnableQuietMode()) {
      this.enableQuietMode()
    }
  }
}

/**
 * 应用日志实例
 */
export const appLogger = new AppLogger()

// Re-export Logger for convenience
export { Logger } from '@115master/shared'
export type { ILogger } from '@115master/shared'
