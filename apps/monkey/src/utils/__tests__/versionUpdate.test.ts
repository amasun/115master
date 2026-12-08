import { describe, expect, it, vi } from 'vitest'
import {
  compareSemver,
  isNewerVersion,
  parseUserscriptMetaVersion,
} from '../versionUpdate'

vi.mock('@/utils/request/gmRequest', () => ({
  GMRequest: class {},
}))

describe('versionUpdate', () => {
  it('parses @version from userscript metadata block', () => {
    const meta = [
      '// ==UserScript==',
      '// @name         115master fusion+',
      '// @version      2.8.29',
      '// @description  demo',
      '// ==/UserScript==',
    ].join('\n')

    expect(parseUserscriptMetaVersion(meta)).toBe('2.8.29')
    expect(parseUserscriptMetaVersion('// @name test')).toBeNull()
  })

  it('compares semver versions including prerelease tags', () => {
    expect(compareSemver('2.8.29', '2.8.28')).toBe(1)
    expect(compareSemver('v2.9.0', '2.8.99')).toBe(1)
    expect(compareSemver('3.0.0', '2.9.9')).toBe(1)
    expect(compareSemver('2.8.28', '2.8.28')).toBe(0)
    expect(compareSemver('2.8.27', '2.8.28')).toBe(-1)

    expect(compareSemver('2.8.29', '2.8.29-beta.1')).toBe(1)
    expect(compareSemver('2.8.29-beta.2', '2.8.29-beta.1')).toBe(1)
    expect(compareSemver('2.8.29-beta.1', '2.8.29')).toBe(-1)

    expect(isNewerVersion('2.8.29', '2.8.28')).toBe(true)
    expect(isNewerVersion('2.8.28', '2.8.28')).toBe(false)
    expect(isNewerVersion('2.8.27', '2.8.28')).toBe(false)
  })
})
