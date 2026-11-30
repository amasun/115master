import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import { FILES_RE, json } from '../../support'
import { EPISODES, setupVideo, showControls, sider, videoUrl, watch } from './support'

/** 桌面端内联侧边播放列表面板（压缩画面宽度，无遮罩） */
function playlistSide(page: Page) {
  return page.locator('[data-app-playlist-side]')
}

/** 播放列表：侧边栏渲染、点击切换、上一集/下一集 */
test.describe('播放列表', () => {
  test('小屏使用底部 Drawer，sm 起切换为内联侧边面板', async ({ page }) => {
    const errors = watch(page)
    await setupVideo(page)
    await page.goto(videoUrl(EPISODES[0].pc))

    await page.locator('[data-app-playlist-trigger]').click()
    const drawer = sider(page)
    const panel = drawer.locator('[data-ui-drawer-panel]')
    const handle = drawer.locator('[data-ui-drawer-drag-handle]')
    const header = drawer.locator('[data-app-playlist-header]')
    const cover = drawer.locator('.aspect-video').first()

    for (const width of [390, 639]) {
      await page.setViewportSize({ width, height: 900 })
      await expect(drawer).toHaveAttribute('data-ui-drawer-placement', 'bottom')
      await expect(handle).toBeVisible()
      await expect.poll(async () => {
        const box = await panel.boundingBox()
        return box && {
          bottom: Math.round(box.y + box.height),
          height: Math.round(box.height),
          width: Math.round(box.width),
        }
      }).toEqual({ bottom: 900, height: 512, width })
      await expect(drawer).toHaveAttribute('data-ui-drawer-overlay-handle', '')
      await expect.poll(async () => {
        const [panelBox, handleBox, headerBox] = await Promise.all([
          panel.boundingBox(),
          handle.boundingBox(),
          header.boundingBox(),
        ])
        if (!panelBox || !handleBox || !headerBox)
          return null
        return {
          handleHeight: Math.round(handleBox.height),
          handleInset: Math.round(handleBox.y - panelBox.y),
          headerHeight: Math.round(headerBox.height),
          headerOffset: Math.round(headerBox.y - handleBox.y),
        }
      }).toEqual({
        handleHeight: 20,
        handleInset: 1,
        headerHeight: 84,
        headerOffset: 0,
      })
    }

    await expect.poll(async () => Math.round((await cover.boundingBox())?.width ?? 0)).toBe(160)

    /**
     * ≥sm：底部 Drawer 卸载，改为内联侧边面板；画面压缩而非被遮罩
     */
    const player = page.locator('[data-app-video-player]')
    for (const width of [640, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 })
      await expect(drawer).toHaveCount(0)
      await expect(playlistSide(page)).toBeVisible()
      /**
       * 面板固定 22rem（352px）靠右，页面左右留白 px-8；
       * 面板高度不超过视口（长列表内部滚动），播放器完整位于画面内
       */
      await expect.poll(async () => {
        const [playerBox, sideBox] = await Promise.all([
          player.boundingBox(),
          playlistSide(page).boundingBox(),
        ])
        if (!playerBox || !sideBox)
          return false
        // 覆盖打开过渡动画的中间态，等待几何稳定
        return Math.round(playerBox.width) === width - 64 - 352
          && Math.round(sideBox.width) === 352
          && Math.round(sideBox.x + sideBox.width) === width - 32
          && Math.round(sideBox.height) <= 900
          && Math.round(playerBox.y) >= 0
          && Math.round(playerBox.y + playerBox.height) <= 900
      }).toBe(true)
    }

    await expect.poll(async () => Math.round((await page.locator('[data-app-playlist-side] .aspect-video').first().boundingBox())?.width ?? 0)).toBe(200)
    expect(errors).toEqual([])
  })

  test('侧边面板渲染列表并压缩画面宽度，关闭后画面恢复', async ({ page }) => {
    const errors = watch(page)
    await setupVideo(page)
    await page.goto(videoUrl(EPISODES[0].pc))

    const player = page.locator('[data-app-video-player]')
    const trigger = page.locator('[data-app-playlist-trigger]')
    const before = await player.boundingBox()

    if (!before)
      throw new Error('播放器缺少可测量几何。')

    await expect(playlistSide(page)).toHaveCount(0)
    await trigger.click()
    const side = playlistSide(page)
    await expect(side).toBeVisible()
    // 非模态内联面板：无 Drawer 玻璃面板与遮罩
    await expect(sider(page)).toHaveCount(0)

    // 画面被压缩让位给侧边面板，且保持可见（无蒙版覆盖）；等待 220ms 过渡动画完成
    await expect.poll(async () => {
      const box = await player.boundingBox()
      return box ? box.width < before.width && box.y >= 0 : false
    }).toBe(true)

    // 3 集全部渲染，计数正确
    await expect(side.getByText('(3)')).toBeVisible()
    for (const ep of EPISODES)
      await expect(side.getByText(ep.n)).toBeVisible()
    // 当前集标题高亮（text-primary）
    await expect(side.locator('.text-primary')).toHaveText(EPISODES[0].n)

    // 关闭面板后画面恢复原始几何
    await side.getByRole('button', { name: '关闭播放列表' }).click()
    await expect(side).toHaveCount(0)
    await expect.poll(async () => Math.round((await player.boundingBox())?.width ?? 0)).toBe(Math.round(before.width))
    expect(errors).toEqual([])
  })

  test('点击列表项切换视频并发出正确请求', async ({ page }) => {
    const errors = watch(page)
    const { requested } = await setupVideo(page)
    await page.goto(videoUrl(EPISODES[0].pc))

    await page.locator('[data-app-playlist-trigger]').click()
    await playlistSide(page).getByText(EPISODES[1].n).click()

    // hash 路由切换 → 重新请求第 2 集的文件信息（文档标题随数据更新，不受控制栏自动隐藏影响）
    await expect(page).toHaveURL(new RegExp(`#/video/${EPISODES[1].pc}$`))
    await expect(page).toHaveTitle(EPISODES[1].n)
    expect(requested).toContain(EPISODES[1].pc)
    // 当前集高亮跟随切换
    await expect(playlistSide(page).locator('.text-primary')).toHaveText(EPISODES[1].n)
    await expect(playlistSide(page)).toBeVisible()
    expect(errors).toEqual([])
  })

  test('上一集/下一集按钮按列表位置禁用并可点击切换', async ({ page }) => {
    const errors = watch(page)
    await setupVideo(page)
    await page.goto(videoUrl(EPISODES[0].pc))

    const prev = page.locator('button[title^="上一集"]')
    const next = page.locator('button[title^="下一集"]')
    await showControls(page)

    // 第 1 集：上一集禁用，下一集可用
    await expect(prev).toBeDisabled()
    await expect(next).toBeEnabled()
    await next.click()
    await expect(page).toHaveURL(new RegExp(`#/video/${EPISODES[1].pc}$`))

    // 第 2 集：两者皆可用，继续下一集
    await expect(prev).toBeEnabled()
    await expect(next).toBeEnabled()
    await next.click()
    await expect(page).toHaveURL(new RegExp(`#/video/${EPISODES[2].pc}$`))

    // 第 3 集：下一集禁用
    await expect(next).toBeDisabled()
    await expect(prev).toBeEnabled()
    expect(errors).toEqual([])
  })

  test('超长播放列表不撑高页面，播放器保持画面内且面板内部滚动', async ({ page }) => {
    const errors = watch(page)
    /** 生成 60 集，远超面板可视高度（首集复用 EPISODES[0] 以命中视频信息 mock） */
    const longEpisodes = Array.from({ length: 60 }, (_, i) => (
      i === 0
        ? EPISODES[0]
        : {
            ...EPISODES[i % EPISODES.length],
            pc: `e2elong${String(i).padStart(4, '0')}`,
            n: `第${String(i + 1).padStart(2, '0')}集.mp4`,
            fid: `92000000000000${String(i).padStart(4, '0')}`,
          }
    ))
    await setupVideo(page, {
      mocks: api => api.override(FILES_RE, ({ route, url }) => {
        if (url.searchParams.get('type') !== '4')
          return undefined
        return json(route, {
          state: true,
          count: longEpisodes.length,
          file_count: longEpisodes.length,
          folder_count: 0,
          is_asc: 1,
          order: 'file_name',
          fc_mix: 0,
          offset: 0,
          cur: 1,
          data: longEpisodes.map((ep, i) => ({
            m: 0,
            n: ep.n,
            ns: ep.n,
            pc: ep.pc,
            s: 1500000000 + i * 1000000,
            t: 1753000000,
            tu: 1753000000,
            play_long: 3661,
            current_time: 0,
            sha: ep.fid.padStart(40, '0'),
            iv: 1,
            fc: 1,
            ico: 'mp4',
            pid: '2001',
            vdi: 4,
            is_top: 0,
          })),
          path: [],
        })
      }),
    })
    await page.goto(videoUrl(longEpisodes[0].pc))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page.locator('[data-app-playlist-trigger]').click()
    const side = playlistSide(page)
    await expect(side).toBeVisible()

    const player = page.locator('[data-app-video-player]')
    await expect.poll(async () => {
      const [playerBox, sideBox] = await Promise.all([
        player.boundingBox(),
        side.boundingBox(),
      ])
      if (!playerBox || !sideBox)
        return false
      // 播放器完整可见，面板被视口上限约束（内部滚动），页面不被列表撑高
      return Math.round(playerBox.y) >= 0
        && Math.round(playerBox.y + playerBox.height) <= 900
        && Math.round(sideBox.height) <= 900
    }).toBe(true)

    const scrollArea = side.locator('[data-app-playlist-scroll]')
    await expect(scrollArea).toBeVisible()
    const scrollMetrics = await scrollArea.evaluate((el) => {
      const beforeScroll = el.scrollTop
      el.scrollTop = 300
      return {
        scrollHeight: el.scrollHeight,
        clientHeight: el.clientHeight,
        beforeScroll,
        afterScroll: el.scrollTop,
      }
    })
    expect(scrollMetrics.scrollHeight).toBeGreaterThan(scrollMetrics.clientHeight)
    expect(scrollMetrics.afterScroll).toBeGreaterThan(scrollMetrics.beforeScroll)
    expect(errors).toEqual([])
  })
})
