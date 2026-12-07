import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { h, nextTick, type Component } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import VirtualCarousel from '../src/components/VirtualCarousel.vue'

const items = Array.from({ length: 1000 }, (_, id) => ({ id, label: `Slide ${id}` }))
const wrappers: VueWrapper[] = []
const observers = new Map<Element, ResizeObserverCallback>()

beforeEach(() => {
  class Observer {
    constructor(private callback: ResizeObserverCallback) {}
    observe(element: Element) { observers.set(element, this.callback) }
    unobserve(element: Element) { observers.delete(element) }
    disconnect() {}
  }
  vi.stubGlobal('ResizeObserver', Observer)
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => setTimeout(() => callback(Date.now()), 16))
  vi.stubGlobal('cancelAnimationFrame', clearTimeout)
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
})
afterEach(() => {
  for (const wrapper of wrappers.splice(0)) wrapper.unmount()
  observers.clear()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function setWidth(wrapper: VueWrapper, width: number) {
  const root = wrapper.element
  Object.defineProperty(root, 'clientWidth', { configurable: true, value: width })
  observers.get(root)?.([], {} as ResizeObserver)
  await nextTick()
  await nextTick()
}
async function create(props: Record<string, unknown> = {}) {
  const wrapper = mount(VirtualCarousel as Component, {
    attachTo: document.body,
    props: { items, height: 300, settleDuration: 0, ...props },
    slots: {
      default: ({ item, active, visible, inViewport }: { item: { label: string }; active: boolean; visible: boolean; inViewport: boolean }) =>
        h('article', { 'data-active': active, 'data-visible': visible, 'data-in-viewport': inViewport }, [
          h('span', item.label), h('input'), h('button', 'Select'),
          h('div', { 'data-carousel-no-drag': '' }, 'No drag'),
        ]),
      empty: 'Nothing here',
    },
  })
  wrappers.push(wrapper)
  await flushPromises()
  await setWidth(wrapper, 620)
  return wrapper
}
const active = (wrapper: VueWrapper) => Number(wrapper.get('[aria-current="true"]').attributes('data-carousel-index'))
const position = (wrapper: VueWrapper) => Number(wrapper.get('.vue-virtual-carousel__track').attributes('style')!.match(/translate3d\(([-\d.]+)px/)![1])
function pointer(target: EventTarget, type: string, x: number, options: Record<string, unknown> = {}) {
  // jsdom has no PointerEvent constructor. Window listeners still receive the
  // real bubbling event, just as pointer capture delivers it in the browser.
  const event = new Event(type, { bubbles: true, cancelable: true })
  for (const [key, value] of Object.entries({ pointerId: 1, pointerType: 'mouse', button: 0, clientX: x, clientY: 100, ...options })) {
    Object.defineProperty(event, key, { value })
  }
  target.dispatchEvent(event)
  return event
}
function touch(root: Element, type: string, x: number, contacts = 1) {
  const contact = { identifier: 7, clientX: x, clientY: 100 } as Touch
  const event = new TouchEvent(type, {
    bubbles: true, cancelable: true,
    touches: type === 'touchend' || type === 'touchcancel' ? [] : contacts === 2 ? [contact, { ...contact, identifier: 8 } as Touch] : [contact],
    changedTouches: [contact],
  })
  root.dispatchEvent(event)
  return event
}

describe('VirtualCarousel', () => {
  it('uses the default accessible label and transform navigation', async () => {
    const wrapper = await create()
    expect(wrapper.attributes('aria-label')).toBe('Carousel')
    const scrollTo = vi.fn()
    wrapper.element.scrollTo = scrollTo
    wrapper.vm.next('auto')
    await nextTick()
    expect(active(wrapper)).toBe(1)
    expect(position(wrapper)).toBe(-620)
    expect(scrollTo).not.toHaveBeenCalled()
  })

  it.each([['fill', '100%'], ['24rem', '24rem'], [360, '360px'], [0, '0px']])('preserves height %s', async (height, expected) => {
    const wrapper = await create({ height })
    expect((wrapper.element as HTMLElement).style.height).toBe(expected)
  })

  it('virtualizes full columns, exposes slot visibility and navigates a partial last column', async () => {
    const wrapper = await create({ items: items.slice(0, 11), rows: 3, slidesPerView: 2, slidesToScroll: 2, gap: 20, buffer: 1 })
    expect(wrapper.findAll('[data-visible="true"]')).toHaveLength(6)
    expect(wrapper.findAll('[data-in-viewport="true"]')).toHaveLength(6)
    expect((wrapper.get('[data-carousel-index="0"]').element as HTMLElement).style.width).toBe('300px')
    wrapper.vm.next('auto')
    await nextTick()
    expect(active(wrapper)).toBe(6)
    expect(position(wrapper)).toBe(-640)
    expect(wrapper.emitted('change')).toEqual([[{ index: 6, item: items[6] }]])
    expect(wrapper.emitted('reachEnd')).toHaveLength(1)
    expect(wrapper.find('[data-carousel-index="10"]').exists()).toBe(true)
    expect(wrapper.find('[data-carousel-index="11"]').exists()).toBe(false)
    wrapper.vm.previous('auto')
    await nextTick()
    expect(active(wrapper)).toBe(0)
    expect(wrapper.emitted('reachStart')).toHaveLength(1)
    wrapper.vm.scrollToIndex(4)
    await nextTick()
    expect(active(wrapper)).toBe(3)
  })

  it.each([640, 641, 768, 769, 1024, 1025])('uses inclusive container breakpoints at %spx', async (width) => {
    const wrapper = await create({ slidesPerView: 4, rows: 2, slidesToScroll: 3, gap: 24, buffer: 0,
      responsive: [
        { breakpoint: 1024, slidesPerView: 3, rows: 2, slidesToScroll: 2, gap: 16 },
        { breakpoint: 640, slidesPerView: 1, rows: 1, slidesToScroll: 1, gap: 8 },
        { breakpoint: 768, slidesPerView: 2, rows: 1, slidesToScroll: 2, gap: 12 },
      ],
    })
    await setWidth(wrapper, width)
    const [columns, rows, step, gap] = width <= 640 ? [1, 1, 1, 8] : width <= 768 ? [2, 1, 2, 12] : width <= 1024 ? [3, 2, 2, 16] : [4, 2, 3, 24]
    expect(wrapper.findAll('[data-carousel-index]')).toHaveLength(columns * rows)
    expect(parseFloat((wrapper.get('[data-carousel-index="0"]').element as HTMLElement).style.width)).toBeCloseTo((width - (columns - 1) * gap) / columns)
    wrapper.vm.next('auto')
    await nextTick()
    expect(active(wrapper)).toBe(step * rows)
  })

  it('uses base values for omitted breakpoint fields and realigns when rows change', async () => {
    const wrapper = await create({ rows: 3, slidesPerView: 4, gap: 24, activeIndex: 7, responsive: [{ breakpoint: 900, slidesPerView: 2 }] })
    expect(active(wrapper)).toBe(6)
    expect((wrapper.get('[data-carousel-index="6"]').element as HTMLElement).style.width).toBe('298px')
    await wrapper.setProps({ responsive: [{ breakpoint: 900, rows: 4 }] })
    expect(active(wrapper)).toBe(4)
    await setWidth(wrapper, 1000)
    expect(active(wrapper)).toBe(3)
    await wrapper.setProps({ activeIndex: 10 })
    expect(active(wrapper)).toBe(9)
  })

  it.each([0, -2, NaN, Infinity])('normalizes invalid row count %s', async (rows) => {
    const wrapper = await create({ rows, buffer: 0 })
    expect(wrapper.findAll('[data-carousel-index]')).toHaveLength(1)
    wrapper.vm.next('auto')
    await nextTick()
    expect(active(wrapper)).toBe(1)
  })

  it('sums intrinsic row maxima, shrinks after measurement, and refines column widths', async () => {
    const sizes = [[100, 40], [160, 60], [120, 80], [90, 30]]
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const [width, height] = sizes[Number(this.dataset.carouselIndex)] ?? [0, 0]
      return { width, height } as DOMRect
    })
    const wrapper = await create({ items: items.slice(0, 4), rows: 2, height: 'auto', autoWidth: true, estimatedItemWidth: 100, gap: 20 })
    expect((wrapper.get('.vue-virtual-carousel__track').element as HTMLElement).style.height).toBe('160px')
    expect((wrapper.get('[data-carousel-index="1"]').element as HTMLElement).style.top).toBe('100px')
    expect((wrapper.get('[data-carousel-index="2"]').element as HTMLElement).style.left).toBe('180px')
    sizes[2][1] = 20
    sizes[1][0] = 200
    observers.get(wrapper.get('[data-carousel-index="1"]').element)?.([], {} as ResizeObserver)
    await nextTick(); await nextTick()
    expect((wrapper.get('.vue-virtual-carousel__track').element as HTMLElement).style.height).toBe('120px')
    expect((wrapper.get('[data-carousel-index="2"]').element as HTMLElement).style.left).toBe('220px')
  })

  it('clamps finite navigation and realigns the selected slide on resize', async () => {
    const wrapper = await create({ items: items.slice(0, 10), slidesPerView: 3, gap: 20, activeIndex: 2 })
    await setWidth(wrapper, 940)
    expect(position(wrapper)).toBe(-640)
    await setWidth(wrapper, 1540)
    expect(position(wrapper)).toBe(-1040)
    wrapper.vm.scrollToIndex(999)
    await nextTick()
    expect(active(wrapper)).toBe(7)
    wrapper.vm.scrollToIndex(-10)
    await nextTick()
    expect(active(wrapper)).toBe(0)
    wrapper.vm.scrollToIndex(2.9)
    await nextTick()
    expect(active(wrapper)).toBe(2)
    await wrapper.setProps({ slidesPerView: 10 })
    expect(active(wrapper)).toBe(0)
  })

  it('commits active/visible only at rest while inViewport follows motion and repeated Next accumulates', async () => {
    const wrapper = await create({ settleDuration: 250 })
    vi.useFakeTimers()
    wrapper.vm.next()
    wrapper.vm.next()
    await vi.advanceTimersByTimeAsync(100)
    expect(active(wrapper)).toBe(0)
    expect(wrapper.get('[data-carousel-index="0"] article').attributes('data-visible')).toBe('true')
    expect(position(wrapper)).toBeLessThan(0)
    expect(wrapper.findAll('[data-in-viewport="true"]').length).toBeGreaterThan(0)
    await vi.advanceTimersByTimeAsync(300)
    expect(active(wrapper)).toBe(2)
    expect(wrapper.attributes('data-phase')).toBe('idle')
    expect(wrapper.emitted('change')).toHaveLength(1)
  })

  it('uses immediate navigation with reduced motion and distant API jumps', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    const wrapper = await create({ settleDuration: 250 })
    wrapper.vm.next()
    await nextTick()
    expect(active(wrapper)).toBe(1)
    wrapper.vm.scrollToIndex(99, { behavior: 'smooth' })
    await nextTick()
    expect(active(wrapper)).toBe(99)
    expect(wrapper.findAll('[data-carousel-index]').length).toBeLessThanOrEqual(3)
  })

  it.each([false, true])('settles wheel deltas and reverses them for RTL %s', async (rtl) => {
    const wrapper = await create({ rtl })
    vi.useFakeTimers()
    await wrapper.trigger('wheel', { deltaX: rtl ? -400 : 400, deltaY: 0 })
    expect(wrapper.attributes('data-phase')).toBe('settling')
    expect(position(wrapper)).toBe(rtl ? 400 : -400)
    await vi.advanceTimersByTimeAsync(130)
    expect(active(wrapper)).toBe(1)
    expect(position(wrapper)).toBe(rtl ? 620 : -620)
    wrapper.element.dispatchEvent(new WheelEvent('wheel', { deltaX: 0, deltaY: rtl ? -400 : 400, shiftKey: true }))
    await vi.advanceTimersByTimeAsync(130)
    expect(active(wrapper)).toBe(2)
    await wrapper.trigger('wheel', { deltaX: 0, deltaY: 620 })
    wrapper.element.dispatchEvent(new WheelEvent('wheel', { deltaX: 620, ctrlKey: true }))
    await vi.advanceTimersByTimeAsync(130)
    expect(active(wrapper)).toBe(2)
  })

  it('interrupts an animation and pending gesture with wheel without returning to the old target', async () => {
    const wrapper = await create({ settleDuration: 250 })
    vi.useFakeTimers()
    wrapper.vm.next()
    await vi.advanceTimersByTimeAsync(100)
    pointer(wrapper.element, 'pointerdown', 200)
    await nextTick()
    await wrapper.trigger('wheel', { deltaX: -620 })
    await vi.advanceTimersByTimeAsync(500)
    expect(active(wrapper)).toBe(0)
    expect(position(wrapper)).toBe(0)
    expect(wrapper.attributes('data-phase')).toBe('idle')
  })

  it.each(['mouse', 'pen'])('handles a captured %s drag and pointer release outside the viewport', async (pointerType) => {
    const wrapper = await create({ rows: 3 })
    pointer(wrapper.element, 'pointerdown', 200, { pointerType })
    pointer(window, 'pointermove', 176, { pointerType })
    await nextTick()
    expect(wrapper.classes()).toContain('vue-virtual-carousel--dragging')
    expect(active(wrapper)).toBe(0)
    pointer(window, 'pointerup', 176, { pointerType })
    await nextTick()
    expect(active(wrapper)).toBe(3)
  })

  it.each([false, true])('snaps once while pressed in RTL %s and suppresses the drag click', async (rtl) => {
    const wrapper = await create({ mouseDragMode: 'snap', dragThreshold: 4, rtl })
    const target = wrapper.get('button').element
    pointer(target, 'pointerdown', 200)
    pointer(window, 'pointermove', rtl ? 204 : 196)
    await nextTick()
    expect(active(wrapper)).toBe(1)
    pointer(window, 'pointermove', rtl ? 500 : -100)
    pointer(window, 'pointerup', 200)
    await nextTick()
    expect(wrapper.emitted('change')).toHaveLength(1)
    const click = new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 })
    target.dispatchEvent(click)
    expect(click.defaultPrevented).toBe(true)
  })

  it('continues mouse snap animation after early release', async () => {
    const wrapper = await create({ mouseDragMode: 'snap', settleDuration: 250 })
    vi.useFakeTimers()
    pointer(wrapper.element, 'pointerdown', 200)
    pointer(window, 'pointermove', 176)
    pointer(window, 'pointerup', 176)
    await nextTick()
    expect(wrapper.attributes('data-phase')).toBe('settling')
    await vi.advanceTimersByTimeAsync(400)
    expect(active(wrapper)).toBe(1)
    expect(wrapper.emitted('change')).toHaveLength(1)
  })

  it('honors the drag threshold, mouseDrag and no-drag controls', async () => {
    const wrapper = await create({ dragThreshold: 30, momentum: false })
    pointer(wrapper.element, 'pointerdown', 200)
    pointer(window, 'pointermove', 176)
    pointer(window, 'pointerup', 176)
    await nextTick()
    expect(active(wrapper)).toBe(0)
    for (const target of [wrapper.get('input').element, wrapper.get('[data-carousel-no-drag]').element]) {
      pointer(target, 'pointerdown', 200)
      pointer(window, 'pointermove', 100)
      pointer(window, 'pointerup', 100)
    }
    await wrapper.setProps({ mouseDrag: false })
    pointer(wrapper.element, 'pointerdown', 200)
    pointer(window, 'pointermove', 100)
    pointer(window, 'pointerup', 100)
    await nextTick()
    expect(wrapper.emitted('change')).toBeUndefined()
  })

  it.each([
    { momentum: true, pause: false, expected: 2 },
    { momentum: false, pause: false, expected: 1 },
    { momentum: true, pause: true, expected: 1 },
  ])('bounds release momentum and ignores paused velocity: %j', async ({ momentum, pause, expected }) => {
    const wrapper = await create({ momentum })
    await setWidth(wrapper, 320)
    pointer(wrapper.element, 'pointerdown', 500, { timeStamp: 0 })
    pointer(window, 'pointermove', 450, { timeStamp: 20 })
    pointer(window, 'pointermove', 400, { timeStamp: 40 })
    pointer(window, 'pointerup', 400, { timeStamp: pause ? 240 : 45 })
    await nextTick()
    expect(active(wrapper)).toBe(expected)
  })

  it('keeps a focused slide beyond the cache budget and releases it after blur', async () => {
    const wrapper = await create({ maxCachedItems: 0 })
    const input = wrapper.get('[data-carousel-index="0"] input').element as HTMLInputElement
    input.focus()
    wrapper.vm.scrollToIndex(50)
    await nextTick()
    expect(wrapper.get('[data-carousel-index="0"] input').element).toBe(input)
    expect(document.activeElement).toBe(input)
    expect(wrapper.get('[data-carousel-index="0"]').attributes('inert')).toBeUndefined()
    input.blur()
    await nextTick(); await nextTick()
    expect(wrapper.find('[data-carousel-index="0"]').exists()).toBe(false)
  })

  it('rejects duplicate keys and invalid key callback results', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(() => mount(VirtualCarousel as Component, { props: { items: [{ id: 1 }, { id: 1 }] } })).toThrow('Duplicate item key: 1')
    expect(() => mount(VirtualCarousel as Component, { props: { items, itemKey: () => ({}) } })).toThrow('itemKey must return a property key')
  })

  it('cancels pinch zoom and pointer cancellation even after a long drag', async () => {
    const wrapper = await create()
    touch(wrapper.element, 'touchstart', 500)
    touch(wrapper.element, 'touchmove', 0)
    touch(wrapper.element, 'touchstart', 0, 2)
    touch(wrapper.element, 'touchcancel', 0)
    await nextTick()
    expect(active(wrapper)).toBe(0)
    pointer(wrapper.element, 'pointerdown', 500)
    pointer(window, 'pointermove', 0)
    pointer(window, 'pointercancel', 0)
    await nextTick()
    expect(active(wrapper)).toBe(0)
    expect(wrapper.emitted('change')).toBeUndefined()
  })

  it('keeps inferred primitive and object keys stable when unkeyed data is reordered', async () => {
    const unkeyed = [{ label: 'A' }, { label: 'B' }, { label: 'C' }]
    const wrapper = await create({ items: unkeyed, keepAlive: true })
    wrapper.vm.scrollToIndex(1)
    await nextTick()
    const input = wrapper.get('[aria-current="true"] input')
    await input.setValue('Saved')
    await wrapper.setProps({ items: [unkeyed[1], unkeyed[0], unkeyed[2]] })
    expect(active(wrapper)).toBe(0)
    expect(wrapper.get('[aria-current="true"] input').element).toBe(input.element)
    expect((input.element as HTMLInputElement).value).toBe('Saved')
    await wrapper.setProps({ items: ['A', 'B', 'C'] })
    wrapper.vm.scrollToIndex(1)
    await nextTick()
    await wrapper.setProps({ items: ['B', 'A', 'C'] })
    expect(active(wrapper)).toBe(0)
  })

  it('counts remaining items across all rows before requesting more data', async () => {
    const wrapper = await create({ items: items.slice(0, 13), rows: 3, slidesPerView: 2, hasMore: true, loadMoreThreshold: 1 })
    wrapper.vm.next('auto')
    await nextTick(); await nextTick()
    expect(wrapper.emitted('loadMore')).toBeUndefined()
    wrapper.vm.next('auto')
    await nextTick(); await nextTick()
    expect(wrapper.emitted('loadMore')).toHaveLength(1)
  })

  it('starts autoplay after initially empty data and reacts to hover, visibility, focus and end settings', async () => {
    const wrapper = await create({ items: [], autoplay: true, autoplayDelay: 50, autoplayLoop: false })
    vi.useFakeTimers()
    await wrapper.setProps({ items: items.slice(0, 3) })
    await wrapper.trigger('mouseenter')
    await vi.advanceTimersByTimeAsync(100)
    expect(active(wrapper)).toBe(0)
    await wrapper.setProps({ pauseOnHover: false })
    await vi.advanceTimersByTimeAsync(55)
    expect(active(wrapper)).toBe(1)
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(100)
    expect(active(wrapper)).toBe(1)
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
    document.dispatchEvent(new Event('visibilitychange'))
    await wrapper.get('[aria-current="true"] input').trigger('focusin')
    await vi.advanceTimersByTimeAsync(100)
    expect(active(wrapper)).toBe(1)
    await wrapper.trigger('focusout')
    await nextTick()
    await vi.advanceTimersByTimeAsync(55)
    expect(active(wrapper)).toBe(2)
    await vi.advanceTimersByTimeAsync(100)
    expect(active(wrapper)).toBe(2)
    await wrapper.setProps({ autoplayLoop: true })
    await vi.advanceTimersByTimeAsync(55)
    expect(active(wrapper)).toBe(0)
  })

  it('keeps a thousand-item collection bounded and renders distinct final columns', async () => {
    const wrapper = await create({ slidesPerView: 3, gap: 10 })
    expect(wrapper.findAll('[data-carousel-index]')).toHaveLength(4)
    wrapper.vm.scrollToIndex(999)
    await nextTick()
    expect(wrapper.get('[aria-current="true"]').attributes('data-carousel-index')).toBe('997')
    const lefts = [997, 998, 999].map((index) => (wrapper.get(`[data-carousel-index="${index}"]`).element as HTMLElement).style.left)
    expect(new Set(lefts).size).toBe(3)
    expect(wrapper.findAll('[data-carousel-index]').length).toBeLessThanOrEqual(5)
    expect(wrapper.get('.vue-virtual-carousel').element.scrollLeft).toBe(0)
  })

  it.each(['touchend', 'touchcancel'])('swipes after completed Next with %s and ignores pointer-touch cancellation', async (end) => {
    const wrapper = await create()
    const root = wrapper.get('.vue-virtual-carousel')
    wrapper.vm.next('auto')
    await nextTick()
    for (const [distance, expected] of [[-24, 2], [24, 1]]) {
      await root.trigger('pointerdown', { pointerId: 41, pointerType: 'touch', clientX: 200, clientY: 100 })
      touch(root.element, 'touchstart', 200)
      expect(touch(root.element, 'touchmove', 200 + distance).defaultPrevented).toBe(true)
      await nextTick()
      expect(root.attributes('data-phase')).toBe('dragging')
      await root.trigger('pointercancel', { pointerId: 41, pointerType: 'touch' })
      touch(root.element, end, 200 + distance)
      await nextTick()
      expect(root.attributes('data-phase')).toBe('idle')
      expect(wrapper.get('[aria-current="true"]').attributes('data-carousel-index')).toBe(String(expected))
      touch(root.element, 'touchend', 200 + distance)
    }
    expect(wrapper.emitted('update:activeIndex')).toEqual([[1], [2], [1]])
  })

  it('cancels pending gestures and pinch zoom without advancing', async () => {
    const wrapper = await create()
    const root = wrapper.get('.vue-virtual-carousel')
    touch(root.element, 'touchstart', 200)
    touch(root.element, 'touchmove', 197)
    touch(root.element, 'touchcancel', 197)
    touch(root.element, 'touchstart', 200)
    touch(root.element, 'touchmove', 176)
    touch(root.element, 'touchstart', 176, 2)
    touch(root.element, 'touchcancel', 176)
    await nextTick()
    expect(root.attributes('data-phase')).toBe('idle')
    expect(wrapper.emitted('change')).toBeUndefined()
    const input = wrapper.get('input').element
    touch(input, 'touchstart', 200)
    expect(touch(input, 'touchmove', 150).defaultPrevented).toBe(false)
  })

  it('handles keyboard direction in RTL and leaves form arrow keys alone', async () => {
    const wrapper = await create({ rtl: true })
    const root = wrapper.get('.vue-virtual-carousel')
    await root.trigger('keydown', { key: 'ArrowLeft' })
    expect(wrapper.get('[aria-current="true"]').attributes('data-carousel-index')).toBe('1')
    await wrapper.get('[aria-current="true"] input').trigger('keydown', { key: 'ArrowLeft' })
    expect(wrapper.emitted('change')).toHaveLength(1)
    await root.trigger('keydown', { key: 'End' })
    expect(wrapper.get('[aria-current="true"]').attributes('data-carousel-index')).toBe('999')
    await root.trigger('keydown', { key: 'Home' })
    expect(wrapper.get('[aria-current="true"]').attributes('data-carousel-index')).toBe('0')
    await wrapper.get('[data-carousel-index="1"] input').trigger('focusin')
    expect(wrapper.get('[aria-current="true"]').attributes('data-carousel-index')).toBe('1')
  })

  it('wraps both directions with one instance per item and rebases the transform', async () => {
    const wrapper = await create({ items: items.slice(0, 4), loop: true })
    wrapper.vm.previous('auto')
    await nextTick()
    expect(wrapper.get('[aria-current="true"]').attributes('data-carousel-index')).toBe('3')
    wrapper.vm.next('auto')
    await nextTick()
    expect(wrapper.get('[aria-current="true"]').attributes('data-carousel-index')).toBe('0')
    const indexes = wrapper.findAll('[data-carousel-index]').map((item) => item.attributes('data-carousel-index'))
    expect(new Set(indexes).size).toBe(indexes.length)
    expect(wrapper.get('.vue-virtual-carousel__track').attributes('style')).toContain('translate3d(0px, 0, 0)')
  })

  it('keeps keyed state, pins items and bounds the offscreen cache', async () => {
    const wrapper = await create({ keepAlive: true, maxCachedItems: 2, pinnedIndexes: [0] })
    await wrapper.get('[data-carousel-index="0"] input').setValue('Remember me')
    for (const index of [10, 20, 30, 40]) { wrapper.vm.scrollToIndex(index); await nextTick(); await nextTick() }
    expect((wrapper.get('[data-carousel-index="0"] input').element as HTMLInputElement).value).toBe('Remember me')
    expect(wrapper.get('[data-carousel-index="0"]').attributes('aria-hidden')).toBe('true')
    expect(wrapper.findAll('[data-carousel-index]').length).toBeLessThanOrEqual(5)
    wrapper.vm.scrollToIndex(0)
    await nextTick()
    expect(wrapper.get('[data-carousel-index="0"]').attributes('aria-hidden')).toBeUndefined()
  })

  it('preserves the selected item identity across reorder and clamps after removal', async () => {
    const wrapper = await create({ items: items.slice(0, 5) })
    wrapper.vm.scrollToIndex(2)
    await nextTick()
    await wrapper.setProps({ items: [items[2], items[0], items[1], items[3], items[4]] })
    expect(wrapper.get('[aria-current="true"]').text()).toContain('Slide 2')
    expect(wrapper.get('[aria-current="true"]').attributes('data-carousel-index')).toBe('0')
    wrapper.vm.scrollToIndex(4)
    await nextTick()
    await wrapper.setProps({ items: items.slice(0, 2) })
    expect(wrapper.get('[aria-current="true"]').attributes('data-carousel-index')).toBe('1')
    await wrapper.setProps({ items: [] })
    expect(wrapper.text()).toBe('Nothing here')
  })

  it('deduplicates load-more until the collection changes', async () => {
    const wrapper = await create({ hasMore: true, items: items.slice(0, 10) })
    wrapper.vm.scrollToIndex(8)
    await nextTick(); await nextTick()
    expect(wrapper.emitted('loadMore')).toHaveLength(1)
    await wrapper.setProps({ loading: true })
    await wrapper.setProps({ loading: false })
    expect(wrapper.emitted('loadMore')).toHaveLength(1)
    await wrapper.setProps({ items: items.slice(0, 20) })
    wrapper.vm.scrollToIndex(18)
    await nextTick(); await nextTick()
    expect(wrapper.emitted('loadMore')).toHaveLength(2)
  })

  it('cancels an in-flight animation when data changes and preserves the selected key', async () => {
    const wrapper = await create({ settleDuration: 250, items: items.slice(0, 10), loop: true })
    vi.useFakeTimers()
    wrapper.vm.next()
    await nextTick()
    expect(wrapper.get('.vue-virtual-carousel').attributes('data-phase')).toBe('settling')
    await wrapper.setProps({ items: items.slice(0, 20) })
    await vi.advanceTimersByTimeAsync(400)
    expect(wrapper.get('.vue-virtual-carousel').attributes('data-phase')).toBe('idle')
    expect(wrapper.get('[aria-current="true"]').text()).toContain('Slide 0')
    wrapper.vm.next('auto')
    await nextTick()
    expect(wrapper.get('[aria-current="true"]').text()).toContain('Slide 1')
  })

  it('keeps manual autoplay stop in effect across navigation and resumes explicitly', async () => {
    const wrapper = await create({ autoplayDelay: 50 })
    vi.useFakeTimers()
    await wrapper.setProps({ autoplay: true })
    await vi.advanceTimersByTimeAsync(55)
    expect(wrapper.get('[aria-current="true"]').attributes('data-carousel-index')).toBe('1')
    wrapper.vm.stopAutoplay()
    wrapper.vm.next('auto')
    await nextTick()
    await vi.advanceTimersByTimeAsync(200)
    expect(wrapper.get('[aria-current="true"]').attributes('data-carousel-index')).toBe('2')
    wrapper.vm.startAutoplay()
    await vi.advanceTimersByTimeAsync(55)
    expect(wrapper.get('[aria-current="true"]').attributes('data-carousel-index')).toBe('3')
  })
})
