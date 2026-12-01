import { expect, test, type Page } from '@playwright/test'

async function openCarousel(page: Page) {
  await page.goto('/#/carousel')
  const carousel = page.getByRole('region', { name: 'Product carousel demo' })
  await expect(carousel.getByRole('listitem').first()).toBeVisible()
  return carousel
}

async function advanced(page: Page) {
  await page.getByText('Advanced options', { exact: true }).click()
}

test('responsive carousel follows inclusive max-width container breakpoints', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 })
  await page.goto('/#/responsive-carousel')
  const carousel = page.getByRole('region', { name: 'Responsive product carousel' })
  const first = carousel.locator('[data-carousel-index="0"]')
  await expect(first).toBeVisible()
  for (const { width, columns, step, gap, label } of [
    { width: 1281, columns: 5, step: 3, gap: 24, label: '> 1280px (Base props)' },
    { width: 1280, columns: 4, step: 2, gap: 20, label: '≤ 1280px' },
    { width: 1025, columns: 4, step: 2, gap: 20, label: '≤ 1280px' },
    { width: 1024, columns: 3, step: 2, gap: 16, label: '≤ 1024px' },
    { width: 769, columns: 3, step: 2, gap: 16, label: '≤ 1024px' },
    { width: 768, columns: 2, step: 1, gap: 12, label: '≤ 768px' },
    { width: 641, columns: 2, step: 1, gap: 12, label: '≤ 768px' },
    { width: 640, columns: 1, step: 1, gap: 8, label: '≤ 640px' },
    { width: 1281, columns: 5, step: 3, gap: 24, label: '> 1280px (Base props)' },
  ]) {
    await carousel.evaluate((el, nextWidth) => {
      const style = getComputedStyle(el)
      const borderWidth = parseFloat(style.borderLeftWidth) + parseFloat(style.borderRightWidth)
      el.parentElement!.style.width = `${nextWidth + borderWidth}px`
    }, width)
    await expect(page.locator('.heading')).toContainText(`Carousel container: ${width}px`)
    await expect(page.locator('.breakpoint-card.active')).toHaveCount(1)
    await expect(page.locator('.breakpoint-card.active strong')).toHaveText(label)
    await expect(page.locator('.current-config')).toContainText(`${columns} slides per view, ${step} slides to scroll, ${gap}px gap`)
    await expect.poll(() => first.evaluate((el) => el.getBoundingClientRect().width))
      .toBeCloseTo((width - (columns - 1) * gap) / columns, 1)
  }
  expect(await page.evaluate(() => window.innerWidth)).toBe(1600)
})

