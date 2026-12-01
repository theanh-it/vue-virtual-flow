import { createApp, defineComponent, h, ref, type Component } from 'vue'
import VirtualCarousel from '../../../src/components/VirtualCarousel.vue'
import '../../../src/style.css'

const params = new URLSearchParams(location.search)
const intrinsic = params.has('intrinsic')
const slow = params.has('slow')
const mixed = params.has('mixed')
const rows = Number(params.get('rows') ?? 1)
const gap = Number(params.get('gap') ?? 0)

createApp(defineComponent({
  setup() {
    const count = ref(Number(params.get('count') ?? 3))
    const containerWidth = ref(960)
    const height = ref<number | string>(params.has('fixed') ? 360 : 'auto')
    const taller = ref(false)
    return () => [
      h('label', ['Image count', h('input', {
        type: 'number', value: count.value,
        onInput: (event: Event) => { count.value = Number((event.target as HTMLInputElement).value) },
      })]),
      h('label', ['Container width', h('input', {
        type: 'number', value: containerWidth.value,
        onInput: (event: Event) => { containerWidth.value = Number((event.target as HTMLInputElement).value) },
      })]),
      h('button', { onClick: () => { taller.value = !taller.value } }, 'Change image content'),
      h('button', { onClick: () => { height.value = height.value === 'auto' ? 360 : 'auto' } }, 'Toggle auto height'),
      h('div', { style: { width: `${containerWidth.value}px`, maxWidth: '100%' } }, [
        h(VirtualCarousel as Component, {
          items: Array.from({ length: count.value }, (_, id) => ({ id })),
          itemKey: 'id', slidesPerView: 3, rows, gap, height: height.value,
          loop: params.get('loop') !== 'false', momentum: false,
          responsive: [{ breakpoint: 600, slidesPerView: 2 }],
          ariaLabel: 'Image carousel',
        }, {
          default: ({ index }: { index: number }) => {
            const imageHeight = (taller.value ? 600 : 400) + (mixed ? index * 30 : 0)
            const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="${imageHeight}"><rect width="100%" height="100%" fill="teal"/></svg>`
            return h('img', {
              src: slow ? `/carousel-image-${index}.svg` : `data:image/svg+xml,${encodeURIComponent(svg)}`,
              alt: `Image ${index + 1}`,
              'data-height-ratio': imageHeight / 300,
              style: { display: 'block', width: '100%', height: 'auto', aspectRatio: intrinsic ? undefined : `300 / ${imageHeight}` },
            })
          },
          empty: () => 'No images',
        }),
      ]),
    ]
  },
})).mount('#app')
