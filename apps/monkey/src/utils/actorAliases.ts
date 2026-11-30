/** 演员规范名与曾用名/艺名映射组 */
export interface CanonicalActorAliasGroup {
  /** 统一展示的规范艺名 */
  canonical: string
  /** 需要合并到规范艺名的曾用名、假名或繁简/异体写法 */
  aliases: readonly string[]
}

/**
 * 特殊演员归一化映射表：
 * 将同一位演员公开记录的多个曾用名/艺名合并为同一个规范演员条目。
 */
export const CANONICAL_ACTOR_ALIAS_GROUPS: readonly CanonicalActorAliasGroup[] = [
  {
    canonical: '森泽佳奈',
    aliases: [
      '森沢かな',
      '森澤佳奈',
      '森泽加奈',
      '饭冈佳奈子',
      '飯岡かなこ',
      '饭冈加奈子',
      '飯岡佳奈子',
      '飯岡加奈子',
      '藤原辽子',
      '藤原遼子',
      '饭岛恭子',
      '飯島恭子',
      '富美子',
      '浅仓彩菜',
      '浅倉彩菜',
      '淺倉彩菜',
      '冲田梨乃',
      '沖田梨乃',
    ],
  },
]
