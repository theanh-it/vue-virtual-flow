<script setup lang="ts" generic="T">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch, type ComponentPublicInstance } from 'vue'
import { createCarouselGeometry, modulo, positiveInteger } from '../carousel/geometry'
import { useItemKey } from '../composables/useItemKey'
import { toCssHeight } from '../utils/layout'
import { useCarouselMotion } from '../carousel/motion'
import { useCarouselGesture, type CarouselRelease } from '../carousel/gesture'
import type { VirtualCarouselProps, VirtualCarouselExpose, VirtualCarouselChangeEvent, CarouselInteractionPhase } from '../types'

defineOptions({ name: 'VirtualCarousel' })
const props = withDefaults(defineProps<VirtualCarouselProps<T>>(), {
  activeIndex: 0, slidesPerView: 1, slidesToScroll: 1, rows: 1, gap: 0,
  buffer: 1, height: 'auto', ariaLabel: 'Carousel', hasMore: false,
  loading: false, loadMoreThreshold: 2, autoplay: false, autoplayDelay: 3000,
  autoplayLoop: true, pauseOnHover: true, mouseDrag: true, mouseDragMode: 'drag',
  dragThreshold: 8, momentum: true, settleDuration: 250, autoWidth: false,
  estimatedItemWidth: 240, rtl: false, loop: false, keepAlive: false,
  maxCachedItems: 20, pinnedIndexes: () => [],
})
const emit = defineEmits<{
  'update:activeIndex': [index: number]
  change: [event: VirtualCarouselChangeEvent<T>]
  reachStart: []
  reachEnd: []
  loadMore: []
}>()
defineSlots<{
  default(props: { item: T; index: number; active: boolean; visible: boolean; inViewport: boolean }): unknown
  empty?(): unknown
}>()

const viewport = ref<HTMLElement>()
const width = ref(0)
const currentIndex = ref(0)
const phase = ref<CarouselInteractionPhase>('idle')
const hover = ref(false)
const focusWithin = ref(false)
const hidden = ref(false)
const ready = ref(false)
const manuallyStopped = ref(false)
const focusedKey = ref<PropertyKey>()
const measuredWidths = shallowRef(new Map<PropertyKey, number>())
const rowHeights = shallowRef<number[]>([])
const recentKeys = shallowRef<PropertyKey[]>([])
const elements = new Map<PropertyKey, HTMLElement>()
const queuedWidths = new Map<PropertyKey, number>()
let viewportObserver: ResizeObserver | undefined
let contentObserver: ResizeObserver | undefined
let autoplayTimer: ReturnType<typeof setTimeout> | undefined
let wheelTimer: ReturnType<typeof setTimeout> | undefined
let lastRequestedLength = -1
let destination = 0
let gestureOrigin = 0
let destroyed = false

const { getItemKey } = useItemKey<T>({
  componentName: 'VirtualCarousel', items: () => props.items, itemKey: () => props.itemKey,
})
const keys = computed(() => {
  const seen = new Set<PropertyKey>()
  return props.items.map((item, index) => {
    const key = getItemKey(item, index)
    if (!['string', 'number', 'symbol'].includes(typeof key)) throw new Error('[VirtualCarousel] itemKey must return a property key.')
    if (seen.has(key)) throw new Error(`[VirtualCarousel] Duplicate item key: ${String(key)}`)
    seen.add(key)
    return key
  })
})
const keyIndexes = computed(() => new Map(keys.value.map((key, index) => [key, index])))
const config = computed(() => {
  const entry = [...(props.responsive ?? [])]
    .filter((item) => Number.isFinite(item.breakpoint) && item.breakpoint >= width.value)
    .sort((a, b) => a.breakpoint - b.breakpoint)[0]
  const rawGap = entry?.gap ?? props.gap
  return {
    columns: positiveInteger(entry?.slidesPerView ?? props.slidesPerView, 1),
    step: positiveInteger(entry?.slidesToScroll ?? props.slidesToScroll, 1),
    rows: positiveInteger(entry?.rows ?? props.rows, 1),
    gap: Number.isFinite(rawGap) ? Math.max(0, rawGap) : 0,
  }
})
const estimatedWidth = computed(() => Number.isFinite(props.estimatedItemWidth) ? Math.max(1, props.estimatedItemWidth) : 240)
const equalWidth = computed(() => Math.max(1, (width.value - (config.value.columns - 1) * config.value.gap) / config.value.columns))
const itemWidths = computed(() => keys.value.map((key) => props.autoWidth ? measuredWidths.value.get(key) ?? estimatedWidth.value : equalWidth.value))
const columnWidths = computed(() => {
  const result: number[] = []
  for (let i = 0; i < itemWidths.value.length; i += config.value.rows) {
    let size = 1
    for (let row = i; row < Math.min(i + config.value.rows, itemWidths.value.length); row += 1) size = Math.max(size, itemWidths.value[row])
    result.push(size)
  }
  return result
})
const geometry = computed(() => createCarouselGeometry(columnWidths.value, config.value.gap, width.value, props.loop))
const budget = computed(() => positiveInteger(props.maxCachedItems, 20, 0))
const overscan = computed(() => Math.min(geometry.value.count, positiveInteger(props.buffer, 1, 0)))
const threshold = () => Number.isFinite(props.dragThreshold) ? Math.max(1, props.dragThreshold) : 8
const motion = useCarouselMotion()
const { position, running } = motion

