import { describe, expect, it } from 'vitest'
import { parseM3u8MasterManifest } from './client.ts'

describe('parseM3u8MasterManifest', () => {
  it('解析普通无 EXT-X-MEDIA 的 m3u8 清单时不生成 masterManifest', () => {
    const m3u8 = `#EXTM3U
#EXT-X-STREAM-INF:BANDWIDTH=3000000,NAME="HD"
https://cdn.example.com/hd.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=8000000,NAME="UD"
https://cdn.example.com/ud.m3u8`

    const items = parseM3u8MasterManifest(m3u8, 'https://115.com/api/video/m3u8/abc.m3u8')
    expect(items).toHaveLength(2)
    expect(items[0]).toMatchObject({
      name: 'UD',
      quality: 1080,
      url: 'https://cdn.example.com/ud.m3u8',
    })
    expect(items[0]?.masterManifest).toBeUndefined()
  })

  it('保留关联的 #EXT-X-MEDIA 多音轨与字幕轨并转成绝对路径', () => {
    const m3u8 = `#EXTM3U
#EXT-X-VERSION:3
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="audio-hd",NAME="国语",LANGUAGE="zh",DEFAULT=YES,URI="/audio/zh.m3u8"
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="audio-hd",NAME="英语",LANGUAGE="en",DEFAULT=NO,URI="https://cdn.example.com/audio/en.m3u8"
#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="subs",NAME="中文字幕",LANGUAGE="zh",URI="/subs/zh.m3u8"
#EXT-X-STREAM-INF:BANDWIDTH=5000000,NAME="BD",AUDIO="audio-hd",SUBTITLES="subs"
/video/bd.m3u8`

    const items = parseM3u8MasterManifest(m3u8, 'https://115.com/api/video/m3u8/abc.m3u8')
    expect(items).toHaveLength(1)
    const item = items[0]!
    expect(item.name).toBe('BD')
    expect(item.quality).toBe(2160)
    expect(item.url).toBe('https://115.com/video/bd.m3u8')
    expect(item.masterManifest).toContain('#EXT-X-VERSION:3')
    expect(item.masterManifest).toContain('URI="https://115.com/audio/zh.m3u8"')
    expect(item.masterManifest).toContain('URI="https://cdn.example.com/audio/en.m3u8"')
    expect(item.masterManifest).toContain('URI="https://115.com/subs/zh.m3u8"')
    expect(item.masterManifest).toContain('https://115.com/video/bd.m3u8')
  })
})
