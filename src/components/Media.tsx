import { For, createSignal, createEffect, onCleanup } from 'solid-js';
import createEmblaCarousel from 'embla-carousel-solid';
import { photos, type PhotoName } from '../content/community';
import { Icon } from './Icon';

export function Photo(props: { name: PhotoName; class?: string; sizes?: string; eager?: boolean; decorative?: boolean }) {
  const path = () => '/images/' + props.name;
  return <img class={props.class} src={path() + '-1200.webp'}
    srcset={`${path()}-560.webp 560w, ${path()}-1200.webp 1200w`}
    sizes={props.sizes || '(min-width: 900px) 42vw, 90vw'}
    alt={props.decorative ? '' : photos[props.name]} loading={props.eager ? 'eager' : 'lazy'}
    decoding="async" width="1200" height="900" />;
}

const gallery = ['coffee-meetup', 'friends-at-the-table', 'laughing', 'career-chat', 'evening-courtyard', 'workshop', 'string-lights'] as const;
export function Gallery() {
  const [viewport, api] = createEmblaCarousel(() => ({ loop: true, align: 'center', dragFree: false }));
  const [active, setActive] = createSignal(0);
  createEffect(() => {
    const slider = api();
    if (!slider) return;
    const update = () => setActive(slider.selectedScrollSnap());
    slider.on('select', update);
    onCleanup(() => slider.off('select', update));
  });
  function move(back: boolean) {
    const instant = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (back) api()?.scrollPrev(instant);
    else api()?.scrollNext(instant);
  }
  return <section class="gallery" style={{ "--photo-count": gallery.length }} aria-label="Community photos" aria-roledescription="carousel">
    <div class="overflow-hidden" ref={viewport}>
      <div class="photo-track flex items-center touch-pan-y">
        <For each={gallery}>{(name, i) => {
          const distance = () => Math.abs(active() - i());
          return <div class="slide" classList={{ current: !distance(), adjacent: distance() === 1 || distance() === gallery.length - 1 }}>
            <Photo name={name} sizes="(max-width: 767px) 76vw, (max-width: 1000px) 40vw, 28vw" eager/>
          </div>;
        }}</For>
      </div>
    </div>
    <div class="photo-controls">
      <button class="round" aria-label="Previous photo" onClick={() => move(true)}><Icon name="arrow-left"/></button>
      <div class="indicators" aria-hidden="true"><For each={gallery}>{(_, i) => <span classList={{active: active() === i()}}/>}</For></div>
      <span class="sr-only" aria-live="polite" aria-atomic="true">
        <span>{active() + 1} / {gallery.length}</span> {photos[gallery[active()]]}
      </span>
      <button class="round" aria-label="Next photo" onClick={() => move(false)}><Icon name="arrow-right"/></button>
    </div>
  </section>;
}