function clearWheel() {
  if (wheelTimer !== undefined) clearTimeout(wheelTimer)
  wheelTimer = undefined
}

function requestMore() {
  if (!ready.value || !props.hasMore || props.loading || lastRequestedLength === props.items.length) return
  const visibleItems = props.autoWidth ? physicalIndexes.value.size : config.value.columns * config.value.rows
  const remaining = props.items.length - currentIndex.value - visibleItems
  if (remaining <= positiveInteger(props.loadMoreThreshold, 2, 0)) {
    lastRequestedLength = props.items.length
    emit('loadMore')
  }
}

function commit(column: number) {
  const normalized = geometry.value.normalize(column)
  destination = normalized
  // Rebase only after animation; logical keys remain unchanged across a wrap.
  position.value = geometry.value.offset(normalized)
  const index = props.items.length ? normalized * config.value.rows : 0
  if (index !== currentIndex.value) {
    currentIndex.value = index
    emit('update:activeIndex', index)
    emit('change', { index, item: props.items[index] })
    if (index === 0) emit('reachStart')
    if (!geometry.value.looping && normalized === geometry.value.last) emit('reachEnd')
  }
  phase.value = 'idle'
  nextTick(requestMore)
}

function navigate(column: number, behavior: ScrollBehavior = 'smooth', interruptGesture = true) {
  clearWheel()
  if (interruptGesture) gesture.reset()
  motion.stop()
  if (!geometry.value.count || width.value <= 0) { phase.value = 'idle'; return }
  destination = geometry.value.looping ? column : geometry.value.normalize(column)
  const target = geometry.value.offset(destination)
  const distance = Math.abs(target - position.value)
  const duration = Number.isFinite(props.settleDuration) ? Math.max(0, props.settleDuration) : 250
  // A distant API jump should not animate through thousands of intermediate items.
  const animate = behavior === 'smooth' && distance <= width.value * Math.max(2, overscan.value + 1)
  phase.value = 'settling'
  motion.moveTo(target, animate ? duration : 0, () => commit(destination))
}

function next(behavior: ScrollBehavior = 'smooth') { navigate(destination + config.value.step, behavior) }
function previous(behavior: ScrollBehavior = 'smooth') { navigate(destination - config.value.step, behavior) }
function scrollToIndex(index: number, options: ScrollToOptions = {}) {
  const column = Math.floor((Number.isFinite(index) ? index : 0) / config.value.rows)
  navigate(geometry.value.target(column, position.value), options.behavior ?? 'auto')
}

