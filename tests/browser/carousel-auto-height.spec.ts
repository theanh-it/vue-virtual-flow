import { fileURLToPath } from 'node:url'
import { expect, test, type Locator, type Page, type Route } from '@playwright/test'

const fixture = `/@fs${fileURLToPath(new URL('./fixtures/carousel-auto-height.html', import.meta.url))}`

async function openImages(page: Page, options: Record<string, string | number | boolean> = {}) {
  await page.setViewportSize({ width: 1280, height: 1000 })
  await page.goto(`${fixture}?${new URLSearchParams(Object.entries(options).map(([key, value]) => [key, String(value)]))}`)
  return page.getByRole('region', { name: 'Image carousel' })
}

// Calculate expected heights from image aspect ratios and column widths, rather
// than trusting slide boxes: flex stretching can make both slide and track wrong.
async function expectImageGeometry(carousel: Locator, columns: number, rows = 1, gap = 0, fixedHeight?: number) {
  await expect(carousel.locator('img').first()).toBeAttached()
  await expect.poll(() => carousel.evaluate((viewport, config) => {
    const width = (viewport.clientWidth - (config.columns - 1) * config.gap) / config.columns
    const rowHeights = new Array<number>(config.rows).fill(0)
    const slides = Array.from(viewport.querySelectorAll<HTMLElement>('[data-carousel-index]'))
    const errors: number[] = []
    for (const slide of slides) {
      const image = slide.querySelector('img')!
      const row = Number(slide.dataset.carouselIndex) % config.rows
      const naturalHeight = width * Number(image.dataset.heightRatio)
      const slideHeight = config.fixedHeight === undefined ? naturalHeight : (config.fixedHeight - (config.rows - 1) * config.gap) / config.rows
      rowHeights[row] = Math.max(rowHeights[row], slideHeight)
      errors.push(Math.abs(slide.getBoundingClientRect().width - width))
      errors.push(Math.abs(slide.getBoundingClientRect().height - slideHeight))
      errors.push(Math.abs(image.getBoundingClientRect().height - naturalHeight))
      if (!image.complete || image.naturalHeight === 0) errors.push(Infinity)
    }
    const expectedHeight = config.fixedHeight ?? rowHeights.reduce((total, height) => total + height, 0) + (config.rows - 1) * config.gap
    const track = viewport.querySelector('.vue-virtual-carousel__track')!.getBoundingClientRect()
    errors.push(Math.abs(viewport.getBoundingClientRect().height - expectedHeight), Math.abs(track.height - expectedHeight))
    for (const slide of slides) {
      const row = Number(slide.dataset.carouselIndex) % config.rows
      const top = rowHeights.slice(0, row).reduce((total, height) => total + height + config.gap, 0)
      errors.push(Math.abs(slide.getBoundingClientRect().top - track.top - top))
    }
    return Math.max(...errors)
  }, { columns, rows, gap, fixedHeight })).toBeLessThan(1)
}

