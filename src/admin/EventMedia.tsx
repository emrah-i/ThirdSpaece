import { createSignal, For, Index, Show, type JSX } from 'solid-js';
import { EventPoster, sampleDesign } from '../components/EventPoster';
import type { Crop, Listing } from '../shared/events';
import type { AdminEvent } from '../shared/admin';
import { api } from './editor';
import { move, Order } from './Order';
import { Icon } from '../components/Icon';

type EventPhoto = NonNullable<AdminEvent['gallery']>[number];

const original = { x: 50, y: 50, zoom: 1, fill: false };

const clamp = (value: number) => Math.min(100, Math.max(0, value));

/** Moves the image inside it by dragging. With a `label`, it takes focus and the arrow keys work too. */
export function CropFrame(props: {
  crop: Crop;
  change: (position: { x: number; y: number }) => void;
  disabled?: boolean;
  label?: string;
  hint?: string;
  children: JSX.Element;
}) {
  let frame!: HTMLDivElement;
  let drag: { x: number; y: number; left: number; top: number };
  /** Pixels as percentages of the room the image has to move, which is negative when it is larger than the frame. */
  function offset(x: number, y: number) {
    const img = frame.querySelector('img')!;
    if (!img.naturalWidth || !img.naturalHeight) return;
    const [w, h] = [frame.clientWidth, frame.clientHeight];
    const ratio = (props.crop.fill ? Math.max : Math.min)(w / img.naturalWidth, h / img.naturalHeight) * props.crop.zoom;
    const share = (delta: number, space: number) => (Math.abs(space) > 0.5 ? (delta * 100) / space : 0);
    return { x: share(x, w - img.naturalWidth * ratio), y: share(y, h - img.naturalHeight * ratio) };
  }
  function nudge(e: KeyboardEvent) {
    const step = { ArrowLeft: [-4, 0], ArrowRight: [4, 0], ArrowUp: [0, -4], ArrowDown: [0, 4] }[e.key];
    if (!step || !props.label || props.disabled) return;
    e.preventDefault();
    const by = offset(step[0], step[1]);
    if (!by) return;
    // Positions are saved as whole percentages, so a smaller step would not move at all.
    const whole = (value: number) => Math.sign(value) * Math.max(Math.abs(value), value ? 1 : 0);
    props.change({ x: clamp(props.crop.x + whole(by.x)), y: clamp(props.crop.y + whole(by.y)) });
  }
  const interactive = () => !!props.label && !props.disabled;
  return (
    <div
      class="crop-frame"
      classList={{ 'crop-still': props.disabled }}
      ref={frame}
      tabIndex={interactive() ? 0 : undefined}
      role={interactive() ? 'application' : undefined}
      aria-label={interactive() ? props.label : undefined}
      aria-describedby={interactive() ? props.hint : undefined}
      onKeyDown={nudge}
      onPointerDown={(e) => {
        if (props.disabled) return;
        e.preventDefault();
        frame.setPointerCapture(e.pointerId);
        drag = { x: e.clientX, y: e.clientY, left: props.crop.x, top: props.crop.y };
      }}
      onPointerMove={(e) => {
        if (!drag || !frame.hasPointerCapture(e.pointerId)) return;
        const by = offset(e.clientX - drag.x, e.clientY - drag.y);
        if (by) props.change({ x: clamp(drag.left + by.x), y: clamp(drag.top + by.y) });
      }}
    >
      {props.children}
    </div>
  );
}

/** Drag, fit, zoom and position controls beside a poster. */
function ImagePosition(props: {
  crop: Crop;
  original: Crop;
  fit: { label: string; full: string };
  change: (value: Crop) => void;
  children: JSX.Element;
}) {
  const crop = () => props.crop;
  const update = (patch: Partial<Crop>) => props.change({ ...crop(), ...patch });
  return (
    <div class="admin-grid">
      <CropFrame crop={crop()} change={update}>{props.children}</CropFrame>
      <div class="crop-settings">
        <label>
          {props.fit.label}
          <select
            value={crop().fill ? 'fill' : 'fit'}
            onChange={(e) => update({ fill: e.currentTarget.value === 'fill' })}
          >
            <option value="fit">{props.fit.full}</option>
            <option value="fill">Fill Frame</option>
          </select>
        </label>
        <For each={['zoom', 'x', 'y'] as const}>
          {(key) => (
            <label>
              {{ zoom: 'Zoom', x: 'Horizontal Position', y: 'Vertical Position' }[key]}
              <input
                type="range"
                min={key === 'zoom' ? 1 : 0}
                max={key === 'zoom' ? 5 : 100}
                step={key === 'zoom' ? 0.05 : 1}
                value={crop()[key]}
                onInput={(e) => update({ [key]: e.currentTarget.valueAsNumber })}
              />
            </label>
          )}
        </For>
        <div class="admin-tools">
          <button class="admin-secondary" type="button" onClick={() => update({ x: 50, y: 50 })}>
            <Icon name="center" /> Center
          </button>
          <button class="admin-secondary" type="button" onClick={() => props.change({ ...props.original })}>
            <Icon name="restore" /> Reset Positioning
          </button>
        </div>
      </div>
    </div>
  );
}

