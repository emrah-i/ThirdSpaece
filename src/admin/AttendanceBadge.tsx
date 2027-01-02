import { createSignal, createUniqueId, For, onCleanup, Show } from 'solid-js';
import { Portal } from 'solid-js/web';
import { fullName, type AttendeeProfile } from '../shared/attendance';
import { fittedNameSize, type NameTagDefaults, type NameTagSettings } from '../shared/nameTag';
import { Icon } from '../components/Icon';
import { AdminDialog } from './Dialog';
import { NameTag, NameTagFields, NameTagPreview, tagSize, validTag, type NameTagContent } from './NameTag';

export type NameTagPerson = { profile: AttendeeProfile; organization?: { name: string; role: string } };

/** Prints one name tag, or one for each selected guest with the same settings. */
export function AttendanceBadge(props: {
  /** At least one. */
  people: NameTagPerson[];
  /** Saved on the Settings page. */
  defaults: NameTagDefaults;
  /** Called once the browser's print window closes, whether or not anything printed. */
  printed: () => void;
  close: () => void;
}) {
  let form!: HTMLFormElement;
  const { people } = props;
  // Only a single tag has text of its own. Several share everything except the guests' details.
  const single = people.length === 1 ? people[0] : undefined;
  const nameId = createUniqueId();
  const { items, ...defaultSizes } = props.defaults;
  const [nameFormat, setNameFormat] = createSignal<'custom' | 'full' | 'first'>(people.some(person => person.profile.firstName) ? items.name : 'full');
  const [customName, setCustomName] = createSignal(single ? fullName(single.profile) : '');
  const [title, setTitle] = createSignal(items.jobTitle && people.some(person => person.profile.jobTitle));
  const [jobTitle, setJobTitle] = createSignal(single?.profile.jobTitle ?? '');
  const [company, setCompany] = createSignal(items.company);
  const [role, setRole] = createSignal(items.role && people.some(person => person.organization));
  const [sizes, setSizes] = createSignal<NameTagSettings>(defaultSizes);
  /** Set once someone types a size for a single name. Until then it follows the length of the name. */
  const [nameSize, setNameSize] = createSignal<number>();
  const [shown, setShown] = createSignal(0);
  const [error, setError] = createSignal('');
  const [done, setDone] = createSignal(false);

  const companyOf = (person: NameTagPerson) => person.organization?.name || person.profile.company;
  const printedName = (person: NameTagPerson) => ({
    custom: customName(), full: fullName(person.profile), first: person.profile.firstName || fullName(person.profile),
  })[nameFormat()];
  const tag = (person: NameTagPerson): NameTagSettings =>
    ({ ...sizes(), nameSize: nameSize() ?? fittedNameSize(sizes().nameSize, printedName(person)) });
  const content = (person: NameTagPerson): NameTagContent => ({
    name: printedName(person).trim(),
    role: role() ? person.organization?.role : undefined,
    jobTitle: title() ? (single ? jobTitle() : person.profile.jobTitle).trim() : undefined,
    company: company() ? companyOf(person) : undefined,
  });
  /** Several names shrink one by one, so their field holds the size they start from. */
  const fields = () => single ? tag(single) : sizes();

  function change(part: Partial<NameTagSettings>) {
    if (single && part.nameSize !== undefined) setNameSize(part.nameSize);
    else setSizes({ ...sizes(), ...part });
  }

  function print() {
    setError('');
    if (!form.reportValidity()) return;
    if (!validTag(fields()) || single && !printedName(single).trim()) {
      setError('Enter a name and a short side no longer than the long side.');
      return;
    }
    window.print();
    // Phones return before their print sheet has drawn the tags, so these stay until the page is used again.
    setDone(true);
    window.addEventListener('pointerdown', props.close);
    window.addEventListener('keydown', props.close);
    props.printed();
  }
  onCleanup(() => {
    window.removeEventListener('pointerdown', props.close);
    window.removeEventListener('keydown', props.close);
  });

  return <>
    <Show when={!done()}>
      <AdminDialog title={single ? 'Name Tag' : 'Name Tags'} close={props.close}>
        <form ref={form} onSubmit={event => { event.preventDefault(); print(); }}>
          <div class="attendance-name">
            <Show when={single} fallback={<span class="attendance-name-label">Printed Name</span>}><label for={nameId}>Printed Name</label></Show>
            <div class="admin-switch" role="group" aria-label="Name Format">
              <For each={[['custom', 'Custom'], ['full', 'Full Name'], ['first', 'First Name Only']] as const}>{([format, text]) =>
                <Show when={format === 'full' || (format === 'custom' ? single : people.some(person => person.profile.firstName))}>
                  <button type="button" aria-pressed={nameFormat() === format} onClick={() => setNameFormat(format)}>{text}</button>
                </Show>
              }</For>
            </div>
            <Show when={single}>{person =>
              <input id={nameId} required readonly={nameFormat() !== 'custom'} placeholder="Alex Rivera" maxLength={240} value={printedName(person())}
                onInput={event => setCustomName(event.currentTarget.value)}/>
            }</Show>
          </div>
          <div class="admin-tools">
            <Show when={single || people.some(person => person.profile.jobTitle)}>
              <label class="admin-check"><input type="checkbox" checked={title()}
                onChange={event => setTitle(event.currentTarget.checked)}/> Show Job Title</label>
            </Show>
            <Show when={people.some(companyOf)}>
              <label class="admin-check"><input type="checkbox" checked={company()}
                onChange={event => setCompany(event.currentTarget.checked)}/> Show Company</label>
            </Show>
            <Show when={people.some(person => person.organization)}>
              <label class="admin-check"><input type="checkbox" checked={role()}
                onChange={event => setRole(event.currentTarget.checked)}/> Show Role</label>
            </Show>
          </div>
          <Show when={single && title()}>
            <label>Printed Job Title <input placeholder="Event Manager" maxLength={150} value={jobTitle()}
              onInput={event => setJobTitle(event.currentTarget.value)}/></label>
          </Show>
          <NameTagPreview tag={tag(people[shown()])} content={content(people[shown()])}/>
          <Show when={!single}>
            <div class="attendance-pages" role="group" aria-label="Preview">
              <button type="button" class="admin-secondary admin-square" aria-label="Previous Name Tag" title="Previous Name Tag"
                disabled={!shown()} onClick={() => setShown(shown() - 1)}><Icon name="arrow-left" /></button>
              <span aria-live="polite">{shown() + 1} of {people.length}</span>
              <button type="button" class="admin-secondary admin-square" aria-label="Next Name Tag" title="Next Name Tag"
                disabled={shown() === people.length - 1} onClick={() => setShown(shown() + 1)}><Icon name="arrow-right" /></button>
            </div>
          </Show>
          <details class="attendance-sizes">
            <summary>Label and Font Sizes ({tagSize(sizes()).join(' × ')} mm)</summary>
            <NameTagFields tag={fields()} change={change}>
              <button type="button" class="admin-secondary" onClick={() => {
                setNameSize(undefined);
                setSizes(defaultSizes);
              }}>Reset to Defaults</button>
            </NameTagFields>
          </details>
          <Show when={error()}><p role="alert">{error()}</p></Show>
          <div class="admin-dialog-actions">
            <button class="button" type="submit"><Icon name="print" />
              {single ? 'Print Name Tag' : 'Print ' + people.length + ' Name Tags'}</button>
          </div>
        </form>
      </AdminDialog>
    </Show>
    <Show when={validTag(fields())}>
      <Portal>
        <div class="attendance-print" aria-hidden="true">
          <style>{'@page { size: ' + tagSize(sizes()).map(side => side + 'mm').join(' ') + '; margin: 0; }'}</style>
          <For each={people}>{person => <NameTag tag={tag(person)} content={content(person)}/>}</For>
        </div>
      </Portal>
    </Show>
  </>;
}