for (const rtl of [false, true]) {
  test(`multiple rows share column positions and navigate together with RTL ${rtl}`, async ({ page }) => {
    const carousel = await openCarousel(page)
    await page.getByRole('spinbutton', { name: 'Rows', exact: true }).fill('3')
    if (rtl) {
      await advanced(page)
      await page.getByLabel('RTL', { exact: true }).check()
    }
    const geometry = await carousel.evaluate((el) => {
      const slides = [0, 1, 2, 3].map((index) => el.querySelector(`[data-carousel-index="${index}"]`)!.getBoundingClientRect())
      return {
        heights: slides.slice(0, 3).map((slide) => slide.height),
        lefts: slides.slice(0, 3).map((slide) => slide.left),
        rowGaps: [slides[1].top - slides[0].bottom, slides[2].top - slides[1].bottom],
        columnGap: Math.max(slides[0].left, slides[3].left) - Math.min(slides[0].right, slides[3].right),
        expectedHeight: (el.clientHeight - 32) / 3,
      }
    })
    for (const height of geometry.heights) expect(height).toBeCloseTo(geometry.expectedHeight, 1)
    expect(new Set(geometry.lefts).size).toBe(1)
    for (const gap of [...geometry.rowGaps, geometry.columnGap]) expect(gap).toBeCloseTo(16, 1)
    await carousel.press(rtl ? 'ArrowLeft' : 'ArrowRight')
    await expect(page.getByText('Active 4', { exact: true })).toBeVisible()
    await expect.poll(() => carousel.locator('[data-carousel-index="3"]').evaluate((el, isRtl) => {
      const slide = el.getBoundingClientRect()
      const viewport = el.closest('.vue-virtual-carousel')!.getBoundingClientRect()
      return Math.abs(slide[isRtl ? 'right' : 'left'] - viewport[isRtl ? 'right' : 'left'])
    }, rtl)).toBeLessThan(3)
    await expect(carousel.locator('.carousel-card[data-in-viewport="true"]')).toHaveCount(9)
  })

  test(`multi-row autoWidth loops over a partial final column with RTL ${rtl}`, async ({ page }) => {
    const carousel = await openCarousel(page)
    await page.getByRole('spinbutton', { name: 'Rows', exact: true }).fill('3')
    await advanced(page)
    await page.getByLabel('Auto width', { exact: true }).check()
    if (rtl) await page.getByLabel('RTL', { exact: true }).check()
    await page.getByLabel('Continuous loop').check()
    await page.getByLabel('Settle duration (ms)').fill('0')
    const offset = () => carousel.evaluate((el, isRtl) => {
      const first = el.querySelector('[data-carousel-index="0"]')!.getBoundingClientRect()
      const next = el.querySelector('[data-carousel-index="3"]')!.getBoundingClientRect()
      return isRtl ? first.right - next.right : next.left - first.left
    }, rtl)
    await expect.poll(offset).toBeCloseTo(416, 0)
    await carousel.press(rtl ? 'ArrowRight' : 'ArrowLeft')
    await expect(page.getByText('Active 19', { exact: true })).toBeVisible()
    const indexes = await carousel.locator('[data-carousel-index]').evaluateAll((els) => els.map((el) => el.getAttribute('data-carousel-index')))
    expect(new Set(indexes).size).toBe(indexes.length)
    await expect(carousel.locator('[data-carousel-index="18"] .carousel-card')).toHaveAttribute('data-in-viewport', 'true')
    await expect(carousel.locator('[data-carousel-index="19"] .carousel-card')).toHaveAttribute('data-in-viewport', 'true')
    await expect(carousel.locator('[data-carousel-index="0"] .carousel-card')).toHaveAttribute('data-in-viewport', 'true')
    await carousel.press(rtl ? 'ArrowLeft' : 'ArrowRight')
    await expect(page.getByText('Active 1', { exact: true })).toBeVisible()
  })
}

test('automatic height stacks every row and follows changing content height', async ({ page }) => {
  const carousel = await openCarousel(page)
  await page.getByRole('spinbutton', { name: 'Rows', exact: true }).fill('2')
  await advanced(page)
  await page.getByLabel('Auto height', { exact: true }).check()
  const geometry = () => carousel.evaluate((el) => {
    const slides = Array.from(el.querySelectorAll('[data-carousel-index]')).map((item) => ({
      row: Number(item.getAttribute('data-carousel-index')) % 2,
      rect: item.getBoundingClientRect(),
    }))
    const rowHeights = [0, 1].map((row) => Math.max(...slides.filter((item) => item.row === row).map((item) => item.rect.height)))
    const first = slides.find((item) => Number(item.row) === 0)!.rect
    const second = slides.find((item) => Number(item.row) === 1)!.rect
    return {
      heightError: Math.abs(el.querySelector('.vue-virtual-carousel__track')!.getBoundingClientRect().height - rowHeights[0] - rowHeights[1] - 16),
      gapError: Math.abs(second.top - first.top - rowHeights[0] - 16),
    }
  })
  await expect.poll(async () => (await geometry()).heightError).toBeLessThan(1)
  await expect.poll(async () => (await geometry()).gapError).toBeLessThan(1)
  const before = await carousel.evaluate((el) => el.getBoundingClientRect().height)
  await carousel.locator('[data-carousel-index="0"] .carousel-card').evaluate((el) => { (el as HTMLElement).style.minHeight = '600px' })
  await expect.poll(() => carousel.evaluate((el) => el.getBoundingClientRect().height)).toBeGreaterThan(before)
  await expect.poll(async () => (await geometry()).heightError).toBeLessThan(1)
  await expect.poll(async () => (await geometry()).gapError).toBeLessThan(1)
})

