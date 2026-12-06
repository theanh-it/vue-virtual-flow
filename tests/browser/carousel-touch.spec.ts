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
    await expect.poll(() => carousel.locator('.vue-virtual-carousel__track').evaluate((el) => el.getAnimations().length)).toBe(0)
    await expect.poll(() => carousel.locator(`[data-carousel-index="${index + 1}"]`).evaluate((el) => {
      const viewport = el.closest('.vue-virtual-carousel')!
      return Math.abs(el.getBoundingClientRect().left - viewport.getBoundingClientRect().left - viewport.clientLeft)
    })).toBeLessThan(2)
  }
  expect(await page.evaluate(() => window.scrollY)).toBe(initialScrollY)
  expect(errors).toEqual([])
})
