import { createSignal, createUniqueId, For, onCleanup, onMount, Show } from 'solid-js';
import { Portal } from 'solid-js/web';
import { fullName, type AttendeeProfile } from '../shared/attendance';
import { Icon } from '../components/Icon';
import { AdminDialog } from './Dialog';

type Stock = { short: number; long: number; orientation: 'landscape' | 'portrait' };
// DK-2205 is a continuous 62 mm roll, cut to the long side.
const defaults: Stock = { short: 62, long: 86, orientation: 'landscape' };
const stockKey = 'third-spaece-name-tag-dk-2205';

function stockPreference(): Stock {
  try {
    const value = JSON.parse(localStorage.getItem(stockKey) ?? 'null') as Stock | null;
    if (value && validSize(value.short) && validSize(value.long) && value.short <= value.long &&
      ['landscape', 'portrait'].includes(value.orientation)) return value;
  } catch {
    // Printing also works when browser storage is unavailable.
  }
  return defaults;
}

const validSize = (mm: number) => Number.isFinite(mm) && mm >= 15 && mm <= 300;

export function AttendanceBadge(props: {
  profile: AttendeeProfile;
  organization?: { name: string; logo?: string; role: string };
  close: () => void;
}) {
  let form!: HTMLFormElement;
  let preview!: HTMLDivElement;
  let printLogo: HTMLImageElement | undefined;
  const initial = stockPreference();
  const name = fullName(props.profile);
  const nameId = createUniqueId();
  const [nameFormat, setNameFormat] = createSignal<'custom' | 'full' | 'first'>('full');
  const [customName, setCustomName] = createSignal(name);
  const printedName = () => ({ custom: customName(), full: name, first: props.profile.firstName })[nameFormat()];
  const [title, setTitle] = createSignal(false);
  const [jobTitle, setJobTitle] = createSignal(props.profile.jobTitle);
  const [company, setCompany] = createSignal(false);
  const [role, setRole] = createSignal(!!props.organization);
  const [logo, setLogo] = createSignal(!!props.organization?.logo);
  const [short, setShort] = createSignal(initial.short);
  const [long, setLong] = createSignal(initial.long);
  const [orientation, setOrientation] = createSignal<Stock['orientation']>(initial.orientation);
  const [error, setError] = createSignal('');
  const [printing, setPrinting] = createSignal(false);
  const [previewWidth, setPreviewWidth] = createSignal(0);
  const landscape = () => orientation() === 'landscape';
  const width = () => landscape() ? long() : short();
  const height = () => landscape() ? short() : long();
  const sizeValid = () => validSize(short()) && validSize(long()) && short() <= long();
  const hasLogo = () => logo() && !!props.organization?.logo;

  onMount(() => {
    const observer = new ResizeObserver(() => setPreviewWidth(preview.clientWidth));
    observer.observe(preview);
    onCleanup(() => observer.disconnect());
  });

  async function print() {
    setError('');
    if (!form.reportValidity()) return;
    if (!sizeValid() || !printedName().trim()) {
      setError('Enter a name and a short side no longer than the long side.');
      return;
    }
    setPrinting(true);
    try {
      if (hasLogo()) {
        try { await printLogo?.decode(); }
        catch { setError('The logo could not load. Try again or clear Show Logo.'); return; }
      }
      try {
        localStorage.setItem(stockKey, JSON.stringify({ short: short(), long: long(), orientation: orientation() }));
      } catch {
        // The current print still uses the selected dimensions.
      }
      window.print();
    } finally {
      setPrinting(false);
    }
  }

  function label(forPrint = false) {
    const length = () => printedName().trim().length;
    return <div class="attendance-tag" style={{ width: width() + 'mm', height: height() + 'mm' }}>
      <div class="attendance-tag-inner">
        <Show when={role() && props.organization}>
          <div class="attendance-tag-role">{props.organization!.role}</div>
        </Show>
        <div class="attendance-tag-name" style={{ 'font-size': length() < 23 ? '9cqw' : length() < 48 ? '6.5cqw' : '4.5cqw' }}>
          {printedName().trim()}
        </div>
        <Show when={title() && jobTitle().trim()}>
          <div class="attendance-tag-detail">{jobTitle().trim()}</div>
        </Show>
        <Show when={company() && (props.organization?.name || props.profile.company)}>
          <div class="attendance-tag-detail">{props.organization?.name || props.profile.company}</div>
        </Show>
        <Show when={hasLogo()}>
          <img src={props.organization!.logo} alt={props.organization!.name} ref={element => {
            if (forPrint) printLogo = element;
          }}/>
        </Show>
      </div>
    </div>;
  }

  return <>
    <AdminDialog title="Name Tag" close={props.close}>
      <form ref={form} onSubmit={event => { event.preventDefault(); void print(); }}>
        <div class="attendance-name">
          <label for={nameId}>Printed Name</label>
          <div class="admin-switch" role="group" aria-label="Name Format">
            <For each={[['custom', 'Custom'], ['full', 'Full Name'], ['first', 'First Name Only']] as const}>{([format, text]) =>
              <Show when={format !== 'first' || props.profile.firstName}>
                <button type="button" aria-pressed={nameFormat() === format} onClick={() => setNameFormat(format)}>{text}</button>
              </Show>
            }</For>
          </div>
          <input id={nameId} required readonly={nameFormat() !== 'custom'} placeholder="Alex Rivera" maxLength={240} value={printedName()}
            onInput={event => setCustomName(event.currentTarget.value)}/>
        </div>
        <div class="admin-tools">
          <label class="admin-check"><input type="checkbox" checked={title()}
            onChange={event => setTitle(event.currentTarget.checked)}/> Show Job Title</label>
          <Show when={props.profile.company || props.organization}>
            <label class="admin-check"><input type="checkbox" checked={company()}
              onChange={event => setCompany(event.currentTarget.checked)}/> Show Company</label>
          </Show>
          <Show when={props.organization}>
            <label class="admin-check"><input type="checkbox" checked={role()}
              onChange={event => setRole(event.currentTarget.checked)}/> Show Role</label>
          </Show>
          <Show when={props.organization?.logo}>
            <label class="admin-check"><input type="checkbox" checked={logo()}
              onChange={event => setLogo(event.currentTarget.checked)}/> Show Logo</label>
          </Show>
        </div>
        <Show when={title()}>
          <label>Printed Job Title <input placeholder="Event Manager" maxLength={150} value={jobTitle()}
            onInput={event => setJobTitle(event.currentTarget.value)}/></label>
        </Show>
        {/* The preview is the printed label at its real size, scaled to fit, so its text always wraps the same way. */}
        <div class="attendance-preview" ref={preview} style={{
          'aspect-ratio': sizeValid() ? width() + '/' + height() : '86/62',
          '--scale': previewWidth() / (width() * 96 / 25.4),
        }}>
          <Show when={sizeValid()}>{label()}</Show>
        </div>
        <details>
          <summary>Label Settings ({width()} × {height()} mm)</summary>
          <div class="admin-grid attendance-label-settings">
            <label>Short Side (mm) <input type="number" required min={15} max={300} step="0.1" placeholder="62"
              value={short() || ''} onInput={event => setShort(event.currentTarget.valueAsNumber)}/></label>
            <label>Long Side (mm) <input type="number" required min={15} max={300} step="0.1" placeholder="86"
              value={long() || ''} onInput={event => setLong(event.currentTarget.valueAsNumber)}/></label>
            <label>Orientation <select value={orientation()} onChange={event => setOrientation(event.currentTarget.value as Stock['orientation'])}>
              <option value="landscape">Landscape</option><option value="portrait">Portrait</option>
            </select></label>
            <button type="button" class="admin-secondary" onClick={() => {
              setShort(defaults.short);
              setLong(defaults.long);
              setOrientation(defaults.orientation);
            }}>Reset to DK-2205</button>
          </div>
        </details>
        <Show when={error()}><p role="alert">{error()}</p></Show>
        <div class="admin-dialog-actions">
          <button class="button" type="submit" disabled={printing()}><Icon name="print" />Print Name Tag</button>
        </div>
      </form>
    </AdminDialog>
    <Show when={sizeValid()}>
      <Portal>
        <div class="attendance-print" aria-hidden="true">
          <style>{'@page { size: ' + width() + 'mm ' + height() + 'mm; margin: 0; }'}</style>
          {label(true)}
        </div>
      </Portal>
    </Show>
  </>;
}
