import { createMemo, createSignal, createUniqueId, For, Index, Show, type JSX } from 'solid-js';
import { createStore } from 'solid-js/store';
import type { Directory, Profile, RecordItem } from '../shared/admin';
import { maxSocialLinks, platformNames, platforms, socialLinksOf, type Platform, type SocialLink } from '../shared/socials';
import { isMainHost, type Crop, type Framing } from '../shared/events';
import { Icon } from '../components/Icon';
import { Portrait } from '../components/Portrait';
import { AdminDialog } from './Dialog';
import { api, labels } from './editor';
import { CropFrame } from './EventMedia';

const addressFields = ['name', 'region', 'street', 'suite', 'city', 'state', 'zip', 'country'] as const;

export function Address(props: {
  value: Partial<Profile>;
  change: (key: (typeof addressFields)[number], value: string) => void;
  custom?: boolean;
  readonly?: boolean;
}) {
  const names = {
    name: props.custom ? 'Location or Online Label' : 'Venue Name',
    region: 'Region',
    street: 'Street Address',
    suite: 'Suite or Room',
    city: 'City',
    state: 'State',
    zip: 'ZIP Code',
    country: 'Country',
  };
  const examples = {
    name: props.custom ? 'Community Hall or Online' : 'Community Hall',
    region: 'Northern Virginia',
    street: '123 Main Street',
    suite: 'Suite 200',
    city: 'Arlington',
    state: 'VA',
    zip: '22201',
    country: 'United States',
  };
  return (
    <div class="admin-grid">
      <For each={addressFields}>
        {(key) => (
          <label>
            {names[key]}
            <input
              required={!props.custom && key === 'name'}
              placeholder={props.readonly ? undefined : examples[key]}
              value={props.value[key] ?? ''}
              onInput={(e) => props.change(key, e.currentTarget.value)}
            />
          </label>
        )}
      </For>
    </div>
  );
}

const imageTypes = 'image/png,image/jpeg,image/webp';

