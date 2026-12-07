import { describe, expect, it, vi } from 'vitest'
import {
  DynamicVirtualScroll,
  VirtualList,
  VirtualCarousel,
  VueVirtualScroll,
  WindowGirdVirtualScroll,
} from '../src'

describe('public API', () => {
  it('exports VirtualList as the simple dynamic-list entry point', () => {
    expect(VirtualList).toBe(DynamicVirtualScroll)
  })

  it('registers VirtualList through the plugin', () => {
    const component = vi.fn()

    VueVirtualScroll.install?.({ component } as never)

    expect(component).toHaveBeenCalledWith('VirtualList', VirtualList)
    expect(component).toHaveBeenCalledWith('VirtualCarousel', VirtualCarousel)
    expect(component).toHaveBeenCalledWith(
      'WindowGirdVirtualScroll',
      WindowGirdVirtualScroll,
    )
  })
})
