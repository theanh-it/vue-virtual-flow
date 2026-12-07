import { onBeforeUnmount, ref } from 'vue'

export interface CarouselRelease {
  distance: number
  velocity: number
  advance: boolean
}

interface GestureOptions {
  rtl: () => boolean
  mouseDrag: () => boolean
  mouseSnap: () => boolean
  threshold: () => number
  start: () => void
  move: (distance: number) => void
  release: (result: CarouselRelease) => void
}

/** Touch Events own touch gestures; Pointer Events own mouse/pen gestures.
 * A pointercancel from iOS can never terminate the independent touch stream. */
export function useCarouselGesture(options: GestureOptions) {
  const active = ref(false)
  const dragging = ref(false)
  let source: 'touch' | 'pointer' | undefined
  let id: number | undefined
  let pointerType = ''
  let capture: HTMLElement | undefined
  let startX = 0
  let startY = 0
  let lastX = 0
  let lastTime = 0
  let distance = 0
  let velocity = 0
  let samples = 0
  let snapped = false
  let suppressClick = false
  let clickTimer: ReturnType<typeof setTimeout> | undefined

  function reset() {
    const oldId = id
    id = undefined
    source = undefined
    active.value = false
    dragging.value = false
    if (oldId !== undefined && capture?.hasPointerCapture?.(oldId)) capture.releasePointerCapture(oldId)
    capture = undefined
    window.removeEventListener('pointermove', pointerMove)
    window.removeEventListener('pointerup', pointerUp)
    window.removeEventListener('pointercancel', pointerCancel)
    window.removeEventListener('blur', blur)
  }

  function begin(target: EventTarget | null, x: number, y: number, time: number) {
    if (active.value || (target as Element)?.closest?.('input, textarea, select, [contenteditable="true"], [data-carousel-no-drag]')) return false
    startX = lastX = x
    startY = y
    lastTime = time
    distance = velocity = samples = 0
    snapped = suppressClick = false
    if (clickTimer !== undefined) clearTimeout(clickTimer)
    active.value = true
    options.start()
    window.addEventListener('blur', blur)
    return true
  }

  function move(x: number, y: number, event: Event) {
    if (!active.value || snapped) return
    const dx = x - startX
    const dy = y - startY
    if (!dragging.value) {
      // Claim horizontal touch before native scrolling begins, even when the
      // displacement is still below the application drag threshold.
      if (Math.abs(dx) > Math.abs(dy) && event.cancelable) event.preventDefault()
      if (Math.max(Math.abs(dx), Math.abs(dy)) < options.threshold()) return
      if (pointerType !== 'mouse' && Math.abs(dy) >= Math.abs(dx)) {
        finish(event, true)
        return
      }
      if (Math.abs(dx) < options.threshold()) return
      dragging.value = true
      if (source === 'pointer' && id !== undefined) capture?.setPointerCapture?.(id)
    }
    if (event.cancelable) event.preventDefault()
    suppressClick = true
    const elapsed = event.timeStamp - lastTime
    if (elapsed > 0 && elapsed <= 80) {
      const speed = Math.max(-2.5, Math.min(2.5, (lastX - x) / elapsed)) * (options.rtl() ? -1 : 1)
      velocity = samples ? velocity * 0.25 + speed * 0.75 : speed
      samples += 1
    } else if (elapsed > 80) { velocity = 0; samples = 0 }
    lastX = x
    lastTime = event.timeStamp
    distance = -dx * (options.rtl() ? -1 : 1)
    if (pointerType === 'mouse' && options.mouseSnap()) {
      snapped = true
      options.release({ distance, velocity: 0, advance: true })
    } else options.move(distance)
  }

  function finish(event?: Event, cancelled = false, preserveIntent = false) {
    if (!active.value) return
    const accepted = dragging.value && (!cancelled || preserveIntent)
    const age = event ? Math.max(0, event.timeStamp - lastTime) : Infinity
    const releaseVelocity = !cancelled && samples >= 2 && age <= 100 ? velocity * Math.exp(-age / 80) : 0
    const wasSnapped = snapped
    reset()
    if (!wasSnapped) options.release({ distance, velocity: releaseVelocity, advance: accepted })
    // Clear after the compatibility click emitted by the same native event.
    clickTimer = setTimeout(() => { suppressClick = false }, 0)
  }

  function pointerDown(event: PointerEvent) {
    if (event.pointerType === 'touch' || event.isPrimary === false) return
    if (event.pointerType === 'mouse' && (!options.mouseDrag() || event.button !== 0)) return
    if (!['mouse', 'pen'].includes(event.pointerType)) return
    if (!begin(event.target, event.clientX, event.clientY, event.timeStamp)) return
    source = 'pointer'
    pointerType = event.pointerType
    id = event.pointerId
    capture = event.currentTarget as HTMLElement
    window.addEventListener('pointermove', pointerMove)
    window.addEventListener('pointerup', pointerUp)
    window.addEventListener('pointercancel', pointerCancel)
  }
  function pointerMove(event: PointerEvent) {
    if (source === 'pointer' && id === event.pointerId) move(event.clientX, event.clientY, event)
  }
  function pointerUp(event: PointerEvent) {
    if (source === 'pointer' && id === event.pointerId) finish(event)
  }
  function pointerCancel(event: PointerEvent) {
    if (source === 'pointer' && id === event.pointerId) finish(event, true)
  }
  function lostCapture(event: PointerEvent) {
    if (event.target === capture && source === 'pointer' && id === event.pointerId) finish(event, true)
  }
  function touchStart(event: TouchEvent) {
    if (event.touches.length !== 1) { if (source === 'touch') finish(event, true); return }
    const touch = event.touches[0]
    if (!begin(event.target, touch.clientX, touch.clientY, event.timeStamp)) return
    source = 'touch'
    pointerType = 'touch'
    id = touch.identifier
  }
  function touchMove(event: TouchEvent) {
    if (source !== 'touch') return
    const touch = Array.from(event.touches).find((contact) => contact.identifier === id)
    if (touch) move(touch.clientX, touch.clientY, event)
  }
  function touchEnd(event: TouchEvent) {
    if (source === 'touch' && Array.from(event.changedTouches).some((contact) => contact.identifier === id)) finish(event)
  }
  function touchCancel(event: TouchEvent) {
    if (source === 'touch' && Array.from(event.changedTouches).some((contact) => contact.identifier === id)) {
      finish(event, true, event.touches.length === 0)
    }
  }
  function blur() { finish(undefined, true) }
  function click(event: MouseEvent) {
    if (!suppressClick || event.detail === 0) return
    event.preventDefault()
    event.stopPropagation()
    suppressClick = false
  }
  function dragStart(event: DragEvent) { if (active.value) event.preventDefault() }

  onBeforeUnmount(() => {
    reset()
    if (clickTimer !== undefined) clearTimeout(clickTimer)
  })
  return { active, dragging, reset, pointerDown, lostCapture, touchStart, touchMove, touchEnd, touchCancel, click, dragStart }
}
