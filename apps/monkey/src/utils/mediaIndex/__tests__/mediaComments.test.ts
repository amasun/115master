// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import {
  mergeAndSortComments,
  parseDoubanCommentsHtml,
  parseFanzaReviewsHtml,
  parseJavDbReviewsHtml,
  parseJavLibraryCommentsHtml,
  parseMgStageReviewsHtml,
  parseTmdbReviewsJson,
} from '../mediaComments'

describe('mediaComments parsers', () => {
  it('parses JavDB review items with stars, author, date, and likes', () => {
    const html = `
      <div class="review-items">
        <div class="review-item">
          <div class="review-title">
            <strong>影迷A</strong>
            <span class="score-stars">
              <i class="icon-star"></i>
              <i class="icon-star"></i>
              <i class="icon-star"></i>
              <i class="icon-star"></i>
            </span>
            <span class="time">2025-11-20</span>
          </div>
          <div class="content">画面非常清晰，节奏紧凑。</div>
          <a class="like-button" href="/reviews/1">赞 18</a>
        </div>
      </div>
    `

    const items = parseJavDbReviewsHtml(html, 'https://javdb.com/v/abc/reviews/lastest')
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({
      source: 'JavDB',
      author: '影迷A',
      rating: 4,
      date: '2025-11-20',
      likes: 18,
      content: '画面非常清晰，节奏紧凑。',
    })
  })

  it('parses JavLibrary comments and strips BBCode quotes', () => {
    const html = `
      <div id="video_comments">
        <div class="comment">
          <span class="userid"><a href="/user/1">lib_user</a></span>
          <span class="date">2025-10-05 12:30</span>
          <span class="score">9</span>
          <div class="t">[quote=old]之前评论[/quote]\n经典之作，值得收藏！</div>
        </div>
      </div>
    `

    const items = parseJavLibraryCommentsHtml(html, 'https://www.javlibrary.com/cn/?v=javli123')
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({
      source: 'JavLibrary',
      author: 'lib_user',
      date: '2025-10-05',
      likes: 9,
      content: '经典之作，值得收藏！',
    })
  })

  it('parses MGStage and FANZA review items with normalized 0-5 ratings', () => {
    const mgHtml = `
      <div id="user_review">
        <div class="review_box">
          <h4 class="review_title">素晴らしい</h4>
          <span class="reviewer">太郎</span>
          <span class="review_date">2025/09/12</span>
          <span class="star_45"></span>
          <p class="review_text">構成がとても良かったです。</p>
        </div>
      </div>
    `
    const mgItems = parseMgStageReviewsHtml(mgHtml, 'https://www.mgstage.com/product/product_detail/SIRO-100/')
    expect(mgItems).toHaveLength(1)
    expect(mgItems[0]).toMatchObject({
      source: 'MGStage',
      title: '素晴らしい',
      author: '太郎',
      rating: 4.5,
      date: '2025-09-12',
    })

    const fanzaHtml = `
      <ul class="d-review__list">
        <li class="d-review__list__item">
          <div class="d-review__unit__title">最高でした</div>
          <div class="d-review__unit__user">花子</div>
          <div class="d-review__unit__postdate">2025-08-01</div>
          <span class="d-rating-50"></span>
          <p class="d-review__unit__comment">映像が綺麗です。</p>
          <span class="d-review__unit__helpful">12</span>
        </li>
      </ul>
    `
    const fanzaItems = parseFanzaReviewsHtml(fanzaHtml, 'https://www.dmm.co.jp/digital/videoa/-/detail/=/cid=abc001/')
    expect(fanzaItems).toHaveLength(1)
    expect(fanzaItems[0]).toMatchObject({
      source: 'FANZA',
      title: '最高でした',
      author: '花子',
      rating: 5,
      likes: 12,
      date: '2025-08-01',
    })
  })

  it('parses Douban short comments and TMDB JSON reviews', () => {
    const doubanHtml = `
      <div id="comments">
        <div class="comment-item">
          <div class="comment">
            <h3>
              <span class="comment-vote"><span class="votes">420</span></span>
              <span class="comment-info">
                <a href="/people/1">豆瓣网友</a>
                <span class="allstar40 rating" title="推荐"></span>
                <span class="comment-time" title="2024-06-18 20:00:00">2024-06-18</span>
              </span>
            </h3>
            <p class="comment-content"><span class="short">镜头语言非常克制，余韵悠长。</span></p>
          </div>
        </div>
      </div>
    `
    const doubanItems = parseDoubanCommentsHtml(doubanHtml, 'https://movie.douban.com/subject/12345/comments')
    expect(doubanItems).toHaveLength(1)
    expect(doubanItems[0]).toMatchObject({
      source: 'Douban',
      author: '豆瓣网友',
      rating: 4,
      likes: 420,
      date: '2024-06-18',
      content: '镜头语言非常克制，余韵悠长。',
    })

    const tmdbItems = parseTmdbReviewsJson({
      results: [
        {
          id: 'r1',
          author: 'critic',
          author_details: { name: 'Alex', rating: 9 },
          content: 'Great cinematography and pacing.',
          created_at: '2025-01-15T10:00:00.000Z',
          url: 'https://www.themoviedb.org/review/r1',
        },
      ],
    })
    expect(tmdbItems).toHaveLength(1)
    expect(tmdbItems[0]).toMatchObject({
      source: 'TMDB',
      author: 'Alex',
      rating: 4.5,
      date: '2025-01-15',
      content: 'Great cinematography and pacing.',
    })
  })

  it('deduplicates and sorts merged comments across smart, likes, and date modes', () => {
    const merged = mergeAndSortComments([
      {
        id: '1',
        source: 'TMDB',
        content: 'Nice movie with great soundtrack.',
        likes: 5,
        date: '2025-03-01',
      },
      {
        id: '2',
        source: 'Douban',
        content: '配乐和摄影都很出色，值得二刷。',
        likes: 30,
        rating: 4.5,
        date: '2025-02-01',
      },
      {
        id: '3',
        source: 'JavDB',
        content: '配乐和摄影都很出色，值得二刷！',
        likes: 1,
        date: '2025-04-01',
      },
    ], 'smart')

    expect(merged).toHaveLength(2)
    expect(merged[0]?.source).toBe('Douban')

    const byDate = mergeAndSortComments(merged, 'date')
    expect(byDate[0]?.source).toBe('TMDB')

    const byLikes = mergeAndSortComments(merged, 'likes')
    expect(byLikes[0]?.likes).toBe(30)
  })
})
