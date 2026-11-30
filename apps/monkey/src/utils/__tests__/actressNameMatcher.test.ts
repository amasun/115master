import { describe, expect, it } from 'vitest'
import { ActressNameMatcher, cleanActorName, dedupeMediaActors, extractActorNameVariants } from '../actressNameMatcher'

const matcher = new ActressNameMatcher([
  '大橋未久',
  '大橋未久-2',
  '美谷朱音',
  '美谷朱里',
  '明里',
  '明里つむぎ',
  '桜井彩',
  'Julia',
  'Mia',
  'さくら',
  '葵-2',
])

describe('actressNameMatcher', () => {
  it.each([
    ['大橋未久', '大橋未久'],
    ['大桥未久', '大橋未久'],
    ['大桥未久无码全集', '大橋未久'],
    ['美谷朱音 朱可人', '美谷朱音'],
    ['[合集]櫻井彩 2019', '桜井彩'],
    ['明里つむぎ 合集', '明里つむぎ'],
    ['合集 明里', '明里'],
    ['JULIA 合集', 'Julia'],
    ['葵', '葵-2'],
    ['大桥未久/美谷朱音', '大橋未久'],
    ['朱可人/美谷朱音', '美谷朱音'],
    ['明里／朱可人', '明里'],
    ['朱可人、Julia', 'Julia'],
  ])('%s -> %s', (title, expected) => {
    expect(matcher.match(title)).toBe(expected)
  })

  it.each([
    '光明里的故事',
    'Juliana 合集',
    'Mia 合集',
    'さくらんぼ',
    '普通文件夹',
    '',
  ])('%s 不匹配', (title) => {
    expect(matcher.match(title)).toBeUndefined()
  })

  describe('matchName 渐进式缩位降级', () => {
    it('完整命中：精确匹配或忽略写法差异', () => {
      expect(matcher.matchName('美谷朱音')).toBe('美谷朱音')
      expect(matcher.matchName('大桥未久')).toBe('大橋未久')
      expect(matcher.matchName('明里')).toBe('明里')
      expect(matcher.matchName('Julia')).toBe('Julia')
    })

    it('一级降级：去掉末位搜索命中（如 1234 -> 123）', () => {
      // 库中没有「美谷朱X」，去掉末位搜「美谷朱」，命中「美谷朱音」
      expect(matcher.matchName('美谷朱X')).toBe('美谷朱音')
      // 库中没有「大桥未美」，去掉末位搜「大桥未」，命中「大橋未久」
      expect(matcher.matchName('大桥未美')).toBe('大橋未久')
    })

    it('二级降级：继续去位搜索命中第一候选（如 1234 -> 12）', () => {
      // 库中没有「美谷XX」和「美谷X」，继续去位搜「美谷」，取第一候选「美谷朱音」
      expect(matcher.matchName('美谷XX')).toBe('美谷朱音')
      // 去位至「明里」，完全相等的「明里」优先于「明里つむぎ」
      expect(matcher.matchName('明里XX')).toBe('明里')
    })

    it('全部失败：无候选或长度越界时返回 undefined', () => {
      expect(matcher.matchName('某某XX')).toBeUndefined()
      // 文本过长（如标题、无码全集等长关键词）不做缩位降级，避免误匹配
      expect(matcher.matchName('大桥未久无码全集')).toBeUndefined()
      // 2位去掉末位只剩1位，低于 MIN_FUZZY_LENGTH (2)
      expect(matcher.matchName('葵X')).toBeUndefined()
      expect(matcher.matchName('')).toBeUndefined()
    })

    it('searchCandidates 候选列表按规则排序', () => {
      // 「美谷」前缀匹配多个候选，保持收录顺序，首项为第一候选
      expect(matcher.searchCandidates('美谷')).toEqual(['美谷朱音', '美谷朱里'])
      // 「明里」完全匹配排在第一位，前缀匹配「明里つむぎ」排在后面
      expect(matcher.searchCandidates('明里')).toEqual(['明里', '明里つむぎ'])
      expect(matcher.searchCandidates('未知')).toEqual([])
      expect(matcher.searchCandidates('a')).toEqual([])
    })
  })

  describe('cleanActorName', () => {
    it('strips trailing site category badges and preserves pure actress names', () => {
      expect(cleanActorName('三上悠亚有码')).toBe('三上悠亚')
      expect(cleanActorName('三上悠亜 有碼')).toBe('三上悠亜')
      expect(cleanActorName('三上悠亚 [有码]')).toBe('三上悠亚')
      expect(cleanActorName('橋本ありな 無碼')).toBe('橋本ありな')
      expect(cleanActorName('三上悠亚 ♀')).toBe('三上悠亚')
      expect(cleanActorName('白桃はな (12)')).toBe('白桃はな')
      expect(cleanActorName('明里つむぎ')).toBe('明里つむぎ')
      expect(cleanActorName('Julia')).toBe('Julia')
      expect(cleanActorName('森泽佳奈 (饭冈佳奈子)')).toBe('森泽佳奈')
      expect(cleanActorName('森泽佳奈 (饭冈佳奈子) (森沢かな（飯岡かなこ）)')).toBe('森泽佳奈')
    })

    it('extracts primary and nested parenthetical aliases in order', () => {
      expect(extractActorNameVariants('森泽佳奈 (饭冈佳奈子) (森沢かな（飯岡かなこ）)')).toEqual([
        '森泽佳奈',
        '饭冈佳奈子',
        '森沢かな',
        '飯岡かなこ',
      ])
    })

    it('matches primary or parenthetical alias in ActressNameMatcher and deduplicates actors', () => {
      const aliasMatcher = new ActressNameMatcher(['森沢かな', '飯岡かなこ'])
      expect(aliasMatcher.matchName('森泽佳奈 (飯岡かなこ)')).toBe('森沢かな')
      expect(aliasMatcher.matchName('森泽佳奈 (饭冈佳奈子) (森沢かな（飯岡かなこ）)')).toBe('森沢かな')
      expect(new ActressNameMatcher(['飯岡かなこ']).matchName('森泽佳奈 (飯岡かなこ)')).toBe('飯岡かなこ')

      const deduped = dedupeMediaActors([
        { name: '森泽佳奈 (饭冈佳奈子) (森沢かな（飯岡かなこ）)', url: '/star/1' },
        { name: '横山大辅', sex: 0 },
        { name: '森泽佳奈 (饭冈佳奈子)', avatarUrl: 'https://example.com/a.jpg' },
      ])
      expect(deduped).toEqual([
        { name: '森泽佳奈', url: '/star/1', avatarUrl: 'https://example.com/a.jpg', avatarReferer: undefined, sex: undefined },
        { name: '横山大辅', sex: 0 },
      ])
    })

    it('merges all canonical former names of 森泽佳奈 and matches avatars across them', () => {
      const formerNames = [
        '森泽佳奈',
        '森沢かな',
        '饭冈佳奈子',
        '飯岡かなこ',
        '饭冈加奈子',
        '藤原辽子',
        '藤原遼子',
        '饭岛恭子',
        '飯島恭子',
        '富美子',
        '浅仓彩菜',
        '浅倉彩菜',
        '冲田梨乃',
        '沖田梨乃',
      ]
      for (const name of formerNames)
        expect(cleanActorName(name)).toBe('森泽佳奈')

      const deduped = dedupeMediaActors([
        { name: '饭冈佳奈子', url: '/star/1' },
        { name: '藤原遼子' },
        { name: '饭岛恭子' },
        { name: '富美子' },
        { name: '浅倉彩菜' },
        { name: '冲田梨乃', avatarUrl: 'https://example.com/kana.jpg' },
      ])
      expect(deduped).toEqual([
        { name: '森泽佳奈', url: '/star/1', avatarUrl: 'https://example.com/kana.jpg', avatarReferer: undefined, sex: undefined },
      ])

      const kanaMatcher = new ActressNameMatcher(['森沢かな'])
      expect(kanaMatcher.matchName('森泽佳奈')).toBe('森沢かな')
      expect(kanaMatcher.matchName('冲田梨乃')).toBe('森沢かな')
      expect(kanaMatcher.matchName('富美子')).toBe('森沢かな')
    })
  })
})