function createUpload(done: (path: string) => void) {
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');
  async function upload(file?: File) {
    if (!file || busy()) return;
    setBusy(true);
    setError('');
    try {
      if (!imageTypes.split(',').includes(file.type)) throw new Error('Choose a PNG, JPEG or WebP image.');
      if (file.size > 5242880) throw new Error('Choose an image smaller than 5 MB.');
      done((await api<{ path: string }>('images', file)).path);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const [over, setOver] = createSignal(false);
  const drop = {
    onDragOver: (e: DragEvent) => {
      e.preventDefault();
      setOver(true);
    },
    onDragLeave: () => setOver(false),
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      setOver(false);
      void upload(e.dataTransfer?.files[0]);
    },
  };
  return { busy, error, upload, over, drop };
}

/** Opens the file picker. The label is the button, so it stays a native file field. */
function FileButton(props: { text: string; label?: string; plain?: boolean; busy: boolean; upload: (file?: File) => void }) {
  return (
    <label class="upload poster-prompt" classList={{ 'admin-secondary': !props.plain }}>
      <Icon name="upload" /> {props.busy ? 'Uploading…' : props.text}
      <input
        type="file"
        aria-label={props.label}
        disabled={props.busy}
        accept={imageTypes}
        onChange={(e) => {
          props.upload(e.currentTarget.files?.[0]);
          e.currentTarget.value = '';
        }}
      />
    </label>
  );
}

/** A wide drop area that takes uploads only. Built-in photos chosen in the past still show. */
export function ImageUpload(props: { label: string; value?: string | null; change: (value: string | null) => void; /** Shown instead of the image. */ poster?: JSX.Element }) {
  const id = createUniqueId();
  let root!: HTMLDivElement;
  const { busy, error, upload, over, drop } = createUpload((path) => props.change(path));
  const src = () => (props.value!.startsWith('/') ? props.value! : '/images/' + props.value + '-560.webp');
  return (
    <div class="poster-upload" role="group" aria-labelledby={id} aria-busy={busy()} ref={root}>
      <span id={id}>{props.label}</span>
      <div class="poster-drop" classList={{ 'poster-over': over() }} {...drop}>
        <Show when={props.poster} fallback={<Show when={props.value}><img src={src()} alt={props.label} /></Show>}>
          <div class="poster-sample">{props.poster}</div>
        </Show>
        <div class="poster-actions">
          <FileButton text={props.value ? 'Replace Image' : 'Upload Image'} plain={!props.value} busy={busy()} upload={upload} />
          <Show when={props.value}>
            <button
              type="button"
              class="admin-secondary admin-remove"
              disabled={busy()}
              onClick={() => {
                props.change(null);
                root.querySelector('input')?.focus();
              }}
            >
              <Icon name="delete" /> Remove Image
            </button>
          </Show>
        </div>
        <Show when={!props.value}>
          <small>PNG, JPEG or WebP, up to 5 MB</small>
        </Show>
      </div>
      <Show when={error()}>
        <p role="alert">{error()}</p>
      </Show>
    </div>
  );
}

const zones = [...new Set(['America/New_York', 'UTC', ...Intl.supportedValuesOf('timeZone')])];
const zoneName = (zone: string) => zone.replaceAll('_', ' ');

export type Option = { value: string; label: string };

/** A dropdown that filters as you type. Only a listed option can be chosen, so unfinished text returns to the last choice. */
export function SearchSelect(props: {
  label: string;
  listLabel: string;
  value: string;
  options: Option[];
  placeholder: string;
  empty: string;
  /** Keeps focus but ignores changes, for example while the last choice saves. */
  busy?: boolean;
  change: (value: string) => void;
}) {
  const id = createUniqueId();
  let input!: HTMLInputElement;
  let list!: HTMLUListElement;
  const [query, setQuery] = createSignal<string>();
  const [active, setActive] = createSignal(0);
  const open = () => query() !== undefined;
  const chosen = () => props.options.find((option) => option.value === props.value)?.label ?? '';
  const matches = createMemo(() => {
    const words = (query() ?? '').toLowerCase().split(/[\s_/]+/).filter(Boolean);
    return props.options.filter((option) => words.every((word) => option.label.toLowerCase().includes(word)));
  });
  function show(text: string) {
    if (props.busy) return;
    setQuery(text);
    setActive(text ? 0 : Math.max(0, matches().findIndex((option) => option.value === props.value)));
    list.children[active()]?.scrollIntoView({ block: 'nearest' });
  }
  function choose(option?: Option) {
    setQuery(undefined);
    if (option && option.value !== props.value) props.change(option.value);
    input.value = chosen();
  }
  function step(by: number) {
    if (!open()) return show('');
    setActive((i) => Math.min(matches().length - 1, Math.max(0, i + by)));
    list.children[active()]?.scrollIntoView({ block: 'nearest' });
  }
  return (
    <div class="search-select">
      <input
        ref={input}
        aria-label={props.label}
        title={props.label}
        role="combobox"
        autocomplete="off"
        spellcheck={false}
        placeholder={props.placeholder}
        readOnly={props.busy}
        aria-autocomplete="list"
        aria-expanded={open()}
        aria-controls={id}
        aria-activedescendant={open() && matches().length ? id + '-' + active() : undefined}
        value={chosen()}
        onFocus={(e) => e.currentTarget.select()}
        onClick={() => !open() && show('')}
        onInput={(e) => show(e.currentTarget.value)}
        onBlur={() => choose()}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') step(e.key === 'ArrowDown' ? 1 : -1);
          else if (e.key === 'Enter' && open()) choose(matches()[active()]);
          else if (e.key === 'Escape' && open()) choose();
          else return;
          e.preventDefault();
        }}
      />
      {/* Pressing an option must not blur the field, which would close the list first. */}
      <ul id={id} role="listbox" aria-label={props.listLabel} ref={list} hidden={!open()} onMouseDown={(e) => e.preventDefault()}>
        <Show when={open()}>
          <For each={matches()} fallback={<li role="presentation">{props.empty}</li>}>
            {(option, i) => (
              <li id={id + '-' + i()} role="option" aria-selected={i() === active()} onClick={() => choose(option)}>
                {option.label}
              </li>
            )}
          </For>
        </Show>
      </ul>
    </div>
  );
}

const zoneOptions = zones.map((zone) => ({ value: zone, label: zoneName(zone) }));

export function TimeZoneField(props: { value: string; change: (zone: string) => void }) {
  return (
    <div class="zone-field">
      <SearchSelect label="Time Zone" listLabel="Time Zones" placeholder="Search a city or region" empty="No matching time zones."
        options={zoneOptions} value={props.value} change={props.change} />
    </div>
  );
}

/**
 * The round image of a directory entry, shown as visitors see it as soon as it uploads.
 * A new image starts centered, and adjusting it is optional.
 */
