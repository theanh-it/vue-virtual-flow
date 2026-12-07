import { onBeforeUnmount, ref } from 'vue'

/** A single numeric position for API, gestures, wheel and autoplay. No DOM scroll state. */
export function useCarouselMotion() {
  const position = ref(0)
  const running = ref(false)
  let frame: number | undefined
  let generation = 0

  function stop() {
    generation += 1
    if (frame !== undefined) cancelAnimationFrame(frame)
    frame = undefined
    running.value = false
  }

  function moveTo(target: number, duration: number, done: () => void) {
    stop()
    const token = generation
    const start = position.value
    const reduce = typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (duration <= 0 || reduce || Math.abs(target - start) < 0.1) {
      position.value = target
      done()
      return
    }
    running.value = true
    let started: number | undefined
    const tick = (time: number) => {
      if (generation !== token) return
      started ??= time
      const progress = Math.min(1, (time - started) / duration)
      const eased = 1 - (1 - progress) ** 3
      position.value = start + (target - start) * eased
      if (progress < 1) frame = requestAnimationFrame(tick)
      else {
        frame = undefined
        running.value = false
        done()
      }
    }
    frame = requestAnimationFrame(tick)
  }

  onBeforeUnmount(stop)
  return { position, running, stop, moveTo }
}