test('small consecutive horizontal touch drags settle without scrolling the page', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'CDP touch input is Chromium-specific')
  await page.setViewportSize({ width: 390, height: 600 })
  const carousel = await openCarousel(page)
  await carousel.scrollIntoViewIfNeeded()
  const box = await carousel.boundingBox()
  if (!box) throw new Error('Carousel missing')
  const session = await page.context().newCDPSession(page)
  const initialScrollY = await page.evaluate(() => window.scrollY)
  const track = carousel.locator('.vue-virtual-carousel__track')
  const x = box.x + box.width / 2, y = box.y + 30
  for (const expectedIndex of [2, 3]) {
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
    for (const distance of [4, 9, 16]) {
      await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x - distance, y: y + 1 }] })
    }
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await expect(page.getByText(`Active ${expectedIndex}`, { exact: true })).toBeVisible()
    await expect.poll(() => track.evaluate((el) => el.getAnimations().length)).toBe(0)
  }
  expect(await page.evaluate(() => window.scrollY)).toBe(initialScrollY)
  await session.detach()
})

test('buttons and inputs remain interactive, while drag does not accidentally click', async ({ page }) => {
  const carousel = await openCarousel(page)
  await page.getByRole('button', { name: 'Select slide 1', exact: true }).click()
  await expect(page.getByText('Selected slide 1', { exact: true })).toBeVisible()
  const input = page.getByLabel('Note for slide 1', { exact: true })
  await input.fill('Retained note')
  await input.press('ArrowRight')
  await expect(page.getByText('Active 1', { exact: true })).toBeVisible()
  const button = page.getByRole('button', { name: 'Select slide 2', exact: true })
  const box = await button.boundingBox()
  if (!box) throw new Error('Button missing')
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 - 24, box.y + box.height / 2, { steps: 4 })
  await page.mouse.up()
  await expect(page.getByText('Selected slide 1', { exact: true })).toBeVisible()
  await expect.poll(() => carousel.locator('.vue-virtual-carousel__track').evaluate((el) => el.getAnimations().length)).toBe(0)
})

test('autoplay continues for multiple steps while hovered when pauseOnHover is off', async ({ page }) => {
  const carousel = await openCarousel(page)
  await page.getByLabel('Autoplay', { exact: true }).check()
  await page.getByLabel('Pause on Hover').uncheck()
  await page.getByLabel('Delay (ms)').fill('150')
  await carousel.hover()
  await expect.poll(async () => Number((await page.locator('.carousel-actions span').textContent())?.replace('Active ', ''))).toBeGreaterThan(3)
})

test('wheel cancels settling instead of returning to the old animation target', async ({ page }) => {
  const carousel = await openCarousel(page)
  await page.getByRole('combobox', { name: 'Mouse drag mode', exact: true }).selectOption('drag')
  const box = await carousel.boundingBox()
  if (!box) throw new Error('Carousel missing')
  const x = box.x + box.width / 2, y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x - 24, y, { steps: 4 })
  await page.mouse.up()
  const track = carousel.locator('.vue-virtual-carousel__track')
  await track.evaluate((el) => {
    const animation = el.getAnimations()[0]
    animation.pause()
    animation.currentTime = Number(animation.effect!.getTiming().duration) * 0.25
  })
  await page.mouse.wheel(120, 0)
  await expect.poll(() => track.evaluate((el) => el.getAnimations().length)).toBe(0)
})

test('controlled snap settles wheel input and API navigation without native snap', async ({ page }) => {
  const carousel = await openCarousel(page)
  await advanced(page)
  await page.getByLabel('Native snap', { exact: true }).uncheck()
  const track = carousel.locator('.vue-virtual-carousel__track')
  await expect(carousel).toHaveCSS('scroll-snap-type', 'none')
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(page.getByText('Active 2', { exact: true })).toBeVisible()
  await expect.poll(() => track.evaluate((el) => el.getAnimations().length)).toBe(0)
  await carousel.hover()
  const beforeWheel = await carousel.evaluate((el) => el.scrollLeft)
  await page.mouse.wheel(70, 0)
  await expect.poll(() => carousel.evaluate((el) => el.scrollLeft)).not.toBe(beforeWheel)
  await expect.poll(() => carousel.locator('[data-carousel-index="1"]').evaluate((el) => {
    const slide = el.getBoundingClientRect()
    const viewport = el.closest('.vue-virtual-carousel')!.getBoundingClientRect()
    return Math.abs(slide.left - viewport.left)
  })).toBeLessThan(3)
})