function DirectoryImage(props: {
  label: string;
  value?: string;
  framing: Framing;
  readonly?: boolean;
  change: (image: string | undefined, framing: Framing) => void;
}) {
  const id = createUniqueId();
  const [open, setOpen] = createSignal(false);
  let root: HTMLDivElement | undefined;
  /** Uploading or removing swaps the controls, so focus moves to the ones that take their place. */
  function replace(image?: string) {
    // A field that is disabled while it uploads has already lost focus to the page.
    const active = document.activeElement;
    const focused = !active || active === document.body || root?.contains(active);
    if (!image) setOpen(false);
    props.change(image, { focus: undefined, zoom: undefined, fit: undefined });
    if (focused) root?.querySelector('input')?.focus();
  }
  const { busy, error, upload, over, drop } = createUpload(replace);
  const crop = () => {
    const [x, y] = (props.framing.focus ?? '50% 50%').split(' ').map((part) => parseInt(part));
    return { x, y, zoom: props.framing.zoom ?? 1, fill: props.framing.fit !== 'contain' };
  };
  function update(patch: Partial<Crop>) {
    const { x, y, zoom, fill } = { ...crop(), ...patch };
    props.change(props.value, { focus: Math.round(x) + '% ' + Math.round(y) + '%', zoom, fit: fill ? undefined : 'contain' });
  }
  return (
    <Show when={props.value || !props.readonly}>
      <div ref={root}>
        <Show when={props.value} fallback={<ImageUpload label={props.label} change={(value) => replace(value ?? undefined)} />}>
          <div class="image-field" classList={{ 'image-over': over() }} role="group" aria-labelledby={id} aria-busy={busy()}
            {...(props.readonly ? {} : drop)}>
            <span id={id}>{props.label}</span>
            <CropFrame crop={crop()} change={update} disabled={!open()} label={'Position of the ' + props.label.toLowerCase()} hint={id + '-hint'}>
              <Portrait src={props.value!} framing={props.framing} size={96} alt={props.label} />
            </CropFrame>
            <Show when={!props.readonly}>
              <div class="image-actions">
                <FileButton text="Replace" label={'Replace ' + props.label} busy={busy()} upload={upload} />
                <button type="button" class="admin-secondary" aria-expanded={open()} aria-label={'Adjust ' + props.label} onClick={() => setOpen(!open())}>
                  <Icon name="adjust" /> Adjust
                </button>
                <button type="button" class="admin-secondary admin-square admin-remove" disabled={busy()}
                  aria-label={'Remove ' + props.label} title={'Remove ' + props.label} onClick={() => replace()}>
                  <Icon name="close" />
                </button>
              </div>
              <Show when={open()}>
                <div class="image-adjust">
                  <label>
                    Zoom
                    <input type="range" min="1" max="5" step="0.05" value={crop().zoom} onInput={(e) => update({ zoom: e.currentTarget.valueAsNumber })} />
                  </label>
                  <div class="admin-switch" role="group" aria-label="Image Fit">
                    <button type="button" aria-pressed={crop().fill} title="Fill the circle" onClick={() => update({ fill: true })}>Fill</button>
                    <button type="button" aria-pressed={!crop().fill} title="Show the full image" onClick={() => update({ fill: false })}>Full</button>
                  </div>
                  <button type="button" class="admin-secondary" onClick={() => update({ x: 50, y: 50, zoom: 1 })}>
                    <Icon name="center" /> Center
                  </button>
                  <small id={id + '-hint'}>Drag the image or use the arrow keys to move it.</small>
                </div>
              </Show>
              <Show when={error()}>
                <p role="alert">{error()}</p>
              </Show>
            </Show>
          </div>
        </Show>
      </div>
    </Show>
  );
}

// A new row has no platform until one is chosen.
type SocialRow = { platform: Platform | ''; url: string };

function SocialLinks(props: {
  rows: SocialRow[];
  readonly?: boolean;
  change: (rows: SocialRow[]) => void;
  edit: (index: number, row: Partial<SocialRow>) => void;
}) {
  let list!: HTMLDivElement;
  let add!: HTMLButtonElement;
  function remove(index: number) {
    props.change(props.rows.filter((_, i) => i !== index));
    const buttons = list.querySelectorAll('button');
    (buttons[Math.min(index, buttons.length - 1)] ?? add).focus();
  }
  return (
    <section class="admin-socials" aria-labelledby="socials-title">
      <h3 id="socials-title">Social Media</h3>
      <Show when={props.readonly && !props.rows.length}><p>No social media added.</p></Show>
      <div class="admin-social-list" ref={list}>
        <Index each={props.rows}>
          {(row, i) => (
            <div class="admin-social" role="group" aria-label={'Social media ' + (i + 1)}>
              <select
                required
                aria-label="Platform"
                onChange={(e) => props.edit(i, { platform: e.currentTarget.value as Platform })}
              >
                <option value="" disabled selected={!row().platform}>Platform</option>
                <For each={platformNames}>
                  {(name) => <option value={name} selected={row().platform === name}>{platforms[name]}</option>}
                </For>
              </select>
              <input
                required
                type="url"
                pattern="https://.+"
                title="Enter a link that starts with https://"
                maxLength={2000}
                aria-label="Link"
                placeholder={props.readonly ? undefined : 'https://example.com'}
                value={row().url}
                onInput={(e) => props.edit(i, { url: e.currentTarget.value })}
              />
              <Show when={!props.readonly}>
                <button type="button" class="admin-secondary admin-square admin-remove" aria-label={'Remove social media ' + (i + 1)} onClick={() => remove(i)}>
                  <Icon name="close" />
                </button>
              </Show>
            </div>
          )}
        </Index>
      </div>
      <Show when={!props.readonly}>
        <button
          type="button"
          class="admin-secondary"
          ref={add}
          disabled={props.rows.length >= maxSocialLinks}
          onClick={() => {
            props.change([...props.rows, { platform: '', url: '' }]);
            Array.from(list.querySelectorAll('select')).at(-1)?.focus();
          }}
        >
          <Icon name="plus" /> Add Social Media
        </button>
      </Show>
    </section>
  );
}