function release(result: CarouselRelease) {
  if (!result.advance) {
    navigate(geometry.value.nearest(gestureOrigin), 'smooth', false)
    return
  }
  const size = columnWidths.value[geometry.value.normalize(geometry.value.nearest(gestureOrigin))] ?? 1
  const activation = Math.min(80, Math.max(40, size * 0.12))
  const projection = props.momentum && Math.abs(result.distance) >= activation
    ? Math.max(-size * 2, Math.min(size * 2, result.velocity * Math.abs(result.velocity) / 0.012)) : 0
  let column = geometry.value.nearest(position.value + projection)
  const originalColumn = geometry.value.nearest(gestureOrigin)
  if (column === originalColumn && Math.abs(result.distance) >= threshold()) column += Math.sign(result.distance)
  navigate(column, 'smooth', false)
}

const gesture = useCarouselGesture({
  rtl: () => props.rtl,
  mouseDrag: () => props.mouseDrag,
  mouseSnap: () => props.mouseDragMode === 'snap',
  threshold,
  start: () => {
    clearWheel()
    motion.stop()
    gestureOrigin = position.value
    phase.value = 'pending'
  },
  move: (distance) => {
    phase.value = 'dragging'
    const proposed = gestureOrigin + distance
    position.value = geometry.value.looping ? proposed : proposed < 0 ? proposed * 0.25
      : proposed > geometry.value.maximum ? geometry.value.maximum + (proposed - geometry.value.maximum) * 0.25 : proposed
  },
  release,
})

function visibleColumns(at: number) {
  const result: number[] = []
  const first = geometry.value.containing(at)
  const end = geometry.value.containing(at + width.value - 0.01)
  for (let column = first; column <= end; column += 1) {
    if (!geometry.value.looping && (column < 0 || column >= geometry.value.count)) continue
    const logical = modulo(column, geometry.value.count)
    const left = geometry.value.start(column)
    if (left + columnWidths.value[logical] > at + 0.01 && left < at + width.value - 0.01) result.push(logical)
  }
  return result
}
const physicalIndexes = computed(() => {
  const result = new Set<number>()
  if (width.value <= 0) return result
  for (const column of visibleColumns(position.value)) {
    for (let i = column * config.value.rows; i < Math.min(props.items.length, (column + 1) * config.value.rows); i += 1) result.add(i)
  }
  return result
})
const selectedColumns = computed(() => new Set(visibleColumns(geometry.value.offset(Math.floor(currentIndex.value / config.value.rows)))))
const baseRecords = computed(() => {
  const result = new Map<number, { index: number; column: number; cached: boolean }>()
  if (width.value <= 0 || !geometry.value.count) return result
  const first = geometry.value.containing(position.value) - overscan.value
  const last = geometry.value.containing(position.value + width.value - 0.01) + overscan.value
  const center = position.value + width.value / 2
  for (let column = first; column <= last; column += 1) {
    if (!geometry.value.looping && (column < 0 || column >= geometry.value.count)) continue
    const logical = modulo(column, geometry.value.count)
    for (let index = logical * config.value.rows; index < Math.min(props.items.length, (logical + 1) * config.value.rows); index += 1) {
      const old = result.get(index)
      const distance = (virtual: number) => Math.abs(geometry.value.start(virtual) + columnWidths.value[logical] / 2 - center)
      if (!old || distance(column) < distance(old.column)) result.set(index, { index, column, cached: false })
    }
  }
  return result
})
const records = computed(() => {
  const result = new Map(baseRecords.value)
  const retained = new Set<number>()
  for (const index of props.pinnedIndexes) {
    if (retained.size >= budget.value) break
    if (Number.isInteger(index) && index >= 0 && index < props.items.length && !result.has(index)) retained.add(index)
  }
  if (props.keepAlive) {
    for (const key of [...recentKeys.value].reverse()) {
      if (retained.size >= budget.value) break
      const index = keyIndexes.value.get(key)
      if (index !== undefined && !result.has(index)) retained.add(index)
    }
  }
  const focusIndex = focusedKey.value === undefined ? undefined : keyIndexes.value.get(focusedKey.value)
  if (focusIndex !== undefined && !result.has(focusIndex)) retained.add(focusIndex)
  for (const index of retained) {
    const logical = Math.floor(index / config.value.rows)
    result.set(index, { index, column: geometry.value.target(logical, position.value), cached: index !== focusIndex })
  }
  return [...result.values()].sort((a, b) => a.column - b.column || a.index - b.index)
})

