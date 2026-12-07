<script setup lang="ts">
import { faker } from '@faker-js/faker/locale/vi'
import { computed, onBeforeUnmount, ref } from 'vue'
import VirtualCarousel from '../../src/components/VirtualCarousel.vue'
import type { VirtualCarouselExpose } from '../../src/types'

const totalItems = 1000
const pageSize = 20
const carousel = ref<VirtualCarouselExpose>()
const activeIndex = ref(0)
const slidesPerView = ref(3)
const rows = ref(1)
const gap = ref(16)
const loading = ref(false)
const autoplay = ref(false)
const autoplayDelay = ref(3000)
const autoplayLoop = ref(true)
const pauseOnHover = ref(true)
const mouseDrag = ref(true)
const mouseDragMode = ref<'drag' | 'snap'>('snap')
const momentum = ref(true)
const dragThreshold = ref(4)
const settleDuration = ref(250)
const autoWidth = ref(false)
const autoHeight = ref(false)
const rtl = ref(false)
const loop = ref(false)
const keepAlive = ref(false)
const maxCachedItems = ref(20)
const selectedSlide = ref<number>()
const fullWidth = ref(false)
const responsive = ref(false)
const pinFirst = ref(false)
const target = ref(20)
const breakpoints = [
  { breakpoint: 640, slidesPerView: 1, slidesToScroll: 1, rows: 1, gap: 0 },
  { breakpoint: 1024, slidesPerView: 2, slidesToScroll: 1, rows: 1, gap: 12 },
]
let loadTimer: ReturnType<typeof setTimeout> | undefined

faker.seed(20260729)

function createSlides(count: number) {
  return Array.from({ length: count }, (_, index) => ({
    id: faker.string.uuid(),
    title: faker.commerce.productName(),
    author: faker.person.fullName(),
    description: faker.commerce.productDescription(),
    hue: faker.number.int({ min: 0, max: 359 }),
    width: 220 + (index % 3) * 90,
  }))
}

const slides = ref(createSlides(pageSize))
const hasMore = computed(() => slides.value.length < totalItems)

function cancelLoad() {
  if (loadTimer !== undefined) clearTimeout(loadTimer)
  loadTimer = undefined
  loading.value = false
}
function loadMore() {
  if (loading.value || !hasMore.value || loop.value) return
  loading.value = true
  loadTimer = setTimeout(() => {
    loadTimer = undefined
    if (!loop.value) slides.value.push(...createSlides(Math.min(pageSize, totalItems - slides.value.length)))
    loading.value = false
  }, 1000)
}
function loadAll() {
  cancelLoad()
  slides.value.push(...createSlides(totalItems - slides.value.length))
}
function jump() {
  if (Number.isFinite(target.value)) carousel.value?.scrollToIndex(target.value - 1)
}
onBeforeUnmount(cancelLoad)
</script>

