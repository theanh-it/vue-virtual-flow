export function positiveInteger(value: number, fallback: number, minimum = 1) {
  return Number.isFinite(value) ? Math.max(minimum, Math.floor(value)) : fallback
}

export function modulo(value: number, size: number) {
  return size > 0 ? ((value % size) + size) % size : 0
}

/** First entry >= value. All per-frame lookups are logarithmic. */
function lowerBound(values: readonly number[], value: number) {
  let low = 0
  let high = values.length
  while (low < high) {
    const mid = (low + high) >>> 1
    if (values[mid] < value) low = mid + 1
    else high = mid
  }
  return low
}

export function createCarouselGeometry(widths: readonly number[], gap: number, viewport: number, loop: boolean) {
  const offsets: number[] = []
  let cursor = 0
  for (const width of widths) {
    offsets.push(cursor)
    cursor += width + gap
  }
  const count = widths.length
  const total = count ? cursor - gap : 0
  const cycle = cursor
  const maximum = Math.max(0, total - viewport)
  const last = maximum > 0 ? Math.min(count - 1, lowerBound(offsets, maximum - 0.01)) : 0
  // One keyed instance per item. Very wide variable-width slides may need two
  // copies to fill a wrap; use finite navigation instead of duplicating state.
  const looping = loop && count > 1 && maximum > 0 &&
    cycle + 0.01 >= viewport + widths.reduce((max, width) => Math.max(max, width), 0)
  const snaps = offsets.slice(0, last + 1).map((offset) => Math.min(offset, maximum))

  const normalize = (column: number) => looping ? modulo(column, count) : Math.max(0, Math.min(last, column))
  const start = (column: number) => count ? Math.floor(column / count) * cycle + offsets[modulo(column, count)] : 0
  const offset = (column: number): number => {
    if (!count) return 0
    return looping
      ? start(column)
      : snaps[normalize(column)] ?? 0
  }
  const containing = (position: number) => {
    if (!count) return 0
    const turn = looping ? Math.floor(position / cycle) : 0
    const local = looping ? modulo(position, cycle) : Math.max(0, position)
    const next = lowerBound(offsets, local)
    const column = next < count && offsets[next] === local ? next : Math.max(0, next - 1)
    return turn * count + Math.min(count - 1, column)
  }
  const nearest = (position: number) => {
    if (!count) return 0
    if (looping) {
      const before = containing(position)
      return Math.abs(position - offset(before)) <= Math.abs(offset(before + 1) - position) ? before : before + 1
    }
    const after = Math.min(last, lowerBound(snaps, position))
    const before = Math.max(0, after - 1)
    return Math.abs(position - offset(before)) <= Math.abs(offset(after) - position) ? before : after
  }
  const target = (column: number, from: number, direction = 0) => {
    const normalized = normalize(column)
    if (!looping) return normalized
    const turn = Math.round((from - offsets[normalized]) / cycle)
    let virtual = turn * count + normalized
    if (direction > 0 && offset(virtual) <= from + 0.01) virtual += count
    if (direction < 0 && offset(virtual) >= from - 0.01) virtual -= count
    return virtual
  }
  return { count, total, cycle, maximum, last, looping, normalize, start, offset, containing, nearest, target }
}
