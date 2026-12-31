// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import {
  hasActorBioDetails,
  isLikelyWesternActorName,
  mergeActorProfileAliases,
  parseAvBaseActorProfile,
  parseBoobpediaActorProfile,
  parseIafdActorProfile,
  parseIafdSearchUrl,
  parseJavBusActorProfile,
  parseJavDbActorProfile,
  parseMinnanoActorProfile,
  parsePornhubActorProfile,
  parseWikipediaActorProfile,
  parseXslistActorProfile,
} from '../actorProfileFetcher'

describe('parseJavBusActorProfile', () => {
  it('解析完整的 JavBus 演员个人资料页 HTML', () => {
    const html = `
      <div class="avatar-box">
        <div class="photo-frame">
          <img src="/pics/actress/abc_a.jpg" title="三上悠亜">
        </div>
        <div class="photo-info">
          <span class="pb10">三上悠亜</span>
          <p>生日: 1993-08-16</p>
          <p>年齡: 31</p>
          <p>身高: 159cm</p>
          <p>罩杯: F</p>
          <p>胸圍: 83cm</p>
          <p>腰圍: 57cm</p>
          <p>臀圍: 88cm</p>
          <p>出生地: 愛知県</p>
          <p>愛好: ダンス、ショッピング</p>
          <p>別名: 鬼頭桃菜、三上悠亜</p>
        </div>
      </div>
    `

    const profile = parseJavBusActorProfile(
      html,
      '三上悠亜',
      '三上悠亜',
      'https://www.javbus.com/star/abc',
      1700000000000,
    )

    expect(profile).toEqual({
      actorKey: '三上悠亜',
      name: '三上悠亜',
      avatarUrl: 'https://www.javbus.com/pics/actress/abc_a.jpg',
      birthday: '1993-08-16',
      age: '31',
      height: '159cm',
      cup: 'F',
      bust: '83cm',
      waist: '57cm',
      hips: '88cm',
      birthplace: '愛知県',
      hobby: 'ダンス、ショッピング',
      aliases: ['鬼頭桃菜'],
      profileUrl: 'https://www.javbus.com/star/abc',
      source: 'javbus',
      updatedAt: 1700000000000,
    })
  })

  it('忽略 nowprinting 占位头像并在简体标签下正确解析', () => {
    const html = `
      <div class="avatar-box">
        <div class="photo-frame">
          <img src="/pics/actress/nowprinting.gif">
        </div>
        <div class="photo-info">
          <span class="pb10">测试演员</span>
          <p>年龄：25</p>
          <p>胸围：85cm</p>
          <p>腰围：58cm</p>
          <p>臀围：86cm</p>
          <p>爱好：旅行</p>
        </div>
      </div>
    `

    const profile = parseJavBusActorProfile(html, '测试演员', '测试演员', undefined, 1700000000001)
    expect(profile).toEqual({
      actorKey: '测试演员',
      name: '测试演员',
      age: '25',
      bust: '85cm',
      waist: '58cm',
      hips: '86cm',
      hobby: '旅行',
      aliases: [],
      source: 'javbus',
      updatedAt: 1700000000001,
    })
  })

  it('在缺少 .avatar-box 或无任何有效资料字段时返回 null', () => {
    expect(parseJavBusActorProfile('', 'a', 'A')).toBeNull()
    expect(parseJavBusActorProfile('<div>empty</div>', 'a', 'A')).toBeNull()
    expect(parseJavBusActorProfile(`
      <div class="avatar-box">
        <div class="photo-frame"><img src="/pics/actress/nowprinting.gif"></div>
        <div class="photo-info"><span class="pb10">无资料</span></div>
      </div>
    `, 'a', 'A')).toBeNull()
  })

  it('剥离 JavBus .pb10 内嵌套的「有碼」按钮与角标文本', () => {
    const html = `
      <div class="avatar-box">
        <div class="photo-frame"><img src="/pics/actress/abc_a.jpg"></div>
        <div class="photo-info">
          <span class="pb10">三上悠亜 <button class="btn btn-xs btn-primary">有碼</button></span>
          <p>身高: 159cm</p>
        </div>
      </div>
    `
    const profile = parseJavBusActorProfile(html, '三上悠亚', '三上悠亚有码', undefined, 1700000000002)
    expect(profile?.name).toBe('三上悠亜')
  })
})