export type ProfileEdit = { kind: Directory; item?: RecordItem; attach?: (id: string) => void };

const nameExamples: Record<Directory, string> = {
  hosts: 'Coffee Club', vendors: 'Local Coffee Roasters', collaborators: 'Alex Rivera', venues: 'Community Hall', speakers: 'Jamie Lee',
};

export function ProfileDialog(props: {
  edit: ProfileEdit;
  readonly?: boolean;
  close: () => void;
  save: (row: RecordItem) => void;
  uses: string[];
}) {
  const { kind, item } = props.edit;
  // An example in a read-only field could pass for saved data.
  const example = (text: string) => props.readonly ? undefined : text;
  const [data, set] = createStore<Profile>({ name: '', ...item?.data });
  // Copied so that edits never reach the saved record behind the dialog.
  const [socials, setSocials] = createStore<{ rows: SocialRow[] }>({ rows: socialLinksOf(data).map((row) => ({ ...row })) });
  const [error, setError] = createSignal('');
  const [busy, setBusy] = createSignal(false);
  async function save(e: SubmitEvent & { currentTarget: HTMLFormElement }) {
    e.preventDefault();
    if (busy() || e.currentTarget.querySelector('[aria-busy=true]')) return;
    if (kind === 'speakers' && !data.portrait) {
      setError('Upload a portrait.');
      return;
    }
    setBusy(true);
    try {
      const row = await api<RecordItem>('directory/' + kind, {
        id: item?.id,
        data: { ...data, socialLinks: socials.rows as SocialLink[] },
      });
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
    <AdminDialog title={(props.readonly ? 'View ' : item ? 'Edit ' : 'New ') + labels[kind]} close={props.close} busy={busy()}>
      <form onSubmit={save}>
        <fieldset disabled={props.readonly}>
        <Show
          when={kind === 'venues'}
          fallback={
            <label>
              Name
              {/* Every event finds its main host by this name. */}
              <input required readOnly={kind === 'hosts' && !!item && isMainHost(item.data)} placeholder={example(nameExamples[kind])} value={data.name} onInput={(e) => set('name', e.currentTarget.value)} />
            </label>
          }
        >
          <Address readonly={props.readonly} value={data} change={(k, v) => set(k, v)} />
        </Show>
        <Show
          when={kind === 'speakers'}
          fallback={
            <>
              <label>
                Short Description (Optional)
                <textarea
                  rows="3"
                  maxLength={600}
                  placeholder={example('One or two sentences about ' + (kind === 'venues' ? 'the space…' : 'who they are…'))}
                  value={data.bio ?? ''}
                  onInput={(e) => set('bio', e.currentTarget.value)}
                />
              </label>
              <DirectoryImage label={kind === 'collaborators' || kind === 'venues' ? 'Photo' : 'Logo'} value={data.logo} framing={data} readonly={props.readonly}
                change={(logo, framing) => set({ logo, ...framing })} />
            </>
          }
        >
          <label>
            Biography
            <textarea
              required
              rows="4"
              placeholder={example('Their background, work and interests…')}
              value={data.bio ?? ''}
              onInput={(e) => set('bio', e.currentTarget.value)}
            />
          </label>
          <DirectoryImage label="Portrait" value={data.portrait} framing={data} readonly={props.readonly}
            change={(portrait, framing) => set({ portrait, ...framing })} />
        </Show>
        <SocialLinks
          rows={socials.rows}
          readonly={props.readonly}
          change={(rows) => setSocials('rows', rows)}
          edit={(i, row) => setSocials('rows', i, row)}
        />
        </fieldset>
        <Show when={props.uses.length && !props.readonly}>
          <p>Changes apply to {props.uses.join(', ')}.</p>
        </Show>
        <Show when={error()}>
          <p role="alert">{error()}</p>
        </Show>
        <Show when={!props.readonly}>
          <div class="admin-dialog-actions">
            <button type="button" class="admin-secondary" disabled={busy()} onClick={props.close}>Cancel</button>
            <button class="button" disabled={busy()}>
              <Icon name="save" />
              {props.edit.attach ? 'Save and Attach' : 'Save ' + labels[kind]}
            </button>
          </div>
        </Show>
      </form>
    </AdminDialog>
  );
}
