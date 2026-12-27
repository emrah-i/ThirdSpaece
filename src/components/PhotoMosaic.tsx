import { createSignal, For, onMount, Show } from 'solid-js';
import { mosaic, photos, type PhotoName } from '../content/community';
import type { EventPhoto } from '../shared/events';
import { Icon } from './Icon';
import { Photo } from './Media';

export function PhotoMosaic(props: { photos?: EventPhoto[] }) {
  const [items, setItems] = createSignal<EventPhoto[]>(
    props.photos ?? mosaic.map((src) => ({ src, caption: '', alt: photos[src] }))
  );
  onMount(async () => {
    if (props.photos) return;
    try {
      const res = await fetch('/api/home-photos');
      if (!res.ok) return;
      const selected: EventPhoto[] = await res.json();
      if (selected.length && !dialog.open) setItems((current) => [...selected, ...current].slice(0, 10));
    } catch {
      /* Keep the community gallery available offline. */
    }
  });
  function picture(photo: EventPhoto, eager = false) {
    // Event photos are stored as paths. The homepage lists built-in photos by name.
    return photo.src.startsWith('/') ? (
      <img src={photo.src} alt={photo.alt || photo.caption || 'Event photo'} loading={eager ? 'eager' : 'lazy'} />
    ) : (
      <Photo
        name={photo.src as PhotoName}
        sizes={eager ? '100vw' : '(max-width: 767px) 50vw, 390px'}
        eager={eager}
      />
    );
  }
  let dialog!: HTMLDialogElement;
  let trigger: HTMLButtonElement;
  let touch: Touch | undefined;
  const [index, setIndex] = createSignal<number>();
  const move = (step: number) => setIndex((i) => (i! + step + items().length) % items().length);
  function close() {
    if (dialog.getAnimations().some((animation) => animation.effect?.getTiming().direction === 'reverse')) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return dialog.close();
    const fade = dialog.animate({ opacity: [0, 1] }, { duration: 150, direction: 'reverse' });
    fade.onfinish = () => dialog.close();
  }

  return (
    <>
      <div class="photo-mosaic" classList={{ recap: !!props.photos }}>
        <For each={items()}>
          {(photo, i) => (
            <button
              aria-haspopup="dialog"
              onClick={(e) => {
                trigger = e.currentTarget;
                setIndex(i());
                dialog.showModal();
              }}
            >
              {picture(photo)}
            </button>
          )}
        </For>
      </div>
      <dialog
        class="lightbox"
        ref={dialog}
        aria-label="Community photos"
        onClose={() => {
          setIndex(undefined);
          trigger.focus({ preventScroll: true });
        }}
        onCancel={(e) => {
          e.preventDefault();
          close();
        }}
        onClick={(e) => {
          if (e.target === dialog) close();
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') move(-1);
          if (e.key === 'ArrowRight') move(1);
        }}
        onTouchStart={(e) => {
          touch = e.touches.length === 1 ? e.touches[0] : undefined;
        }}
        onTouchEnd={(e) => {
          if (!touch) return;
          const dx = e.changedTouches[0].clientX - touch.clientX;
          const dy = e.changedTouches[0].clientY - touch.clientY;
          if (Math.abs(dx) > Math.max(45, Math.abs(dy))) move(dx < 0 ? 1 : -1);
          touch = undefined;
        }}
      >
        <button aria-label="Close photos" onClick={close}>
          <Icon name="close" />
        </button>
        <Show when={index() !== undefined}>
          {picture(items()[index()!], true)}
          <Show when={items()[index()!].caption}>{(caption) => <p>{caption()}</p>}</Show>
          <div>
            <button disabled={items().length === 1} aria-label="Previous photo" onClick={() => move(-1)}>
              <Icon name="arrow-left" />
            </button>
            <span aria-live="polite">
              {index()! + 1} / {items().length}
            </span>
            <button disabled={items().length === 1} aria-label="Next photo" onClick={() => move(1)}>
              <Icon name="arrow-right" />
            </button>
          </div>
        </Show>
      </dialog>
    </>
  );
}