describe('parseAvBaseActorProfile', () => {
  it('从 AVBASE __NEXT_DATA__ 解析演员资料与别名', () => {
    const html = `
      <html>
        <head><meta property="og:image" content="https://www.avbase.net/fallback.jpg"></head>
        <body>
          <h1>三上悠亜</h1>
          <script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
            props: {
              pageProps: {
                talent: {
                  name: '三上悠亜',
                  image_url: 'https://pics.dmm.co.jp/mono/actjpgs/mikami_yua.jpg',
                  meta: {
                    birthday: '1993-08-16',
                    height: 159,
                    cup: 'F',
                    bust: 83,
                    waist: 57,
                    hip: 88,
                    prefectures: '愛知県',
                    hobby: 'ダンス',
                  },
                  actors: [
                    { name: '鬼頭桃菜' },
                    { name: '三上悠亜' },
                  ],
                },
              },
            },
          })}</script>
        </body>
      </html>
    `

    const profile = parseAvBaseActorProfile(
      html,
      '三上悠亜',
      '三上悠亜',
      'https://www.avbase.net/talents/%E4%B8%89%E4%B8%8A%E6%82%A0%E4%BA%9C',
      1700000000003,
    )

    expect(profile).toEqual({
      actorKey: '三上悠亜',
      name: '三上悠亜',
      avatarUrl: 'https://pics.dmm.co.jp/mono/actjpgs/mikami_yua.jpg',
      birthday: '1993-08-16',
      height: '159cm',
      cup: 'F',
      bust: '83cm',
      waist: '57cm',
      hips: '88cm',
      birthplace: '愛知県',
      hobby: 'ダンス',
      aliases: ['鬼頭桃菜'],
      profileUrl: 'https://www.avbase.net/talents/%E4%B8%89%E4%B8%8A%E6%82%A0%E4%BA%9C',
      source: 'avbase',
      updatedAt: 1700000000003,
    })
  })
})

describe('parseMinnanoActorProfile', () => {
  it('从 MINNANO-AV 表格解析三围、生日、出身地与别名', () => {
    const html = `
      <div class="act-profile">
        <h1>三上悠亜（みかみゆあ）</h1>
        <div class="thumb"><img src="/actress_img/mikami.jpg"></div>
        <table>
          <tr><th>生年月日</th><td>1993年08月16日（31歳）</td></tr>
          <tr><th>サイズ</th><td>T159 B83(Fカップ) W57 H88</td></tr>
          <tr><th>出身地</th><td>愛知県</td></tr>
          <tr><th>趣味</th><td>ダンス、ショッピング</td></tr>
          <tr><th>別名</th><td>鬼頭桃菜</td></tr>
        </table>
      </div>
    `

    const profile = parseMinnanoActorProfile(
      html,
      '三上悠亜',
      '三上悠亜',
      'https://www.minnano-av.com/actress12345.html',
      1700000000004,
    )

    expect(profile).toEqual({
      actorKey: '三上悠亜',
      name: '三上悠亜',
      avatarUrl: 'https://www.minnano-av.com/actress_img/mikami.jpg',
      birthday: '1993年08月16日',
      height: '159cm',
      cup: 'F',
      bust: '83cm',
      waist: '57cm',
      hips: '88cm',
      birthplace: '愛知県',
      hobby: 'ダンス、ショッピング',
      aliases: ['鬼頭桃菜'],
      profileUrl: 'https://www.minnano-av.com/actress12345.html',
      source: 'minnano-av',
      updatedAt: 1700000000004,
    })
  })
})

describe('mergeActorProfileAliases', () => {
  it('merges extra aliases and missing fields onto JavBus base profile without duplicating canonical name', () => {
    const base = {
      actorKey: '三上悠亜',
      name: '三上悠亜',
      height: '159cm',
      aliases: [],
      source: 'javbus' as const,
      updatedAt: 100,
    }
    const extra = {
      actorKey: '三上悠亜',
      name: '鬼頭桃菜',
      birthday: '1993-08-16',
      aliases: ['三上悠亜', '松崎桃菜'],
      source: 'avbase' as const,
      updatedAt: 200,
    }

    const merged = mergeActorProfileAliases(base, extra)
    expect(merged.aliases).toEqual(['鬼頭桃菜', '松崎桃菜'])
    expect(merged.birthday).toBe('1993-08-16')
    expect(merged.height).toBe('159cm')
    expect(merged.aliasesEnriched).toBe(true)
  })
})

