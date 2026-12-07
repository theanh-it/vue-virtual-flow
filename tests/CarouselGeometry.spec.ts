import { describe, expect, it } from 'vitest'
import { createCarouselGeometry } from '../src/carousel/geometry'

describe('carousel geometry', () => {
  it('separates physical slide positions from finite navigation snaps', () => {
    const layout = createCarouselGeometry([100, 100, 100, 100, 100], 10, 320, false)
    expect(layout.last).toBe(2)
    expect([0, 1, 2, 3, 4].map(layout.start)).toEqual([0, 110, 220, 330, 440])
    expect(layout.offset(4)).toBe(220)
    expect(layout.nearest(200)).toBe(2)
    expect(layout.containing(439)).toBe(3)
  })

  it('clamps the last variable-width snap without collapsing rendered columns', () => {
    const layout = createCarouselGeometry([200, 340, 180, 270], 12, 600, false)
    expect(layout.maximum).toBe(426)
    expect(layout.last).toBe(2)
    expect(layout.offset(2)).toBe(426)
    expect(layout.start(3)).toBe(756)
    expect(layout.nearest(10000)).toBe(2)
  })

  it('uses virtual columns in either direction and rebases logical indexes', () => {
    const layout = createCarouselGeometry([300, 300, 300], 0, 300, true)
    expect(layout.looping).toBe(true)
    expect(layout.offset(-1)).toBe(-300)
    expect(layout.normalize(-1)).toBe(2)
    expect(layout.containing(-150)).toBe(-1)
    expect(layout.nearest(-250)).toBe(-1)
    expect(layout.target(0, 600, 1)).toBe(3)
    expect(layout.target(2, 0, -1)).toBe(-1)
  })

  it('disables wraps that would require duplicate instances of a wide slide', () => {
    expect(createCarouselGeometry([1000, 200], 0, 800, true).looping).toBe(false)
    expect(createCarouselGeometry([100, 100], 0, 300, true).looping).toBe(false)
    const empty = createCarouselGeometry([], 12, 300, true)
    expect(empty.offset(5)).toBe(0)
    expect(empty.nearest(100)).toBe(0)
    expect(empty.looping).toBe(false)
  })
})
