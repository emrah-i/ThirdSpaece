import { createSignal, For, onMount, Show } from 'solid-js';
import { createStore } from 'solid-js/store';
import { photos } from '../content/community';
import type { Directory, Profile, RecordItem } from '../shared/admin';
import { Icon } from '../components/Icon';
import { api, labels } from './editor';

const addressFields = ['name', 'street', 'suite', 'city', 'state', 'zip', 'country'] as const;

export function Address(props: {
  value: Partial<Profile>;
  change: (key: (typeof addressFields)[number], value: string) => void;
  custom?: boolean;
}) {
  const names = {
    name: props.custom ? 'Location or online label' : 'Venue name',
    street: 'Street address',
    suite: 'Suite or room',
    city: 'City',
    state: 'State',
    zip: 'ZIP code',
    country: 'Country',
  };
  return (
    <div class="admin-grid">
      <For each={addressFields}>
        {(key) => (
          <label>
            {names[key]}
            <input
              required={!props.custom && key === 'name'}
              value={props.value[key] ?? ''}
              onInput={(e) => props.change(key, e.currentTarget.value)}
            />
          </label>
        )}
      </For>
    </div>
  );
}

export function ImageField(props: {
  label: string;
  value?: string | null;
  cover?: boolean;
  change: (value: string) => void;
}) {
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');
  const src = () => (props.value?.startsWith('/') ? props.value : '/images/' + props.value + '-560.webp');
  const option = (key: string) => (props.cover ? key : '/images/' + key + '-560.webp');
  async function upload(file: File) {
    setBusy(true);
    setError('');
    try {
      if (file.size > 5242880) throw new Error('Choose an image smaller than 5 MB.');
      const result = await api<{ path: string }>('images', file);
      props.change(result.path);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div class="admin-media" aria-busy={busy()}>
      <Show
        when={props.value}
        fallback={
          <div class="admin-thumb">
            <Icon name="camera" />
          </div>
        }
      >
        <img class="admin-thumb" src={src()} alt="Selected image" />
      </Show>
      <label>
        {props.label}
        <select disabled={busy()} onChange={(e) => props.change(e.currentTarget.value)}>
          <option value="" selected={!props.value}>
            Use default
          </option>
          <Show when={props.value?.startsWith('/api/media/')}>
            <option selected value={props.value!}>
              Uploaded image
            </option>
          </Show>
          <For each={Object.keys(photos)}>
            {(key) => (
              <option selected={props.value === option(key)} value={option(key)}>
                {key.replaceAll('-', ' ')}
              </option>
            )}
          </For>
        </select>
      </label>
      <label class="admin-secondary upload">
        {busy() ? 'Uploading…' : 'Upload image'}
        <input
          type="file"
          disabled={busy()}
          accept="image/png,image/jpeg,image/webp"
          onChange={(e) => {
            const file = e.currentTarget.files?.[0];
            if (file) void upload(file);
            e.currentTarget.value = '';
          }}
        />
      </label>
      <Show when={error()}>
        <p role="alert">{error()}</p>
      </Show>
    </div>
  );
}

export type ProfileEdit = { kind: Directory; item?: RecordItem; attach?: (id: string) => void };

export function ProfileDialog(props: {
  edit: ProfileEdit;
  close: () => void;
  save: (row: RecordItem) => void;
  uses: string[];
}) {
  const { kind, item } = props.edit;
  const [data, set] = createStore<Profile>({ name: '', ...item?.data });
  const [error, setError] = createSignal('');
  const [busy, setBusy] = createSignal(false);
  let dialog!: HTMLDialogElement;
  onMount(() => dialog.showModal());
  function position(index: number, value?: number) {
    const parts = (data.focus || '50% 50%').split(' ');
    if (value !== undefined) {
      parts[index] = value + '%';
      set('focus', parts.join(' '));
    }
    return parseInt(parts[index]);
  }
  async function save(e: SubmitEvent) {
    e.preventDefault();
    if (busy() || dialog.querySelector('[aria-busy=true]')) return;
    if (kind === 'speakers' && !data.portrait) {
      setError('Choose a portrait.');
      return;
    }
    setBusy(true);
    try {
      const row = await api<RecordItem>('directory/' + kind, { id: item?.id, data });
      props.save(row);
      props.edit.attach?.(row.id);
      props.close();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <dialog ref={dialog} class="admin-dialog" aria-labelledby="profile-title" onCancel={props.close}>
      <form onSubmit={save}>
        <div class="admin-row">
          <h2 id="profile-title">
            {item ? 'Edit' : 'New'} {labels[kind]}
          </h2>
          <button type="button" aria-label="Close" onClick={props.close}>
            <Icon name="close" />
          </button>
        </div>
        <Show
          when={kind === 'venues'}
          fallback={
            <label>
              Name
              <input required value={data.name} onInput={(e) => set('name', e.currentTarget.value)} />
            </label>
          }
        >
          <Address value={data} change={(k, v) => set(k, v)} />
        </Show>
        <Show
          when={kind === 'speakers'}
          fallback={
            <>
              <label>
                Website or social link
                <input
                  type="url"
                  placeholder="https://"
                  value={data.socialUrl ?? ''}
                  onInput={(e) => set('socialUrl', e.currentTarget.value)}
                />
              </label>
              <Show when={kind !== 'venues'}>
                <ImageField label="Logo" value={data.logo} change={(v) => set('logo', v || undefined)} />
              </Show>
            </>
          }
        >
          <label>
            Biography
            <textarea
              required
              rows="4"
              value={data.bio ?? ''}
              onInput={(e) => set('bio', e.currentTarget.value)}
            />
          </label>
          <ImageField label="Portrait" value={data.portrait} change={(v) => set('portrait', v || undefined)} />
          <div class="admin-row">
            <Show when={data.portrait}>
              <div class="speaker-portrait">
                <img
                  src={data.portrait}
                  alt="Crop preview"
                  style={{ 'object-position': data.focus, 'transform-origin': data.focus, scale: data.zoom }}
                />
              </div>
            </Show>
            <For each={['Horizontal', 'Vertical']}>
              {(axis, i) => (
                <label>
                  {axis}
                  <input
                    type="range"
                    value={position(i())}
                    onInput={(e) => position(i(), e.currentTarget.valueAsNumber)}
                  />
                </label>
              )}
            </For>
            <label>
              Zoom
              <input
                type="range"
                min="1"
                max="5"
                step=".1"
                value={data.zoom ?? 1}
                onInput={(e) => set('zoom', e.currentTarget.valueAsNumber)}
              />
            </label>
          </div>
        </Show>
        <Show when={props.uses.length}>
          <p>Changes apply to {props.uses.join(', ')}.</p>
        </Show>
        <Show when={error()}>
          <p role="alert">{error()}</p>
        </Show>
        <button class="button" disabled={busy()}>
          {props.edit.attach ? 'Save and attach' : 'Save ' + labels[kind].toLowerCase()}
        </button>
      </form>
    </dialog>
  );
}
