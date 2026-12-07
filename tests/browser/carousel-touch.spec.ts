import { expect, test } from '@playwright/test'

// Synthetic events exercise the mixed pointer/touch lifecycle in WebKit as well
// as Chromium. Native gesture arbitration still requires a physical iPhone.
test('touch drags survive pointercancel and settle consecutive slides', async ({ page }) => {
  await page.goto('/#/carousel')
  const carousel = page.getByRole('region', { name: 'Product carousel demo' })
  await expect(carousel.getByRole('listitem').first()).toBeVisible()
  await carousel.scrollIntoViewIfNeeded()
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  const initialScrollY = await page.evaluate(() => window.scrollY)
  for (const index of [0, 1]) {
    const slide = carousel.locator(`[data-carousel-index="${index}"]`)
    const prevented = await slide.evaluate(async (el) => {
      const box = el.getBoundingClientRect()
      const x = box.x + box.width / 2, y = box.y + 30
      const dispatchTouch = (type: string, dx: number, dy = 0) => {
        // WebKit does not expose a constructible Touch; supply touch lists on
        // a DOM event so the same lifecycle runs on every browser engine.
        const contact = { identifier: 7, target: el, clientX: x + dx, clientY: y + dy }
        const event = new Event(type, { bubbles: true, cancelable: true })
        Object.defineProperties(event, {
          touches: { value: type === 'touchend' ? [] : [contact] },
          changedTouches: { value: [contact] },
        })
        el.dispatchEvent(event)
        return event.defaultPrevented
      }
      const pointer = (type: string) => el.dispatchEvent(new PointerEvent(type, {
        bubbles: true, pointerId: 41, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y,
      }))
      pointer('pointerdown')
      dispatchTouch('touchstart', 0)
      const firstMove = dispatchTouch('touchmove', -3, 1)
      // iOS may cancel the pointer stream while touch events continue.
      pointer('pointercancel')
      dispatchTouch('touchmove', -20, 2)
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
      const dragging = el.closest('.vue-virtual-carousel')!.classList.contains('vue-virtual-carousel--dragging')
      const drift = dispatchTouch('touchmove', -24, 40)
      dispatchTouch('touchend', -24, 40)
      pointer('pointerup')
      return { firstMove, drift, dragging }
    })
    expect(prevented).toEqual({ firstMove: true, drift: true, dragging: true })
    await expect(page.getByText(`Active ${index + 2}`, { exact: true })).toBeVisible()
    await expect(carousel).toHaveAttribute('data-phase', 'idle')
    await expect.poll(() => carousel.locator(`[data-carousel-index="${index + 1}"]`).evaluate((el) => {
      const viewport = el.closest('.vue-virtual-carousel')!
      return Math.abs(el.getBoundingClientRect().left - viewport.getBoundingClientRect().left - viewport.clientLeft)
    })).toBeLessThan(2)
  }
  expect(await page.evaluate(() => window.scrollY)).toBe(initialScrollY)
  expect(errors).toEqual([])
})

for (const rtl of [false, true]) {
  for (const endEvent of ['touchend', 'touchcancel']) {
    test(`swipes after completed Next navigation with RTL ${rtl}, ${endEvent}`, async ({ page }) => {
      await page.goto('/#/carousel')
      const carousel = page.getByRole('region', { name: 'Product carousel demo' })
      const errors: string[] = []
      page.on('pageerror', (error) => errors.push(error.message))
      await page.getByLabel('Columns', { exact: true }).fill('1')
      if (rtl) {
        await page.getByText('Advanced options', { exact: true }).click()
        await page.getByLabel('RTL', { exact: true }).check()
      }
      const expectAligned = async (index: number) => {
        await expect(page.getByText(`Active ${index + 1}`, { exact: true })).toBeVisible()
        await expect(carousel).toHaveAttribute('data-phase', 'idle')
        await expect.poll(() => carousel.locator(`[data-carousel-index="${index}"]`).evaluate((el, rtl) => {
          const viewport = el.closest('.vue-virtual-carousel')!
          const edge = rtl ? 'right' : 'left'
          return Math.abs(el.getBoundingClientRect()[edge] - viewport.getBoundingClientRect()[edge]) - viewport.clientLeft
        }, rtl)).toBeLessThan(2)
      }

      await page.getByRole('button', { name: 'Next', exact: true }).click()
      await expectAligned(1)
      await carousel.scrollIntoViewIfNeeded()
      const scrollY = await page.evaluate(() => window.scrollY)

      for (const [startIndex, delta, expectedIndex] of [[1, -24, 2], [2, 24, 1]]) {
        await carousel.locator(`[data-carousel-index="${startIndex}"]`).evaluate(async (el, { delta, endEvent }) => {
          const box = el.getBoundingClientRect()
          const x = box.x + box.width / 2, y = box.y + 30
          const pointer = (type: string) => el.dispatchEvent(new PointerEvent(type, {
            bubbles: true, pointerId: 41, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y,
          }))
          const touch = (type: string, dx: number) => {
            const contact = { identifier: 7, target: el, clientX: x + dx, clientY: y }
            const event = new Event(type, { bubbles: true, cancelable: true })
            Object.defineProperties(event, {
              touches: { value: type === 'touchend' || type === 'touchcancel' ? [] : [contact] },
              changedTouches: { value: [contact] },
            })
            el.dispatchEvent(event)
          }
          pointer('pointerdown')
          touch('touchstart', 0)
          touch('touchmove', delta)
          await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
          pointer('pointercancel')
          touch(endEvent, delta)
          // Some browsers also deliver late events from the cancelled stream.
          touch('touchend', delta)
          pointer('pointerup')
        }, { delta: rtl ? -delta : delta, endEvent })
        await expectAligned(expectedIndex)
      }
      expect(await page.evaluate(() => window.scrollY)).toBe(scrollY)
      expect(errors).toEqual([])
    })
  }
}
