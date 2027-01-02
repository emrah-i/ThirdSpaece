import { createEffect, createSignal, For, onCleanup, onMount, Show, type JSX } from 'solid-js';
import { fontSizes, nameTagSchema, type NameTagItems, type NameTagSettings } from '../shared/nameTag';

export type NameTagContent = {
  name: string; role?: string; jobTitle?: string; company?: string;
};
const sizes = [['nameSize', 'Name'], ['roleSize', 'Role'], ['jobTitleSize', 'Job Title'], ['companySize', 'Company']] as const;
type FontSize = typeof sizes[number][0];

/** Width and height in millimeters, as printed. */
export const tagSize = (tag: NameTagSettings) =>
  tag.orientation === 'landscape' ? [tag.long, tag.short] : [tag.short, tag.long];
export const validTag = (tag: NameTagSettings) => nameTagSchema.safeParse(tag).success;

export function NameTag(props: { tag: NameTagSettings; content: NameTagContent }) {
  const points = (size: FontSize) => ({ 'font-size': props.tag[size] + 'pt' });
  return <div class="attendance-tag" style={{ width: tagSize(props.tag)[0] + 'mm', height: tagSize(props.tag)[1] + 'mm' }}>
    <div class="attendance-tag-inner">
      <Show when={props.content.role}>{role => <div class="attendance-tag-role" style={points('roleSize')}>{role()}</div>}</Show>
      <div class="attendance-tag-name" style={points('nameSize')}>{props.content.name}</div>
      <Show when={props.content.jobTitle}>{text => <div class="attendance-tag-detail" style={points('jobTitleSize')}>{text()}</div>}</Show>
      <Show when={props.content.company}>{text => <div class="attendance-tag-detail" style={points('companySize')}>{text()}</div>}</Show>
    </div>
  </div>;
}

/** The printed label at its real size, scaled to fit, so its text always wraps the same way. */
export function NameTagPreview(props: { tag: NameTagSettings; content: NameTagContent }) {
  let box!: HTMLDivElement;
  const [width, setWidth] = createSignal(0);
  onMount(() => {
    const observer = new ResizeObserver(() => setWidth(box.clientWidth));
    observer.observe(box);
    onCleanup(() => observer.disconnect());
  });
  return <div class="attendance-preview" ref={box} style={{
    'aspect-ratio': validTag(props.tag) ? tagSize(props.tag).join('/') : '86/60',
    '--scale': width() / (tagSize(props.tag)[0] * 96 / 25.4),
  }}>
    <Show when={validTag(props.tag)}><NameTag tag={props.tag} content={props.content}/></Show>
  </div>;
}

function NumberField(props: { label: string; name?: string; min: number; max: number; step: number; placeholder: string; value: number; change: (value: number) => void }) {
  let input!: HTMLInputElement;
  // Leaves the field alone while someone types in it, so an unfinished number such as “9.” stays.
  createEffect(() => {
    const value = props.value;
    if (document.activeElement !== input) input.value = Number.isFinite(value) ? String(value) : '';
  });
  return <label>{props.label} <input ref={input} type="number" aria-label={props.name} required min={props.min} max={props.max} step={props.step}
    placeholder={props.placeholder} onInput={event => props.change(event.currentTarget.valueAsNumber)}/></label>;
}

/** The label on one line and every font size on the next. Shared by the Settings page and the name tag dialog. */
export function NameTagFields(props: { tag: NameTagSettings; change: (part: Partial<NameTagSettings>) => void; children?: JSX.Element }) {
  return <div class="attendance-label-settings">
    <div>
      <NumberField label="Short Side (mm)" min={15} max={300} step={0.1} placeholder="60" value={props.tag.short} change={short => props.change({ short })}/>
      <NumberField label="Long Side (mm)" min={15} max={300} step={0.1} placeholder="86" value={props.tag.long} change={long => props.change({ long })}/>
      <label>Orientation <select value={props.tag.orientation}
        onChange={event => props.change({ orientation: event.currentTarget.value as NameTagSettings['orientation'] })}>
        <option value="landscape">Landscape</option><option value="portrait">Portrait</option>
      </select></label>
    </div>
    <p>Font Sizes (pt)</p>
    <div>
      <For each={sizes}>{([size, text]) =>
        <NumberField label={text} name={text + ' Font Size (pt)'} min={fontSizes.min} max={fontSizes.max} step={0.5} placeholder={size === 'nameSize' ? '22' : '9.5'}
          value={props.tag[size]} change={value => props.change({ [size]: value })}/>
      }</For>
    </div>
    {props.children}
  </div>;
}

/** What a name tag says. Shared by the defaults and the Check-In app. */
export function NameTagItemFields(props: { items: NameTagItems; change: (part: Partial<NameTagItems>) => void }) {
  return <>
    <div class="admin-switch" role="group" aria-label="Name Format">
      <For each={[['full', 'Full Name'], ['first', 'First Name Only']] as const}>{([name, text]) =>
        <button type="button" aria-pressed={props.items.name === name} onClick={() => props.change({ name })}>{text}</button>}</For>
    </div>
    <div class="admin-tools">
      <For each={[['jobTitle', 'Show Job Title'], ['company', 'Show Company'], ['role', 'Show Role']] as const}>{([item, text]) =>
        <label class="admin-check"><input type="checkbox" checked={props.items[item]} onChange={event => props.change({ [item]: event.currentTarget.checked })}/> {text}</label>}</For>
    </div>
  </>;
}