const autoHeight = computed(() => props.height === 'auto')
const rowOffsets = computed(() => {
  let top = 0
  return rowHeights.value.map((height) => { const value = top; top += height + config.value.gap; return value })
})
const contentHeight = computed(() => Math.max(1,
  rowHeights.value.reduce((sum, height) => sum + height, 0) + Math.max(0, rowHeights.value.length - 1) * config.value.gap,
))
const rootStyle = computed(() => ({
  height: autoHeight.value ? 'auto' : toCssHeight(typeof props.height === 'number' ? Math.max(0, props.height) : props.height),
}))
function itemStyle(record: { index: number; column: number; cached: boolean }) {
  const row = record.index % config.value.rows
  return {
    [props.rtl ? 'right' : 'left']: `${geometry.value.start(record.column)}px`,
    top: autoHeight.value ? `${rowOffsets.value[row] ?? 0}px` : `calc(${row * 100 / config.value.rows}% + ${row * config.value.gap / config.value.rows}px)`,
    width: props.autoWidth ? 'max-content' : `${equalWidth.value}px`,
    height: autoHeight.value ? 'auto' : `calc((100% - ${(config.value.rows - 1) * config.value.gap}px) / ${config.value.rows})`,
    visibility: record.cached ? 'hidden' as const : undefined,
  }
}

function measureContent() {
  if (destroyed) return
  const heights = new Array<number>(Math.min(config.value.rows, props.items.length)).fill(0)
  for (const [key, element] of elements) {
    const index = keyIndexes.value.get(key)
    if (index === undefined) continue
    const rect = element.getBoundingClientRect()
    if (props.autoWidth && rect.width > 0 && Math.abs((measuredWidths.value.get(key) ?? estimatedWidth.value) - rect.width) > 0.5) queuedWidths.set(key, rect.width)
    if (autoHeight.value && baseRecords.value.has(index)) heights[index % config.value.rows] = Math.max(heights[index % config.value.rows], rect.height)
  }
  if (heights.length !== rowHeights.value.length || heights.some((height, i) => Math.abs(height - rowHeights.value[i]) > 0.5)) rowHeights.value = heights
  applyMeasurements()
}
function applyMeasurements() {
  if (!queuedWidths.size || phase.value !== 'idle' || destroyed) return
  const next = new Map(measuredWidths.value)
  for (const [key, size] of queuedWidths) if (keyIndexes.value.has(key)) next.set(key, size)
  queuedWidths.clear()
  measuredWidths.value = next
}
function setElement(value: Element | ComponentPublicInstance | null, key: PropertyKey) {
  const old = elements.get(key)
  if (value === old) return
  if (old) contentObserver?.unobserve(old)
  if (!(value instanceof HTMLElement)) { elements.delete(key); return }
  elements.set(key, value)
  contentObserver?.observe(value)
  nextTick(measureContent)
}

function reconcile(index = currentIndex.value) {
  clearWheel()
  gesture.reset()
  motion.stop()
  const column = geometry.value.normalize(Math.floor(index / config.value.rows))
  commit(column)
  nextTick(measureContent)
}
watch(keys, (nextKeys, oldKeys) => {
  const oldKey = oldKeys?.[currentIndex.value]
  const index = oldKey === undefined ? -1 : nextKeys.indexOf(oldKey)
  measuredWidths.value = new Map([...measuredWidths.value].filter(([key]) => keyIndexes.value.has(key)))
  recentKeys.value = recentKeys.value.filter((key) => keyIndexes.value.has(key))
  reconcile(index >= 0 ? index : currentIndex.value)
})
watch([geometry, () => props.height, () => props.rtl], () => reconcile())
watch(() => props.activeIndex, (index) => {
  if (index === currentIndex.value) return
  reconcile(Number.isFinite(index) ? index : 0)
})
watch([phase, currentIndex, keys, () => props.keepAlive, budget], () => {
  if (phase.value !== 'idle') return
  if (!props.keepAlive) recentKeys.value = []
  else {
    const visibleKeys = [...physicalIndexes.value].map((index) => keys.value[index])
    const old = recentKeys.value.filter((key) => keyIndexes.value.has(key) && !visibleKeys.includes(key))
    recentKeys.value = [...old, ...visibleKeys].slice(-(budget.value + visibleKeys.length))
  }
  nextTick(applyMeasurements)
}, { flush: 'post' })
watch(() => [props.hasMore, props.loading, props.loadMoreThreshold], () => {
  if (!props.hasMore) lastRequestedLength = -1
  nextTick(requestMore)
})

