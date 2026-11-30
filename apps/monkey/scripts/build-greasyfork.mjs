/**
 * 生成 Greasy Fork 发布变体。
 *
 * Greasy Fork 托管后会自动接管脚本更新，meta 中的 @downloadURL / @updateURL
 * 若保留会让部分脚本管理器绕过 GF 更新，导致双通道版本混乱。
 * 本脚本从 dist 产物中剥离这两行，输出 dist/115master-fusion.greasyfork.user.js。
 *
 * 用法：先 pnpm build，再 pnpm build:greasyfork
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const dist = fileURLToPath(new URL('../dist', import.meta.url))
const source = `${dist}/115master-fusion.user.js`
const target = `${dist}/115master-fusion.greasyfork.user.js`

if (!existsSync(source)) {
  console.error('[greasyfork] 未找到构建产物，请先运行 pnpm build')
  process.exit(1)
}

const code = readFileSync(source, 'utf8')
const stripped = code
  .split('\n')
  .filter(line => !/^\/\/ @downloadURL\b/.test(line) && !/^\/\/ @updateURL\b/.test(line))
  .join('\n')

if (stripped === code) {
  console.warn('[greasyfork] 产物中未发现 @downloadURL/@updateURL，原样输出')
}

writeFileSync(target, stripped)
const version = code.match(/^\/\/ @version[ \t]+(\S.*)$/m)?.[1] ?? 'unknown'
console.log(`[greasyfork] 已生成 ${target} (v${version})`)