export function PosterPosition(props: { listing: Listing; change: (value: Crop) => void }) {
  return (
    <Show when={!sampleDesign(props.listing) && props.listing.photo}>
      <ImagePosition crop={props.listing.crop ?? original} original={original} change={props.change}
        fit={{ label: 'Poster Fit', full: 'Show Full Poster' }}>
        <EventPoster event={props.listing} />
      </ImagePosition>
    </Show>
  );
}

export function EventPhotos(props: { items: EventPhoto[]; change: (items: EventPhoto[]) => void }) {
  const [progress, setProgress] = createSignal('');
  const [failed, setFailed] = createSignal<{ file: File; message: string }[]>([]);
  async function upload(files: File[]) {
    if (progress()) return;
    for (const [index, file] of files.entries()) {
      setProgress('Uploading ' + (index + 1) + ' of ' + files.length);
      try {
        if (props.items.length >= 20) throw Error('Remove a photo before uploading another.');
        if (file.size > 5242880) throw Error('Choose a file up to 5 MB.');
        const { path } = await api<{ path: string }>('images', file);
        props.change([...props.items, { src: path, caption: '', alt: '', home: false }]);
      } catch (err) {
        setFailed((list) => [...list, { file, message: (err as Error).message }]);
      }
    }
    setProgress('');
  }
  return (
    <section>
      <h2>Event Photos</h2>
      <p>
        Up to 20 photos, 5 MB each. Photos appear after the published event ends. Only upload photos you have
        permission to share.
      </p>
      <label class="admin-secondary upload" aria-busy={!!progress()}>
        <Icon name="camera" /> {progress() || 'Add Photos'}
        <input
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp"
          disabled={!!progress() || props.items.length >= 20}
          onChange={(e) => {
            void upload(Array.from(e.currentTarget.files ?? []));
            e.currentTarget.value = '';
          }}
        />
      </label>
      <For each={failed()}>
        {(entry) => (
          <div role="alert">
            {entry.file.name}: {entry.message}
            <button
              type="button"
              class="admin-link"
              disabled={!!progress()}
              onClick={() => {
                setFailed((list) => list.filter((f) => f !== entry));
                void upload([entry.file]);
              }}
            >
              Retry Upload
            </button>
          </div>
        )}
      </For>
      <Index each={props.items}>
        {(item, i) => {
          const name = 'Photo ' + (i + 1);
          function update(patch: Partial<EventPhoto>) {
            props.change(props.items.map((row, n) => (i === n ? { ...row, ...patch } : row)));
          }
          return (
            <div class="admin-person photo-editor" role="group" aria-label={name}>
              <span class="admin-person-number">{i + 1}</span>
              <div>
                <img src={item().src} class="admin-thumb" alt={item().alt} />
                <div class="photo-text">
                  <input
                    aria-label="Caption"
                    maxlength="500"
                    placeholder="Add a caption"
                    value={item().caption}
                    onInput={(e) => update({ caption: e.currentTarget.value })}
                  />
                  <div>
                    <span aria-hidden="true">Alt</span>
                    <input
                      aria-label="Alternative Text"
                      maxlength="250"
                      placeholder="Describe the photo for people who can’t see it"
                      value={item().alt}
                      onInput={(e) => update({ alt: e.currentTarget.value })}
                    />
                  </div>
                </div>
                <div class="photo-actions">
                  <label class="admin-check">
                    <input
                      type="checkbox"
                      aria-label="Show on Homepage"
                      checked={item().home}
                      onChange={(e) => update({ home: e.currentTarget.checked })}
                    />
                    Homepage
                  </label>
                </div>
              </div>
              <Order index={i} count={props.items.length} name={'photo ' + (i + 1)}
                move={(to) => props.change(move(props.items, i, to))}
                remove={() => props.change(props.items.filter((_, n) => n !== i))} />
            </div>
          );
        }}
      </Index>
    </section>
  );
}
