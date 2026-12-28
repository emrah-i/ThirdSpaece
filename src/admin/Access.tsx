import { createEffect, createSignal, For, on, onMount, Show } from 'solid-js';
import { Icon } from '../components/Icon';
import { paths, rolesPath, settingsPath } from '../shared/adminRoutes';
import {
  actions, areas, publishing, expandPermissions, implied, type Access, type Permission, type StaffMember, type StaffRole,
} from '../shared/permissions';
import { AdminDialog, confirmAction } from './Dialog';
import { api } from './editor';
import { LoadError } from './LoadError';
import { Message } from './Messages';
import { PeopleSkeleton, RolesSkeleton } from './Skeleton';
import { StatusTile, StatusWord } from './Status';

const heading = (text: string) => text[0].toUpperCase() + text.slice(1);
const status = (person: StaffMember) => (!person.active ? 'Disabled' : person.ready ? 'Active' : 'Invited');
type SetupLink = { name: string; email: string; url: string; emailed: boolean };

function PersonDialog(props: { person?: StaffMember; roles: StaffRole[]; close: () => void; saved: (link?: SetupLink) => void }) {
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');
  const [role, setRole] = createSignal(props.person?.role_id ?? '');
  async function submit(event: SubmitEvent & { currentTarget: HTMLFormElement }) {
    event.preventDefault();
    if (busy()) return;
    const data = Object.fromEntries(new FormData(event.currentTarget)) as { name: string; email: string; role_id: string };
    setBusy(true);
    setError('');
    try {
      if (props.person) {
        await api('staff/' + props.person.id, { name: data.name, role_id: data.role_id }, 'PATCH');
        props.saved();
      } else {
        const link = await api<{ url: string; emailed: boolean }>('staff', data);
        props.saved({ ...link, name: data.name, email: data.email });
      }
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  return (
    <AdminDialog title={props.person ? 'Edit Person' : 'Invite Person'} close={props.close} busy={busy()}>
      <form onSubmit={submit} aria-busy={busy()}>
        <label>Name<input name="name" required placeholder="Alex Rivera" maxlength="120" value={props.person?.name ?? ''} /></label>
        <Show when={!props.person} fallback={<p>{props.person?.email}</p>}>
          <label>Email Address<input type="email" name="email" placeholder="name@example.com" required autocomplete="off" /></label>
        </Show>
        <label>Role
          <select name="role_id" required value={role()} onChange={(e) => setRole(e.currentTarget.value)}>
            <option value="" disabled selected={!role()}>Choose a Role</option>
            <For each={props.roles}>{(r) => <option value={r.id} selected={r.id === role()}>{r.name}</option>}</For>
          </select>
        </label>
        <Show when={props.roles.find((r) => r.id === role())?.description}>{(text) => <p>{text()}</p>}</Show>
        <Show when={error()}><p role="alert">{error()}</p></Show>
        <div class="admin-dialog-actions">
          <button type="button" class="admin-secondary" disabled={busy()} onClick={props.close}>Cancel</button>
          <button class="button" disabled={busy()}>{props.person && <Icon name="save" />}{busy() ? 'Saving…' : props.person ? 'Save Changes' : 'Create Invite'}</button>
        </div>
      </form>
    </AdminDialog>
  );
}

function LinkDialog(props: { link: SetupLink; close: () => void }) {
  let field!: HTMLInputElement;
  const [feedback, setFeedback] = createSignal('');
  async function copy() {
    try {
      await navigator.clipboard.writeText(props.link.url);
      setFeedback('Link copied.');
    } catch {
      field.select();
      setFeedback('Copy the selected link.');
    }
  }
  return (
    <AdminDialog title="Setup Link" close={props.close}>
        <Show when={props.link.emailed}
          fallback={<p class="admin-warning">No email was sent. Copy this link and send it to {props.link.name} yourself.</p>}>
          <p>We emailed this link to {props.link.email}. You can also share it yourself.</p>
        </Show>
        <label>Link for {props.link.name}
          <input ref={field} readonly value={props.link.url} onFocus={(e) => e.currentTarget.select()} />
        </label>
        <p>Anyone with this link can set up the account. It works once and expires. You won’t see it again, but you can create a new one.</p>
        <Show when={feedback()}><p role="status">{feedback()}</p></Show>
        <div class="admin-dialog-actions">
          <button type="button" class="button" onClick={copy}>Copy Link</button>
        </div>
    </AdminDialog>
  );
}

function RoleDialog(props: { role?: StaffRole; people: number; close: () => void; saved: (name: string) => void }) {
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');
  // Keep only deliberate choices, so clearing one also clears the read access it brought in.
  const stored = props.role?.permissions ?? [];
  const [chosen, setChosen] = createSignal<Permission[]>(stored.filter((p) => !implied(stored, p)));
  const granted = () => expandPermissions(chosen());
  const toggle = (permission: Permission, on: boolean) =>
    setChosen(on ? [...chosen(), permission] : chosen().filter((p) => p !== permission));
  async function submit(event: SubmitEvent & { currentTarget: HTMLFormElement }) {
    event.preventDefault();
    if (busy()) return;
    const { name, description } = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    if (!granted().length) return setError('Choose at least one permission.');
    setBusy(true);
    setError('');
    try {
      await api('roles', { id: props.role?.id, name, description, permissions: granted() });
      props.saved(name.trim());
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  function Cell(cell: { permission: Permission; label: string }) {
    const locked = () => implied(chosen(), cell.permission);
    return (
      <td>
        <label>
          <span class="sr-only">{cell.label}</span>
          <input type="checkbox" checked={granted().includes(cell.permission)} disabled={locked()}
            title={locked() ? 'Included with another permission' : undefined}
            onChange={(e) => toggle(cell.permission, e.currentTarget.checked)} />
        </label>
      </td>
    );
  }
  return (
    <AdminDialog title={props.role ? 'Edit Role' : 'New Role'} class="admin-role" close={props.close} busy={busy()}>
      <form onSubmit={submit} aria-busy={busy()}>
        <label>Role Name<input name="name" required placeholder="Event Coordinator" maxlength="60" value={props.role?.name ?? ''} /></label>
        <label>Description (Optional)<input name="description" placeholder="What this role is for" maxlength="200" value={props.role?.description ?? ''} /></label>
        <table class="admin-permissions">
          <caption class="sr-only">Permissions</caption>
          <thead><tr>
            <th scope="col">Area</th>
            <For each={[...actions, 'publish']}>{(action) => <th scope="col">{heading(action)}</th>}</For>
          </tr></thead>
          <tbody>
            <For each={areas}>{(area) => (
              <tr>
                <th scope="row">{heading(area)}</th>
                <For each={actions}>{(action) =>
                  <Cell permission={`${area}.${action}`} label={heading(area) + ': ' + heading(action)} />}</For>
                <Show when={publishing.find((name) => name === area)} fallback={<td />}>
                  {(name) => <Cell permission={`${name()}.publish`} label={heading(area) + ': Publish'} />}
                </Show>
              </tr>
            )}</For>
          </tbody>
        </table>
        <p>Read is included wherever another permission needs it. Events: Create covers a person’s own events, and Update covers everyone’s. Publish also needs Create or Update, except for choosing featured events. Social: Publish also covers scheduling.</p>
        <Show when={props.people}>
          <p class="admin-warning">Changes apply right away to {props.people === 1 ? 'the person' : 'all ' + props.people + ' people'} with this role.</p>
        </Show>
        <Show when={error()}><p role="alert">{error()}</p></Show>
        <div class="admin-dialog-actions">
          <button type="button" class="admin-secondary" disabled={busy()} onClick={props.close}>Cancel</button>
          <button class="button" disabled={busy()}><Icon name="save" />{busy() ? 'Saving…' : 'Save Role'}</button>
        </div>
      </form>
    </AdminDialog>
  );
}

function summary(role: StaffRole) {
  const held = (area: string) => role.permissions.filter((p) => p.startsWith(area + '.')).map((p) => p.split('.')[1]);
  const full = areas.filter((area) => actions.every((action) => held(area).includes(action)));
  const some = areas.filter((area) => !full.includes(area) && held(area).some((action) => action !== 'read'));
  const view = areas.filter((area) => held(area).join() === 'read');
  const list = (names: readonly string[]) => (names.length === areas.length ? 'every area' : names.map(heading).join(', '));
  return [
    full.length && 'Full access to ' + list(full),
    some.length && 'Some access to ' + list(some),
    view.length && 'Can view ' + list(view),
    role.permissions.includes('events.publish') && 'Can publish events',
    role.permissions.includes('social.publish') && 'Can publish social posts',
  ].filter(Boolean).join('. ');
}

/** Role text with “full access” in bold. */
const Described = (props: { text: string }) =>
  <For each={props.text.split(/(full access)/i)}>{(part, i) => (i() % 2 ? <strong>{part}</strong> : part)}</For>;

export const AdminSections = (props: { current: 'people' | 'roles' | 'settings' }) =>
  <div class="admin-tools admin-views" role="navigation" aria-label="Admin sections">
    <For each={[['people', 'People', paths.access], ['roles', 'Roles', rolesPath], ['settings', 'Settings', settingsPath]] as const}>{([key, text, href]) =>
      <a href={href} aria-current={props.current === key ? 'page' : undefined}>{text}</a>}</For>
  </div>;

/** Visible to the Owner only. The API and database refuse everyone else. */
export function AccessPage(props: { roles: boolean }) {
  const [data, setData] = createSignal<Access>();
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');
  const [message, setMessage] = createSignal('');
  const [person, setPerson] = createSignal<StaffMember | 'new'>();
  const [role, setRole] = createSignal<StaffRole | 'new'>();
  const [link, setLink] = createSignal<SetupLink>();
  let list: HTMLDivElement | undefined;
  const load = async () => { setData(await api<Access>('staff')); };
  const roleName = (id: string) => data()!.roles.find((r) => r.id === id)?.name ?? 'Unknown role';
  const members = (id: string) => data()!.people.filter((p) => p.role_id === id).length;

  async function run(action: () => Promise<string | void>) {
    if (busy()) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const done = await action();
      if (done) setMessage(done);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  onMount(() => void run(load));
  createEffect(on(() => props.roles, () => { setMessage(''); setError(''); }, { defer: true }));
  /** Creating a link reloads the list, so the button that asked for it is a new one by the time its dialog closes. */
  function closeLink() {
    const name = link()!.name;
    setLink(undefined);
    list?.querySelector<HTMLElement>(['New link for ', 'Reset access for '].map((label) => '[aria-label="' + CSS.escape(label + name) + '"]').join())?.focus();
  }
  const saved = (text: string) => run(async () => { await load(); return text; });

  async function reset(p: StaffMember) {
    if (p.ready && !await confirmAction({ title: 'Reset Access', action: 'Reset Access', destructive: true,
      message: 'Reset access for ' + p.name + '? They’ll be signed out, and their password and authenticator will stop working until they use the new link.' })) return;
    void run(async () => {
      const created = await api<{ url: string; emailed: boolean }>('staff/' + p.id + '/link', { name: p.name });
      // The list loads first, so the button is there to take focus back once the dialog closes.
      try { await load(); }
      finally { setLink({ ...created, name: p.name, email: p.email }); }
    });
  }
  async function toggle(p: StaffMember) {
    if (p.active && !await confirmAction({ title: 'Disable Person', action: 'Disable', destructive: true,
      message: 'Disable ' + p.name + '? They’ll be signed out and can’t sign in until you enable them again.' })) return;
    void run(async () => {
      await api('staff/' + p.id, { active: !p.active }, 'PATCH');
      await load();
      return p.active ? p.name + ' is disabled.' : p.name + ' can sign in again.';
    });
  }
  async function remove(p: StaffMember) {
    if (!await confirmAction({ title: 'Delete Account', action: 'Delete Permanently', destructive: true,
      message: 'Permanently delete the account for ' + p.name + '? Events they created will stay. This cannot be undone.' })) return;
    void run(async () => {
      await api('staff/' + p.id, undefined, 'DELETE');
      await load();
      return 'Deleted the account for ' + p.name + '.';
    });
  }
  async function removeRole(r: StaffRole) {
    if (!await confirmAction({ title: 'Delete Role', action: 'Delete Permanently', destructive: true,
      message: 'Delete the role “' + r.name + '”? This cannot be undone.' })) return;
    void run(async () => {
      await api('roles/' + r.id, undefined, 'DELETE');
      await load();
      return 'Deleted “' + r.name + '”.';
    });
  }

  return (
    <>
      <div class="admin-row">
        <h1>Admin</h1>
        <button class="button" disabled={!data() || busy()} onClick={() => (props.roles ? setRole('new') : setPerson('new'))}>
          <Icon name="plus" />
          {props.roles ? 'New Role' : 'Invite Person'}
        </button>
      </div>
      <AdminSections current={props.roles ? 'roles' : 'people'} />
      <Message tone="success" text={message()} close={() => setMessage('')} />
      <Message tone="error" text={data() ? error() : ''} close={() => setError('')} />
      <Show when={data()} fallback={
        <Show when={busy()} fallback={<LoadError message={error()} retry={() => void run(load)} />}>
          <span class="sr-only" role="status">Loading accounts…</span>
          {props.roles ? <RolesSkeleton /> : <PeopleSkeleton />}
        </Show>
      }>
        <div class="admin-list" ref={list}>
          <Show when={!props.roles} fallback={
            <For each={data()!.roles} fallback={<p>No roles yet. Create one before inviting people.</p>}>
              {(r) => (
                <div class="admin-line">
                  <div class="admin-main">
                    <h3>{r.name}</h3>
                    <Show when={r.description}><p><Described text={r.description} /></p></Show>
                    <p>{members(r.id) === 1 ? '1 person' : members(r.id) + ' people'}</p>
                    <p><Described text={summary(r)} /></p>
                  </div>
                  <div class="admin-tools">
                    <button class="admin-secondary" aria-label={'Edit ' + r.name} disabled={busy()} onClick={() => setRole(r)}><Icon name="edit" />Edit</button>
                    <button class="admin-secondary admin-remove" aria-label={'Delete ' + r.name} disabled={busy() || !!members(r.id)}
                      title={members(r.id) ? 'Move everyone to another role first.' : ''} onClick={() => removeRole(r)}><Icon name="delete" />Delete</button>
                  </div>
                </div>
              )}
            </For>
          }>
            <div class="admin-line">
              <StatusTile status="Owner" />
              <div class="admin-main"><StatusWord status="Owner" /><h3>You</h3><p><Described text="Full access. Only you can manage people and roles." /></p></div>
            </div>
            <For each={data()!.people} fallback={<p>No one else has access yet. Invite a person to get started.</p>}>
              {(p) => (
                <div class="admin-line">
                  <StatusTile status={status(p)} />
                  <div class="admin-main">
                    <StatusWord status={status(p)} />
                    <h3>{p.name}</h3>
                    <p>{p.email} ({roleName(p.role_id)})</p>
                  </div>
                  <div class="admin-tools">
                    <button class="admin-secondary" aria-label={'Edit ' + p.name} disabled={busy()} onClick={() => setPerson(p)}><Icon name="edit" />Edit</button>
                    <Show when={p.active}>
                      <button class="admin-link" aria-label={(p.ready ? 'Reset access for ' : 'New link for ') + p.name}
                        disabled={busy()} onClick={() => reset(p)}>{p.ready ? 'Reset Access' : 'New Link'}</button>
                    </Show>
                    <button class="admin-link" aria-label={(p.active ? 'Disable ' : 'Enable ') + p.name}
                      disabled={busy()} onClick={() => toggle(p)}>{p.active ? 'Disable' : 'Enable'}</button>
                    <button class="admin-secondary admin-remove" aria-label={'Delete ' + p.name} disabled={busy()} onClick={() => remove(p)}><Icon name="delete" />Delete</button>
                  </div>
                </div>
              )}
            </For>
          </Show>
        </div>
      </Show>
      <Show when={person()} keyed>
        {(p) => <PersonDialog person={p === 'new' ? undefined : p} roles={data()!.roles} close={() => setPerson(undefined)}
          saved={(created) => {
            setPerson(undefined);
            if (created) setLink(created);
            void saved(created ? 'Invited ' + created.name + '.' : 'Changes saved.');
          }} />}
      </Show>
      <Show when={link()} keyed>{(created) => <LinkDialog link={created} close={closeLink} />}</Show>
      <Show when={role()} keyed>
        {(r) => <RoleDialog role={r === 'new' ? undefined : r} people={r === 'new' ? 0 : members(r.id)} close={() => setRole(undefined)}
          saved={(name) => { setRole(undefined); void saved('Saved “' + name + '”.'); }} />}
      </Show>
    </>
  );
}