test('keepAlive retains a note across navigation and bounds offscreen DOM', async ({ page }) => {
  const carousel = await openCarousel(page)
  await advanced(page)
  await page.getByLabel('Keep slide state').check()
  await page.getByLabel('Cache budget').fill('4')
  await page.getByLabel('Settle duration (ms)').fill('0')
  await page.getByLabel('Note for slide 1', { exact: true }).fill('Saved locally')
  await carousel.press('End')
  await expect(carousel.locator('[data-carousel-index="0"]')).toHaveCSS('visibility', 'hidden')
  await carousel.press('Home')
  await expect(page.getByText('Active 1', { exact: true })).toBeVisible()
  await expect(page.getByLabel('Note for slide 1', { exact: true })).toHaveValue('Saved locally')
  await expect.poll(() => carousel.getByRole('listitem', { includeHidden: true }).count()).toBeLessThanOrEqual(11)
})

for (const rtl of [false, true]) {
  test(`loop and autoWidth work together with RTL ${rtl}`, async ({ page }) => {
    const carousel = await openCarousel(page)
    await advanced(page)
    await page.getByLabel('Auto width').check()
    if (rtl) await page.getByLabel('RTL', { exact: true }).check()
    await page.getByLabel('Continuous loop').check()
    const track = carousel.locator('.vue-virtual-carousel__track')
    await page.getByRole('button', { name: 'Previous', exact: true }).click()
    await expect(page.getByText('Active 20', { exact: true })).toBeVisible()
    await expect.poll(() => track.evaluate((el) => el.getAnimations().length)).toBe(0)
    await page.getByRole('button', { name: 'Next', exact: true }).click()
    await expect(page.getByText('Active 1', { exact: true })).toBeVisible()
    await expect.poll(() => track.evaluate((el) => el.getAnimations().length)).toBe(0)
    const first = carousel.locator('[data-carousel-index="0"]')
    await expect.poll(() => first.evaluate((el, isRtl) => {
      const slide = el.getBoundingClientRect()
      const viewport = el.closest('.vue-virtual-carousel')!.getBoundingClientRect()
      return Math.abs(slide[isRtl ? 'right' : 'left'] - viewport[isRtl ? 'right' : 'left'])
    }, rtl)).toBeLessThan(3)
  })
}

test('autoWidth measures mixed slide widths and updates after a late resize', async ({ page }) => {
  const carousel = await openCarousel(page)
  await advanced(page)
  await page.getByLabel('Auto width').check()
  const first = carousel.locator('[data-carousel-index="0"]')
  const second = carousel.locator('[data-carousel-index="1"]')
  await expect.poll(() => first.evaluate((el) => el.getBoundingClientRect().width)).toBe(220)
  await expect.poll(() => second.evaluate((el) => parseFloat((el as HTMLElement).style.left))).toBe(236)
  await page.getByRole('button', { name: 'Grow slide 1', exact: true }).click()
  await expect.poll(() => second.evaluate((el) => parseFloat((el as HTMLElement).style.left))).toBe(296)
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(page.getByText('Active 2', { exact: true })).toBeVisible()
  await expect.poll(() => carousel.evaluate((el) => el.scrollLeft)).toBeCloseTo(296, 0)
})

test('RTL uses negative native scroll and reverses physical arrow keys', async ({ page }) => {
  const carousel = await openCarousel(page)
  await advanced(page)
  await page.getByLabel('RTL', { exact: true }).check()
  await carousel.press('ArrowLeft')
  await expect(page.getByText('Active 2', { exact: true })).toBeVisible()
  await expect.poll(() => carousel.evaluate((el) => el.scrollLeft)).toBeLessThan(0)
  await carousel.press('ArrowRight')
  await expect(page.getByText('Active 1', { exact: true })).toBeVisible()
})