<template>
  <section class="carousel-demo" :class="{ 'carousel-demo--full-width': fullWidth }">
    <div class="heading carousel-heading">
      <div>
        <p class="eyebrow">Horizontal virtualized slides</p>
        <h1>Virtual Carousel</h1>
        <p role="status">
          Showing from slide {{ activeIndex + 1 }}. {{ slides.length }} items
          loaded.
        </p>
        <p v-if="mouseDragMode === 'snap'">Press and drag {{ dragThreshold }}px to change one slide immediately, without releasing the mouse.</p>
        <p v-else>Drag at least {{ dragThreshold }}px, then release to change slides.</p>
      </div>

      <div class="carousel-settings">
        <label><input v-model="fullWidth" type="checkbox" />Full width</label>
        <label>
          Columns
          <input v-model.number="slidesPerView" type="number" min="1" max="6" />
        </label>
        <label>
          Rows
          <input v-model.number="rows" type="number" min="1" max="6" />
        </label>
        <label>
          Gap
          <input v-model.number="gap" type="number" min="0" max="48" />
        </label>
        <label>
          <input v-model="mouseDrag" type="checkbox" />
          Mouse Drag
        </label>
        <label>
          Mouse drag mode
          <select v-model="mouseDragMode">
            <option value="snap">Snap on drag</option>
            <option value="drag">Follow pointer</option>
          </select>
        </label>
        <label>
          Drag threshold (px)
          <input v-model.number="dragThreshold" type="number" min="1" max="50" step="1" />
        </label>
        <label>
          <input v-model="autoplay" type="checkbox" />
          Autoplay
        </label>
        <label v-if="autoplay">
          Delay (ms)
          <input v-model.number="autoplayDelay" type="number" min="1000" max="10000" step="500" />
        </label>
        <label v-if="autoplay">
          <input v-model="autoplayLoop" type="checkbox" />
          Loop
        </label>
        <label v-if="autoplay">
          <input v-model="pauseOnHover" type="checkbox" />
          Pause on Hover
        </label>
      </div>
    </div>

    <details class="carousel-options">
      <summary>Advanced options</summary>
      <div class="carousel-settings">
        <label><input v-model="responsive" type="checkbox" />Responsive</label>
        <label><input v-model="pinFirst" type="checkbox" />Pin first slide</label>
        <label><input v-model="momentum" type="checkbox" />Momentum</label>
        <label>Settle duration (ms)<input v-model.number="settleDuration" type="number" min="0" max="1000" /></label>
        <label><input v-model="autoWidth" type="checkbox" />Auto width</label>
        <label><input v-model="autoHeight" type="checkbox" />Auto height</label>
        <label><input v-model="rtl" type="checkbox" />RTL</label>
        <label><input v-model="loop" type="checkbox" />Continuous loop</label>
        <label><input v-model="keepAlive" type="checkbox" />Keep slide state</label>
        <label>Cache budget<input v-model.number="maxCachedItems" type="number" min="0" max="100" /></label>
      </div>
    </details>

    <VirtualCarousel
      ref="carousel"
      v-model:active-index="activeIndex"
      :items="slides"
      :slides-per-view="slidesPerView"
      :rows="rows"
      :slides-to-scroll="1"
      :gap="gap"
      :buffer="2"
      :height="autoHeight ? 'auto' : 300 * rows + gap * (rows - 1)"
      item-key="id"
      aria-label="Product carousel demo"
      :has-more="hasMore && !loop"
      :loading="loading"
      :load-more-threshold="3"
      :autoplay="autoplay"
      :autoplay-delay="autoplayDelay"
      :autoplay-loop="autoplayLoop"
      :pause-on-hover="pauseOnHover"
      :mouse-drag="mouseDrag"
      :mouse-drag-mode="mouseDragMode"
      :momentum="momentum"
      :drag-threshold="dragThreshold"
      :settle-duration="settleDuration"
      :auto-width="autoWidth"
      :rtl="rtl"
      :loop="loop"
      :keep-alive="keepAlive"
      :max-cached-items="maxCachedItems"
      :pinned-indexes="pinFirst ? [0] : []"
      :responsive="responsive ? breakpoints : undefined"
      @load-more="loadMore"
    >
      <template #default="{ item, index, active, inViewport }">
        <article
          class="carousel-card"
          :class="{ 'carousel-card--active': active }"
          :data-in-viewport="inViewport"
          :style="{
            width: autoWidth ? `${item.width}px` : undefined,
            background: `linear-gradient(145deg, hsl(${item.hue} 72% 54%), hsl(${(item.hue + 45) % 360} 68% 28%))`,
          }"
        >
          <span>{{ inViewport ? 'Visible' : 'Buffered' }}</span>
          <strong>{{ item.title }}</strong>
          <small>{{ item.author }}</small>
          <p>{{ item.description }}</p>
          <input :aria-label="`Note for slide ${index + 1}`" placeholder="Write a note to test retained state" />
          <button type="button" @click="selectedSlide = index">Select slide {{ index + 1 }}</button>
          <button v-if="autoWidth" type="button" @click="item.width += 60">Grow slide {{ index + 1 }}</button>
        </article>
      </template>
    </VirtualCarousel>

    <div class="carousel-actions">
      <button type="button" @click="carousel?.previous()">Previous</button>
      <span>{{ loading ? 'Loading 20 more…' : `Active ${activeIndex + 1}` }}</span>
      <button type="button" @click="carousel?.next()">Next</button>
      <button v-if="autoplay" type="button" @click="carousel?.stopAutoplay()">Stop</button>
      <button v-if="autoplay" type="button" @click="carousel?.startAutoplay()">Start</button>
    </div>
    <form class="carousel-settings carousel-jump" @submit.prevent="jump">
      <label for="carousel-target">Go to slide
        <input id="carousel-target" v-model.number="target" type="number" min="1" :max="slides.length" required />
      </label>
      <button type="submit">Go</button>
      <button type="button" @click="loadAll">Load all 1,000</button>
    </form>
    <p v-if="responsive">Container ≤640px: 1 column; ≤1024px: 2 columns. Larger containers use the controls above.</p>
    <p v-if="selectedSlide !== undefined">Selected slide {{ selectedSlide + 1 }}</p>
  </section>
</template>

<style scoped>
.carousel-demo { width: min(760px, calc(100% - 2rem)); margin: 0 auto; }
.carousel-demo--full-width { width: 100%; }
.carousel-demo--full-width .vue-virtual-carousel { border: 0; border-radius: 0; box-shadow: none; }
.carousel-demo--full-width > .heading,
.carousel-demo--full-width > .carousel-options,
.carousel-demo--full-width > .carousel-actions,
.carousel-demo--full-width > .carousel-jump,
.carousel-demo--full-width > p { width: min(1100px, calc(100% - 2rem)); margin-left: auto; margin-right: auto; }
.carousel-actions { flex-wrap: wrap; }
.carousel-jump { margin-top: 1rem; align-items: end; }
</style>