function keydown(event: KeyboardEvent) {
  if (event.defaultPrevented || (event.target as Element)?.closest?.('input, textarea, select, [contenteditable="true"]')) return
  if (event.key === (props.rtl ? 'ArrowLeft' : 'ArrowRight') || event.key === 'PageDown') { event.preventDefault(); next() }
  else if (event.key === (props.rtl ? 'ArrowRight' : 'ArrowLeft') || event.key === 'PageUp') { event.preventDefault(); previous() }
  else if (event.key === 'Home') { event.preventDefault(); scrollToIndex(0, { behavior: 'smooth' }) }
  else if (event.key === 'End') { event.preventDefault(); scrollToIndex((geometry.value.looping ? geometry.value.count - 1 : geometry.value.last) * config.value.rows) }
}
function wheel(event: WheelEvent) {
  if (event.ctrlKey || (!event.shiftKey && Math.abs(event.deltaX) <= Math.abs(event.deltaY))) return
  const delta = event.deltaX || (event.shiftKey ? event.deltaY : 0)
  if (!delta || !geometry.value.maximum) return
  event.preventDefault()
  gesture.reset()
  motion.stop()
  const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? width.value : 1
  const proposed = position.value + delta * scale * (props.rtl ? -1 : 1)
  position.value = geometry.value.looping ? proposed : Math.max(0, Math.min(geometry.value.maximum, proposed))
  phase.value = 'settling'
  clearWheel()
  wheelTimer = setTimeout(() => { wheelTimer = undefined; navigate(geometry.value.nearest(position.value)) }, 120)
}
function focusIn(event: FocusEvent) {
  focusWithin.value = true
  const item = (event.target as Element)?.closest<HTMLElement>('[data-carousel-index]')
  focusedKey.value = item ? keys.value[Number(item.dataset.carouselIndex)] : undefined
  if (item) {
    const index = Number(item.dataset.carouselIndex)
    if (!physicalIndexes.value.has(index)) scrollToIndex(index)
  }
}
function focusOut() {
  nextTick(() => {
    if (!viewport.value?.contains(document.activeElement)) { focusWithin.value = false; focusedKey.value = undefined }
  })
}

function stopTimer() { if (autoplayTimer !== undefined) clearTimeout(autoplayTimer); autoplayTimer = undefined }
function scheduleAutoplay() {
  stopTimer()
  if (!ready.value || !props.autoplay || manuallyStopped.value || hidden.value || focusWithin.value || gesture.active.value || running.value || phase.value !== 'idle' ||
    (props.pauseOnHover && hover.value) || geometry.value.maximum <= 0) return
  const atEnd = !geometry.value.looping && destination >= geometry.value.last
  if (atEnd && !props.autoplayLoop) return
  const delay = Number.isFinite(props.autoplayDelay) ? Math.max(1, props.autoplayDelay) : 3000
  autoplayTimer = setTimeout(() => {
    autoplayTimer = undefined
    if (atEnd) scrollToIndex(0, { behavior: 'smooth' })
    else next()
  }, delay)
}
function startAutoplay() { manuallyStopped.value = false; scheduleAutoplay() }
function stopAutoplay() { manuallyStopped.value = true; stopTimer() }
watch(() => props.autoplay, () => { manuallyStopped.value = false })
watch(() => [ready.value, props.autoplay, props.autoplayDelay, props.autoplayLoop, props.pauseOnHover, hover.value, hidden.value,
  focusWithin.value, manuallyStopped.value, gesture.active.value, running.value, phase.value, currentIndex.value, geometry.value], scheduleAutoplay, { flush: 'post' })
function visibilityChanged() { hidden.value = document.hidden }