test('continuous loop crosses both boundaries without duplicated item instances', async ({ page }) => {
  const carousel = await openCarousel(page)
  await advanced(page)
  await page.getByLabel('Continuous loop').check()
  const track = carousel.locator('.vue-virtual-carousel__track')
  await page.getByRole('button', { name: 'Previous', exact: true }).click()
  await expect(page.getByText('Active 20', { exact: true })).toBeVisible()
  await expect.poll(() => track.evaluate((el) => el.getAnimations().length)).toBe(0)
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(page.getByText('Active 1', { exact: true })).toBeVisible()
  await expect.poll(() => track.evaluate((el) => el.getAnimations().length)).toBe(0)
  const indexes = await carousel.locator('[data-carousel-index]').evaluateAll((els) => els.map((el) => el.getAttribute('data-carousel-index')))
  expect(new Set(indexes).size).toBe(indexes.length)
  const beforeWheel = await carousel.evaluate((el) => el.scrollLeft)
  await carousel.hover()
  await page.mouse.wheel(70, 0)
  await expect.poll(() => carousel.evaluate((el) => el.scrollLeft)).not.toBe(beforeWheel)
  await expect.poll(() => carousel.locator('[data-carousel-index="0"]').evaluate((el) => {
    const slide = el.getBoundingClientRect()
    const viewport = el.closest('.vue-virtual-carousel')!.getBoundingClientRect()
    return Math.abs(slide.left - viewport.left)
  })).toBeLessThan(3)
})

test('inViewport changes during drag before activeIndex commits', async ({ page }) => {
  const carousel = await openCarousel(page)
  await page.getByRole('combobox', { name: 'Mouse drag mode', exact: true }).selectOption('drag')
  const box = await carousel.boundingBox()
  if (!box) throw new Error('Carousel missing')
  const step = await carousel.locator('[data-carousel-index="1"]').evaluate((el) =>
    el.getBoundingClientRect().left - el.parentElement!.querySelector('[data-carousel-index="0"]')!.getBoundingClientRect().left)
  const x = box.x + box.width - 50, y = box.y + 30
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x - step - 12, y, { steps: 8 })
  await expect(carousel.locator('[data-carousel-index="0"] article')).toHaveAttribute('data-in-viewport', 'false')
  await expect(carousel.locator('[data-carousel-index="3"] article')).toHaveAttribute('data-in-viewport', 'true')
  await expect(page.getByText('Active 1', { exact: true })).toBeVisible()
  await page.mouse.up()
})

test('mouse snap changes one slide before release and suppresses the resulting click', async ({ page }) => {
  const carousel = await openCarousel(page)
  await expect(page.getByRole('combobox', { name: 'Mouse drag mode', exact: true })).toHaveValue('snap')
  const button = carousel.getByRole('button', { name: 'Select slide 1', exact: true })
  await button.scrollIntoViewIfNeeded()
  const box = await button.boundingBox()
  if (!box) throw new Error('Button missing')
  const x = box.x + box.width / 2, y = box.y + box.height / 2
  const track = carousel.locator('.vue-virtual-carousel__track')
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x - 2, y)
  await expect(page.getByText('Active 1', { exact: true })).toBeVisible()
  await page.mouse.move(x - 4, y)
  await expect(page.getByText('Active 2', { exact: true })).toBeVisible()
  await expect.poll(() => track.evaluate((el) => el.getAnimations().length)).toBe(0)
  await page.mouse.move(x - 100, y)
  await expect(page.getByText('Active 2', { exact: true })).toBeVisible()
  await page.mouse.up()
  await expect(page.getByText(/^Selected slide/)).toHaveCount(0)
  await expect(page.getByText('Active 2', { exact: true })).toBeVisible()
  await page.mouse.down()
  await page.mouse.move(x - 104, y)
  await expect(page.getByText('Active 3', { exact: true })).toBeVisible()
  await page.mouse.up()
  await expect.poll(() => track.evaluate((el) => el.getAnimations().length)).toBe(0)
})