describe('fallback actor profile parsers & bio completion', () => {
  it('parses XSList actor profile HTML', () => {
    const html = `
      <div class="model-info">
        <h1>三上悠亜 - 个人资料</h1>
        <img src="/uploads/model/mikami.jpg">
        <p>出生：1993-08-16</p>
        <p>身高：159cm</p>
        <p>三围：B83 / W57 / H88 (F cup)</p>
        <p>出生地：日本爱知县</p>
        <p>别名：鬼頭桃菜</p>
      </div>
    `
    const profile = parseXslistActorProfile(html, '三上悠亜', '三上悠亜', 'https://xslist.org/zh/model/123', 1700000000010)
    expect(profile).toMatchObject({
      actorKey: '三上悠亜',
      name: '三上悠亜',
      avatarUrl: 'https://xslist.org/uploads/model/mikami.jpg',
      birthday: '1993-08-16',
      height: '159cm',
      cup: 'F',
      bust: '83cm',
      waist: '57cm',
      hips: '88cm',
      birthplace: '日本爱知县',
      aliases: ['鬼頭桃菜'],
      source: 'xslist',
    })
  })

  it('parses JavDB actor profile HTML', () => {
    const html = `
      <div class="actor-section">
        <span class="actor-section-name">三上悠亜, 鬼頭桃菜</span>
        <div class="section-meta">别名: 松崎桃菜</div>
        <div class="avatar"><img src="https://c0.jdbstatic.com/avatars/mikami.jpg"></div>
      </div>
    `
    const profile = parseJavDbActorProfile(html, '三上悠亜', '三上悠亜', 'https://javdb.com/actors/abc', 1700000000011)
    expect(profile).toEqual({
      actorKey: '三上悠亜',
      name: '三上悠亜',
      avatarUrl: 'https://c0.jdbstatic.com/avatars/mikami.jpg',
      aliases: ['鬼頭桃菜', '松崎桃菜'],
      profileUrl: 'https://javdb.com/actors/abc',
      source: 'javdb',
      updatedAt: 1700000000011,
    })
    expect(hasActorBioDetails(profile)).toBe(false)
  })

  it('parses Wikipedia actor Infobox HTML and rejects unrelated articles', () => {
    const wikiHtml = `
      <table class="infobox">
        <tr><th colspan="2">三上悠亜</th></tr>
        <tr><td colspan="2"><img src="//upload.wikimedia.org/wikipedia/commons/mikami.jpg"></td></tr>
        <tr><th>生年月日</th><td>1993年8月16日（31歳）</td></tr>
        <tr><th>出身地</th><td>日本・愛知県[1]</td></tr>
        <tr><th>身長</th><td>159 cm</td></tr>
        <tr><th>スリーサイズ</th><td>83 - 57 - 88 cm</td></tr>
        <tr><th>ブラのサイズ</th><td>Fカップ</td></tr>
        <tr><th>別名</th><td>鬼頭桃菜</td></tr>
      </table>
    `
    const profile = parseWikipediaActorProfile(
      wikiHtml,
      '三上悠亜',
      '三上悠亜',
      'https://ja.wikipedia.org/wiki/%E4%B8%89%E4%B8%8A%E6%82%A0%E4%BA%9C',
      1700000000012,
    )
    expect(profile).toMatchObject({
      name: '三上悠亜',
      avatarUrl: 'https://upload.wikimedia.org/wikipedia/commons/mikami.jpg',
      birthday: '1993-08-16',
      age: '31岁',
      height: '159cm',
      cup: 'F',
      bust: '83cm',
      waist: '57cm',
      hips: '88cm',
      birthplace: '日本・愛知県',
      aliases: ['鬼頭桃菜'],
      source: 'wikipedia',
    })
    expect(hasActorBioDetails(profile)).toBe(true)

    const unrelated = `
      <table class="infobox">
        <tr><th>名称</th><td>某种植物</td></tr>
        <tr><th>分布</th><td>东亚</td></tr>
      </table>
    `
    expect(parseWikipediaActorProfile(unrelated, '植物', '植物')).toBeNull()
  })

  it('identifies Western actor names and parses Boobpedia / Pornhub / IAFD profiles', () => {
    expect(isLikelyWesternActorName('Eva Elfie')).toBe(true)
    expect(isLikelyWesternActorName('三上悠亜')).toBe(false)

    const boobpediaHtml = `
      <table class="infobox">
        <tr><th colspan="2">Eva Elfie</th></tr>
        <tr><td colspan="2"><img src="/wiki/images/thumb/8/8c/Eva_Elfie.jpg/240px-Eva_Elfie.jpg"></td></tr>
        <tr><th>Also known as</th><td>Tiny Teen, Lady Jaye</td></tr>
        <tr><th>Born</th><td>May 27, 2000 (2000-05-27) (age 26) Russia</td></tr>
        <tr><th>Height</th><td>165 cm</td></tr>
        <tr><th>Measurements</th><td>32B-24-35</td></tr>
        <tr><th>Cup size</th><td>32B</td></tr>
      </table>
    `
    const boobpediaProfile = parseBoobpediaActorProfile(
      boobpediaHtml,
      'eva elfie',
      'Eva Elfie',
      'https://www.boobpedia.com/boobs/Eva_Elfie',
      1700000000020,
    )
    expect(boobpediaProfile).toMatchObject({
      name: 'Eva Elfie',
      avatarUrl: 'https://www.boobpedia.com/wiki/images/thumb/8/8c/Eva_Elfie.jpg/240px-Eva_Elfie.jpg',
      birthday: '2000-05-27',
      age: '26岁',
      height: '165cm',
      cup: 'B',
      bust: '32',
      waist: '24',
      hips: '35',
      aliases: ['Tiny Teen', 'Lady Jaye'],
      source: 'boobpedia',
    })

    const pornhubHtml = `
      <div class="nameSubscribe"><h1>Eva Elfie</h1></div>
      <img id="getAvatar" src="https://ei.phncdn.com/pics/users/eva.jpg">
      <div class="infoPiece">Birth Place: Russia</div>
      <div class="infoPiece">Height: 165 cm</div>
      <div class="infoPiece">Measurements: 32-24-35</div>
    `
    const pornhubProfile = parsePornhubActorProfile(
      pornhubHtml,
      'eva elfie',
      'Eva Elfie',
      'https://www.pornhub.com/pornstar/eva-elfie',
      1700000000021,
    )
    expect(pornhubProfile).toMatchObject({
      name: 'Eva Elfie',
      avatarUrl: 'https://ei.phncdn.com/pics/users/eva.jpg',
      birthplace: 'Russia',
      height: '165 cm',
      bust: '32',
      waist: '24',
      hips: '35',
      source: 'pornhub',
    })

    const iafdSearchHtml = `
      <table id="tblFem">
        <tr><td><a href="person.rme/id=123/eva-elfie.htm">Eva Elfie</a></td></tr>
      </table>
    `
    expect(parseIafdSearchUrl(iafdSearchHtml, ['Eva Elfie']))
      .toBe('https://www.iafd.com/person.rme/id=123/eva-elfie.htm')

    const iafdDetailHtml = `
      <h1>Eva Elfie</h1>
      <div id="headshot"><img src="https://www.iafd.com/graphics/headshots/eva.jpg"></div>
      <p class="bioheading">Birthday</p><p class="biodata">May 27, 2000</p>
      <p class="bioheading">Birthplace</p><p class="biodata">Omsk, Russia</p>
      <p class="bioheading">Height</p><p class="biodata">165 cm</p>
      <p class="bioheading">Performer AKA</p><p class="biodata">Lady Jaye, Tiny Teen</p>
    `
    const iafdProfile = parseIafdActorProfile(
      iafdDetailHtml,
      'eva elfie',
      'Eva Elfie',
      'https://www.iafd.com/person.rme/id=123/eva-elfie.htm',
      1700000000022,
    )
    expect(iafdProfile).toMatchObject({
      name: 'Eva Elfie',
      avatarUrl: 'https://www.iafd.com/graphics/headshots/eva.jpg',
      birthday: 'May 27, 2000',
      birthplace: 'Omsk, Russia',
      height: '165 cm',
      aliases: ['Lady Jaye', 'Tiny Teen'],
      source: 'iafd',
    })
  })
})
