import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

export const PACKAGE_ROOT = path.resolve(__dirname, '../..')

/** 读取包内 config/scoring.json（唯一配置源，无任何包外引用） */
export function loadScoringConfig(configPath = path.join(PACKAGE_ROOT, 'config', 'scoring.json')) {
  return JSON.parse(fs.readFileSync(configPath, 'utf8'))
}