for (const loop of [false, true]) {
  for (const count of [1, 3, 4]) {
    test(`${count} aspect-ratio images have natural auto height with loop=${loop}`, async ({ page }) => {
      const carousel = await openImages(page, { count, loop })
      await expect(carousel.locator('img')).toHaveCount(count)
      await expectImageGeometry(carousel, 3)
      await page.setViewportSize({ width: 480, height: 1000 })
      await expectImageGeometry(carousel, 2)
      await page.setViewportSize({ width: 1280, height: 1000 })
      await expectImageGeometry(carousel, 3)
    })
  }

  test(`auto height follows max-width container breakpoints with loop=${loop}`, async ({ page }) => {
    const carousel = await openImages(page, { loop })
    for (const [width, columns] of [[960, 3], [600, 2], [480, 2], [601, 3], [960, 3]]) {
      await page.getByLabel('Container width').fill(String(width))
      await expectImageGeometry(carousel, columns)
      expect(await page.evaluate(() => window.innerWidth)).toBe(1280)
    }
  })

  test(`empty data and 3 → 4 → 3 images remeasure without remount with loop=${loop}`, async ({ page }) => {
    const carousel = await openImages(page, { count: 0, loop })
    const originalViewport = await carousel.elementHandle()
    await expect(carousel).toHaveText('No images')
    await page.getByLabel('Image count').fill('3')
    await expectImageGeometry(carousel, 3)
    const originalSlide = await carousel.locator('[data-carousel-index="0"]').elementHandle()
    for (const count of [4, 3]) {
      await page.getByLabel('Image count').fill(String(count))
      await expect(carousel.locator('img')).toHaveCount(count)
      await expectImageGeometry(carousel, 3)
      expect(await originalSlide!.evaluate((el) => el === document.querySelector('[data-carousel-index="0"]'))).toBe(true)
    }
    expect(await originalViewport!.evaluate((el) => el === document.querySelector('.vue-virtual-carousel'))).toBe(true)
  })

  for (const rows of [1, 2]) {
    const count = rows === 1 ? 3 : 7
    const gap = rows === 1 ? 0 : 12

    test(`auto height grows and shrinks with same-key content, rows=${rows}, loop=${loop}`, async ({ page }) => {
      const carousel = await openImages(page, { count, loop, rows, gap, mixed: true, intrinsic: true })
      await expectImageGeometry(carousel, 3, rows, gap)
      const originalHeight = await carousel.evaluate((el) => el.getBoundingClientRect().height)
      await page.getByRole('button', { name: 'Change image content' }).click()
      await expectImageGeometry(carousel, 3, rows, gap)
      expect(await carousel.evaluate((el) => el.getBoundingClientRect().height)).toBeGreaterThan(originalHeight)
      await page.getByRole('button', { name: 'Change image content' }).click()
      await expectImageGeometry(carousel, 3, rows, gap)
      expect(await carousel.evaluate((el) => el.getBoundingClientRect().height)).toBeCloseTo(originalHeight, 0)
    })

    test(`late intrinsic images update auto height, rows=${rows}, loop=${loop}`, async ({ page }) => {
      const pending = new Map<number, Route>()
      await page.route('**/carousel-image-*.svg', (route) => {
        const index = Number(new URL(route.request().url()).pathname.match(/carousel-image-(\d+)\.svg/)![1])
        pending.set(index, route)
      })
      // DOMContentLoaded leaves the image requests pending until this test releases
      // them; no sleeps or real network timings are involved.
      await page.setViewportSize({ width: 1280, height: 1000 })
      await page.goto(`${fixture}?${new URLSearchParams({ count: String(count), loop: String(loop), rows: String(rows), gap: String(gap), slow: '', mixed: '', intrinsic: '' })}`, { waitUntil: 'domcontentloaded' })
      const carousel = page.getByRole('region', { name: 'Image carousel' })
      await expect.poll(() => pending.size).toBe(count)
      const fulfill = (index: number) => pending.get(index)!.fulfill({
        contentType: 'image/svg+xml',
        body: `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="${400 + index * 30}"><rect width="100%" height="100%" fill="teal"/></svg>`,
      })
      for (let index = 0; index < count - 1; index += 1) await fulfill(index)
      await expect.poll(() => carousel.locator('img').evaluateAll((images) => images.filter((image) => image instanceof HTMLImageElement && image.complete && image.naturalHeight > 0).length)).toBe(count - 1)
      const before = await carousel.evaluate((viewport, config) => {
        const width = (viewport.clientWidth - 2 * config.gap) / 3
        const rowHeights = new Array<number>(config.rows).fill(0)
        for (const image of viewport.querySelectorAll('img')) {
          if (!image.complete) continue
          const row = Number((image.parentElement as HTMLElement).dataset.carouselIndex) % config.rows
          rowHeights[row] = Math.max(rowHeights[row], width * Number(image.dataset.heightRatio))
        }
        return rowHeights.reduce((sum, height) => sum + height, 0) + (config.rows - 1) * config.gap
      }, { rows, gap })
      // Wait for geometry as well as loading: ResizeObserver delivers separately.
      await expect.poll(() => carousel.evaluate((el) => el.getBoundingClientRect().height)).toBeCloseTo(before, 0)
      await fulfill(count - 1)
      await expectImageGeometry(carousel, 3, rows, gap)
      expect(await carousel.evaluate((el) => el.getBoundingClientRect().height)).toBeGreaterThan(before)
      await page.getByLabel('Container width').fill('480')
      await expectImageGeometry(carousel, 2, rows, gap)
      await page.getByLabel('Container width').fill('960')
      await expectImageGeometry(carousel, 3, rows, gap)
    })

    test(`fixed height and switching to auto remain correct, rows=${rows}, loop=${loop}`, async ({ page }) => {
      const carousel = await openImages(page, { count: rows === 1 ? 4 : 7, loop, rows, gap, fixed: true, mixed: true })
      await expectImageGeometry(carousel, 3, rows, gap, 360)
      await page.getByRole('button', { name: 'Toggle auto height' }).click()
      await expectImageGeometry(carousel, 3, rows, gap)
      await page.getByRole('button', { name: 'Toggle auto height' }).click()
      await expectImageGeometry(carousel, 3, rows, gap, 360)
      await page.getByLabel('Container width').fill('480')
      await expectImageGeometry(carousel, 2, rows, gap, 360)
    })
  }

  test(`auto height survives mouse drag and boundary navigation with loop=${loop}`, async ({ page }) => {
    const carousel = await openImages(page, { count: 4, loop })
    await expectImageGeometry(carousel, 3)
    const box = (await carousel.boundingBox())!
    const x = box.x + box.width / 2, y = box.y + 40
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x - 40, y, { steps: 4 })
    await page.mouse.up()
    await expect(carousel.locator('[aria-current="true"]')).toHaveAttribute('data-carousel-index', '1')
    await expectImageGeometry(carousel, 3)
    await carousel.press('ArrowLeft')
    await expect(carousel.locator('[aria-current="true"]')).toHaveAttribute('data-carousel-index', '0')
    if (loop) {
      await carousel.press('ArrowLeft')
      await expect(carousel.locator('[aria-current="true"]')).toHaveAttribute('data-carousel-index', '3')
      await carousel.press('ArrowRight')
      await expect(carousel.locator('[aria-current="true"]')).toHaveAttribute('data-carousel-index', '0')
    }
    await expectImageGeometry(carousel, 3)
  })
}

test('auto height survives native touch swipes while mobile looping is active', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'CDP touch input is Chromium-specific')
  const carousel = await openImages(page)
  await page.setViewportSize({ width: 480, height: 1000 })
  await expectImageGeometry(carousel, 2)
  const session = await page.context().newCDPSession(page)
  const box = (await carousel.boundingBox())!
  const x = box.x + box.width / 2, y = box.y + 40
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
  for (const distance of [4, 10, 24, 40]) {
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x - distance, y }] })
  }
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await expect(carousel.locator('[aria-current="true"]')).toHaveAttribute('data-carousel-index', '1')
  await expectImageGeometry(carousel, 2)
  await session.detach()
})
