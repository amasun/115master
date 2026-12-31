import { expect, it } from 'vitest'
import { assToVtt, decodeSubtitleBlob, decodeSubtitleBytes, srtToVtt } from './index.ts'

it('srtToVtt', () => {
  expect(srtToVtt(`1
00:00:01,000 --> 00:00:04,000
Hello world`)).toBe(`WEBVTT\n\n00:00:01.000 --> 00:00:04.000\nHello world\n\n`)

  expect(srtToVtt(`not-a-timecode
00:00:01,000 --> 00:00:04,000
Hello world`)).toBe(`WEBVTT\n\n00:00:01.000 --> 00:00:04.000\nHello world\n\n`)

  expect(srtToVtt(`1
No timecode here
Hello world`)).toBe(`WEBVTT\n\n`)

  expect(srtToVtt('1\r\n00:00:01,000 --> 00:00:04,000\r\nWindows subtitle\r\n'))
    .toBe(`WEBVTT\n\n00:00:01.000 --> 00:00:04.000\nWindows subtitle\n\n`)
})

it('decodeSubtitleBytes 支持 UTF-8 / BOM / UTF-16 / GBK 中文字幕', () => {
  const sample = '1\n00:00:01,000 --> 00:00:03,000\n你好，世界\n'
  const utf8 = new TextEncoder().encode(sample)
  expect(decodeSubtitleBytes(utf8)).toBe(sample)

  const utf8Bom = new Uint8Array([0xEF, 0xBB, 0xBF, ...utf8])
  expect(decodeSubtitleBytes(utf8Bom)).toBe(sample)

  /** UTF-16LE BOM: FF FE + "1\n中" */
  const utf16Le = new Uint8Array([0xFF, 0xFE, 0x31, 0x00, 0x0A, 0x00, 0x2D, 0x4E])
  expect(decodeSubtitleBytes(utf16Le)).toBe('1\n中')

  /** UTF-16BE BOM: FE FF + "1\n中" */
  const utf16Be = new Uint8Array([0xFE, 0xFF, 0x00, 0x31, 0x00, 0x0A, 0x4E, 0x2D])
  expect(decodeSubtitleBytes(utf16Be)).toBe('1\n中')

  /** GBK / GB18030: "1\n00:00:01,000 --> 00:00:03,000\n中文字幕\n" */
  const header = new TextEncoder().encode('1\n00:00:01,000 --> 00:00:03,000\n')
  const gbkChinese = new Uint8Array([0xD6, 0xD0, 0xCE, 0xC4, 0xD7, 0xD6, 0xC4, 0xBB, 0x0A])
  const gbkBytes = new Uint8Array(header.length + gbkChinese.length)
  gbkBytes.set(header, 0)
  gbkBytes.set(gbkChinese, header.length)
  expect(decodeSubtitleBytes(gbkBytes)).toBe('1\n00:00:01,000 --> 00:00:03,000\n中文字幕\n')
})

it('decodeSubtitleBlob 支持 Blob 与仅含 text() 的回退对象', async () => {
  const header = new TextEncoder().encode('1\n00:00:01,000 --> 00:00:03,000\n')
  const gbkChinese = new Uint8Array([0xD6, 0xD0, 0xCE, 0xC4])
  const gbkBytes = new Uint8Array(header.length + gbkChinese.length)
  gbkBytes.set(header, 0)
  gbkBytes.set(gbkChinese, header.length)

  expect(await decodeSubtitleBlob(new Blob([gbkBytes]))).toBe('1\n00:00:01,000 --> 00:00:03,000\n中文')

  const mockBlob = { text: async () => '\uFEFF纯文本字幕' } as unknown as Blob
  expect(await decodeSubtitleBlob(mockBlob)).toBe('纯文本字幕')
})

it('assToVtt 支持标准 ASS 事件、特效标签、逗号正文与换行符', () => {
  const ass = `\uFEFF[Script Info]
Title: Test

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:01.05,0:00:04.50,Default,,0,0,0,,{\\an8\\pos(100,200)}你好，世界\\N第二行\\h空格
Dialogue: 0,0:00:05.00,0:00:06.00,Default,,0,0,0,,{\\fad(100,100)}
`
  expect(assToVtt(ass)).toBe(
    'WEBVTT\n\n00:00:01.050 --> 00:00:04.500\n你好，世界\n第二行 空格\n\n',
  )
})
