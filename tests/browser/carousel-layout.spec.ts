import { expect, test, type Locator, type Page } from '@playwright/test'

async function openFullWidthCarousel(page: Page) {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/#/carousel')
  const carousel = page.getByRole('region', { name: 'Product carousel demo' })
  await expect(carousel.locator('[data-carousel-index="0"]')).toBeVisible()
  await page.getByLabel('Columns', { exact: true }).fill('1')
  await page.getByLabel('Gap', { exact: true }).fill('0')
  await page.getByRole('combobox', { name: 'Mouse drag mode', exact: true }).selectOption('drag')
  await page.getByLabel('Full width', { exact: true }).check()
  await page.getByText('Advanced options', { exact: true }).click()
  await page.getByLabel('Cache budget', { exact: true }).fill('8')
  return { carousel, errors }
}
async function aligned(carousel: Locator, index: number, rtl = false) {
  await expect(carousel).toHaveAttribute('data-phase', 'idle')
  const item = carousel.locator(`[data-carousel-index="${index}"]`)
  await expect(item).toHaveAttribute('aria-current', 'true')
  await expect.poll(() => item.evaluate((el, rtl) => {
    const a = el.getBoundingClientRect()
    const b = el.closest('.vue-virtual-carousel')!.getBoundingClientRect()
    return Math.abs(rtl ? a.right - b.right : a.left - b.left)
  }, rtl)).toBeLessThan(1)
}
async function jump(page: Page, index: number) {
  await page.getByLabel('Go to slide', { exact: true }).fill(String(index + 1))
  await page.getByRole('button', { name: 'Go', exact: true }).click()
}

test('full-width layout stays bounded with 1,000 slides and distant navigation', async ({ page }) => {
  const { carousel, errors } = await openFullWidthCarousel(page)
  await page.getByRole('button', { name: 'Load all 1,000' }).click()
  for (const width of [1440, 640, 390, 320]) {
    await page.setViewportSize({ width, height: 900 })
    await expect.poll(() => carousel.evaluate((el) => el.clientWidth)).toBe(width)
    await aligned(carousel, 0)
    const bounds = await carousel.evaluate((el) => ({
      left: el.getBoundingClientRect().left, width: el.querySelector('[data-carousel-index="0"]')!.getBoundingClientRect().width,
      documentWidth: document.documentElement.scrollWidth,
    }))
    expect(bounds.left).toBe(0)
    expect(bounds.width).toBeCloseTo(width, 1)
    expect(bounds.documentWidth).toBe(width)
  }
  await jump(page, 999)
  await aligned(carousel, 999)
  await expect(carousel.locator('[data-carousel-index]')).toHaveCount(3)
  await carousel.focus()
  await page.keyboard.press('Home')
  await aligned(carousel, 0)
  await page.keyboard.press('ArrowRight')
  await aligned(carousel, 1)
  expect(await carousel.evaluate((el) => el.scrollLeft)).toBe(0)
  expect(errors).toEqual([])
})

test('multi-row layout resizes at inclusive breakpoints', async ({ page }) => {
  const { carousel, errors } = await openFullWidthCarousel(page)
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.getByLabel('Columns', { exact: true }).fill('4')
  await page.getByLabel('Rows', { exact: true }).fill('2')
  await page.getByLabel('Gap', { exact: true }).fill('16')
  await page.getByLabel('Responsive', { exact: true }).check()
  for (const [width, columns, rows, gap] of [[1440, 4, 2, 16], [1024, 2, 1, 12], [640, 1, 1, 0]]) {
    await page.setViewportSize({ width, height: 1000 })
    await expect.poll(() => carousel.locator('[data-carousel-index="0"]').evaluate((el) => el.getBoundingClientRect().width)).toBeCloseTo((width - (columns - 1) * gap) / columns, 1)
    if (rows === 2) {
      const boxes = await carousel.locator('[data-carousel-index]').evaluateAll((elements) => elements.slice(0, 3).map((el) => {
        const rect = el.getBoundingClientRect(); return { x: rect.x, y: rect.y, height: rect.height }
      }))
      expect(boxes[1].x).toBeCloseTo(boxes[0].x, 1)
      expect(boxes[1].y - boxes[0].y - boxes[0].height).toBeCloseTo(16, 1)
      expect(boxes[2].x).toBeGreaterThan(boxes[0].x)
    }
  }
  expect(errors).toEqual([])
})

test('cache keeps form state, pinning stays bounded, and load-more preserves selection', async ({ page }) => {
  const { carousel, errors } = await openFullWidthCarousel(page)
  await page.getByLabel('Keep slide state', { exact: true }).check()
  await page.getByLabel('Pin first slide', { exact: true }).check()
  await page.getByLabel('Note for slide 1', { exact: true }).fill('Retained note')
  await jump(page, 19)
  await aligned(carousel, 19)
  await expect(page.getByRole('status')).toContainText('40 items')
  await expect(carousel.locator('[data-carousel-index="0"]')).toHaveAttribute('inert', '')
  await jump(page, 0)
  await aligned(carousel, 0)
  await expect(page.getByLabel('Note for slide 1', { exact: true })).toHaveValue('Retained note')
  expect(await carousel.locator('[data-carousel-index]').count()).toBeLessThanOrEqual(13)
  expect(errors).toEqual([])
})

test('native Chromium touch keeps vertical page scrolling and advances horizontally after Next', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Trusted touch injection uses CDP')
  await page.setViewportSize({ width: 390, height: 850 })
  const { carousel, errors } = await openFullWidthCarousel(page)
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await aligned(carousel, 1)
  await carousel.scrollIntoViewIfNeeded()
  await page.addStyleTag({ content: 'body { padding-bottom: 100vh; }' })
  const cdp = await page.context().newCDPSession(page)
  const box = (await carousel.boundingBox())!
  const x = box.x + box.width * 0.75, y = box.y + box.height / 2
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
  for (const dx of [-5, -20, -50, -80]) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + dx, y }] })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await aligned(carousel, 2)
  const before = await page.evaluate(() => window.scrollY)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
  for (const dy of [-10, -40, -100]) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + dy }] })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(before)
  await aligned(carousel, 2)
  expect(errors).toEqual([])
  await cdp.detach()
})
