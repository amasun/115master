// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createJavInfoSources } from '../index'
import { JAV_SOURCE } from '../jav'
import { JavMenu } from '../javMenu'

vi.mock('$', () => ({
  GM_getValue: vi.fn(),
  GM_setValue: vi.fn(),
  GM_addValueChangeListener: vi.fn(),
}))

const JAVMENU_HTML = `<!DOCTYPE html>
<html>
<head>
  <link rel="canonical" href="https://javmenu.com/zh/XXX-AV-20846">
  <meta property="og:title" content="XXX-AV-20846 XXX-飯岡かなこ 青葉ちせ 天国に一番近い性救護施設 フルハイビジョン ＰＡＲＴ２">
  <meta property="og:image" content="https://c0.jdbstatic.com/covers/mk/MKKPR.jpg">
</head>
<body>
  <h1 class="display-5"><strong>XXX-飯岡かなこ 青葉ちせ 天国に一番近い性救護施設 フルハイビジョン ＰＡＲＴ２ 免费AV在线看</strong></h1>
  <div class="card-body">
    <div class="code d-flex mt-3"><span>番号:&nbsp;</span><a href="https://javmenu.com/zh/code/XXX">XXX</a><span>-AV</span></div>
    <div class="d-flex mt-1"><span>发佈于:&nbsp;</span><span>2013-03-08</span></div>
    <div class="d-flex mt-1"><span>时长:&nbsp;</span><span>41分钟</span></div>
    <div class="d-flex mt-1">
      <span>类别:&nbsp;</span>
      <div>
        <a class="genre" href="https://javmenu.com/zh/uncensored/genre/510">渔网裤袜</a>
        <a class="genre" href="https://javmenu.com/zh/uncensored/genre/524">戏剧</a>
      </div>
    </div>
    <div class="d-flex mt-1">
      <span>女优:&nbsp;</span>
      <div>
        <a class="actress" href="https://javmenu.com/zh/actor/0XWJ">青葉ちせ(無碼)</a>
        <a class="actress" href="https://javmenu.com/zh/actor/Gbb5">森沢かな</a>
      </div>
    </div>
  </div>
</body>
</html>`

describe('javMenu scraper & XXX-AV routing', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('parses XXX-AV-20846 detail page from JavMenu', async () => {
    const source = new JavMenu()
    vi.spyOn(source.request, 'get').mockResolvedValue({
      status: 200,
      text: async () => JAVMENU_HTML,
    } as any)

    const info = await source.getInfoByAvNumber('XXX-AV-20846')
    expect(info).toBeDefined()
    expect(info?.source).toBe(JAV_SOURCE.JAVMENU)
    expect(info?.avNumber).toBe('XXX-AV-20846')
    expect(info?.title).toBe('XXX-飯岡かなこ 青葉ちせ 天国に一番近い性救護施設 フルハイビジョン ＰＡＲＴ２')
    expect(info?.cover).toEqual({
      url: 'https://c0.jdbstatic.com/covers/mk/MKKPR.jpg',
      referer: 'https://javmenu.com/',
    })
    expect(info?.duration).toBe(41)
    expect(info?.date).toBeTypeOf('number')
    expect(info?.category).toEqual([
      { name: '渔网裤袜', url: 'https://javmenu.com/zh/uncensored/genre/510' },
      { name: '戏剧', url: 'https://javmenu.com/zh/uncensored/genre/524' },
    ])
    expect(info?.actors?.map(item => item.name)).toEqual(['青葉ちせ', '森泽佳奈'])
  })

  it('prioritizes JavMenu and 123AV for XXX-AV-* codes', () => {
    const sources = createJavInfoSources('XXX-AV-20846').map(item => item.source)
    expect(sources[0]).toBe(JAV_SOURCE.JAVMENU)
    expect(sources[1]).toBe(JAV_SOURCE.AV123)
    expect(sources).toContain(JAV_SOURCE.AVENTERTAINMENTS)
  })
})