onMounted(async () => {
  visibilityChanged()
  document.addEventListener('visibilitychange', visibilityChanged)
  const measureViewport = () => { width.value = viewport.value?.clientWidth ?? 0 }
  if (typeof ResizeObserver !== 'undefined') {
    viewportObserver = new ResizeObserver(measureViewport)
    contentObserver = new ResizeObserver(measureContent)
    if (viewport.value) viewportObserver.observe(viewport.value)
  }
  measureViewport()
  await nextTick()
  if (destroyed) return
  reconcile(Number.isFinite(props.activeIndex) ? props.activeIndex : 0)
  ready.value = true
  for (const element of elements.values()) contentObserver?.observe(element)
  measureContent()
  requestMore()
})
onBeforeUnmount(() => {
  destroyed = true
  ready.value = false
  clearWheel()
  stopTimer()
  viewportObserver?.disconnect()
  contentObserver?.disconnect()
  document.removeEventListener('visibilitychange', visibilityChanged)
})
defineExpose<VirtualCarouselExpose>({ next, previous, scrollToIndex, startAutoplay, stopAutoplay })
</script>

<template>
  <div
    ref="viewport"
    class="vue-virtual-carousel"
    :class="{ 'vue-virtual-carousel--draggable': mouseDrag, 'vue-virtual-carousel--dragging': gesture.dragging.value }"
    :style="rootStyle"
    :dir="rtl ? 'rtl' : 'ltr'"
    :data-phase="phase"
    role="region"
    aria-roledescription="carousel"
    :aria-label="ariaLabel"
    :aria-busy="loading"
    tabindex="0"
    @pointerdown="gesture.pointerDown" @lostpointercapture="gesture.lostCapture"
    @touchstart="gesture.touchStart" @touchmove="gesture.touchMove"
    @touchend="gesture.touchEnd" @touchcancel="gesture.touchCancel"
    @click.capture="gesture.click" @dragstart="gesture.dragStart"
    @keydown="keydown" @wheel="wheel"
    @mouseenter="hover = true" @mouseleave="hover = false"
    @focusin="focusIn" @focusout="focusOut"
  >
    <div v-if="items.length && width > 0" class="vue-virtual-carousel__track" role="list"
      :style="{ height: autoHeight ? `${contentHeight}px` : '100%', transform: `translate3d(${rtl ? position : -position}px, 0, 0)` }">
      <div v-for="record in records" :key="keys[record.index]"
        :ref="(element) => setElement(element, keys[record.index])"
        class="vue-virtual-carousel__item" :data-carousel-index="record.index"
        :style="itemStyle(record)" role="listitem" aria-roledescription="slide"
        :aria-label="`${record.index + 1} of ${items.length}`"
        :aria-current="record.index === currentIndex ? 'true' : undefined"
        :aria-hidden="record.cached ? 'true' : undefined" :inert="record.cached ? true : undefined">
        <slot :item="items[record.index]" :index="record.index" :active="record.index === currentIndex"
          :visible="selectedColumns.has(Math.floor(record.index / config.rows))" :in-viewport="physicalIndexes.has(record.index)" />
      </div>
    </div>
    <div v-else-if="!items.length" class="vue-virtual-carousel__empty"><slot name="empty" /></div>
  </div>
</template>

<style scoped>
.vue-virtual-carousel {
  position: relative;
  width: 100%;
  max-width: 100%;
  min-width: 0;
  overflow: clip;
  box-sizing: border-box;
  touch-action: pan-y pinch-zoom;
  contain: layout paint;
}
.vue-virtual-carousel:focus-visible { outline: 2px solid currentColor; outline-offset: 3px; }
.vue-virtual-carousel--draggable { cursor: grab; }
.vue-virtual-carousel--dragging { cursor: grabbing; user-select: none; -webkit-user-select: none; }
.vue-virtual-carousel__track { position: relative; width: 100%; height: 100%; will-change: transform; }
.vue-virtual-carousel__item { position: absolute; box-sizing: border-box; min-width: 1px; display: flow-root; }
.vue-virtual-carousel__empty { width: 100%; height: 100%; }
</style>
