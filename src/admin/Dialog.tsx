import { createSignal, createUniqueId, onCleanup, onMount, Show, type JSX } from 'solid-js';
import { Icon } from '../components/Icon';

const fields = 'input,textarea,select,button,a[href],summary';

/** The shared admin modal. Mount it to open it and unmount it to close it. */
export function AdminDialog(props: {
  title: string;
  /** Called by the X and Escape. Leave it out when the modal must be completed. */
  close?: () => void;
  /** Keeps the modal open while a change is saving. */
  busy?: boolean;
  class?: string;
  describedby?: string;
  children: JSX.Element;
}) {
  const id = createUniqueId();
  let dialog!: HTMLDialogElement;
  let body!: HTMLDivElement;
  const dismiss = () => { if (!props.busy) props.close?.(); };
  onMount(() => {
    dialog.showModal();
    // The X comes first in the markup, so start on the content instead.
    const first = Array.from(body.querySelectorAll<HTMLElement>(fields)).find(el => !el.matches(':disabled'));
    first?.focus({ preventScroll: true });
  });
  // Closing returns focus to the control that opened the modal.
  onCleanup(() => dialog.close());
  return (
    <dialog
      ref={dialog}
      class={'admin-dialog ' + (props.class ?? '')}
      aria-labelledby={id}
      aria-describedby={props.describedby}
      onKeyDown={(e) => {
        // Chrome closes a dialog on a repeated Escape even when cancel is prevented.
        if (e.key === 'Escape' && (!props.close || props.busy)) e.preventDefault();
      }}
      onCancel={(e) => {
        // File inputs send their own cancel event, which bubbles.
        if (e.target !== dialog) return;
        e.preventDefault();
        dismiss();
      }}
      onClose={() => {
        // Browsers let a repeated Escape close a dialog without asking.
        if (!dialog.isConnected || dialog.open) return;
        if (props.close && !props.busy) props.close();
        else dialog.showModal();
      }}
    >
      <header class="admin-dialog-header">
        <h2 id={id}>{props.title}</h2>
        <Show when={props.close}>
          <button type="button" class="admin-icon" aria-label="Close" disabled={props.busy} onClick={dismiss}>
            <Icon name="close" />
          </button>
        </Show>
      </header>
      <div class="admin-dialog-body" ref={body}>{props.children}</div>
    </dialog>
  );
}

type Question = {
  title: string;
  message?: string;
  action: string;
  cancel?: string;
  destructive?: boolean;
  icon?: Parameters<typeof Icon>[0]['name'];
  field?: { label: string; value: string; placeholder?: string; maxLength?: number };
};
const [question, setQuestion] = createSignal<Question & { answer: (value?: string) => void }>();

function settle(value?: string) {
  const open = question();
  setQuestion(undefined);
  open?.answer(value);
}
function ask(options: Question) {
  settle();
  return new Promise<string | undefined>(answer => setQuestion({ ...options, answer }));
}
/** Resolves to false when the person cancels, presses Escape or navigates away. */
export const confirmAction = async (options: Omit<Question, 'field'>) => await ask(options) !== undefined;
/** Resolves to the entered text, or undefined when canceled. */
export const askText = (options: Question & { field: NonNullable<Question['field']> }) => ask(options);
/** Treats an open question as canceled, for example when the browser moves to another page. */
export const dismissQuestion = () => settle();

/** Shows questions from confirmAction and askText. The portal mounts this once. */
export function Questions() {
  onCleanup(() => settle());
  return (
    <Show when={question()} keyed>
      {(current) => {
        const [value, setValue] = createSignal(current.field?.value ?? '');
        const detail = createUniqueId();
        return (
          <AdminDialog title={current.title} class="admin-confirm" close={() => settle()} describedby={current.message ? detail : undefined}>
            <form onSubmit={(e) => { e.preventDefault(); settle(value()); }}>
              <Show when={current.message}><p id={detail}>{current.message}</p></Show>
              <Show when={current.field}>
                {(field) => <label>{field().label}
                  <input required pattern=".*\S.*" title="Enter a name." placeholder={field().placeholder} maxLength={field().maxLength}
                    value={value()} onInput={(e) => setValue(e.currentTarget.value)} />
                </label>}
              </Show>
              <div class="admin-dialog-actions">
                <button type="button" class="admin-secondary" onClick={() => settle()}>{current.cancel ?? 'Cancel'}</button>
                <button class="button" classList={{ 'admin-destructive': current.destructive }}><Show when={current.icon}>{name => <Icon name={name()} />}</Show>{current.action}</button>
              </div>
            </form>
          </AdminDialog>
        );
      }}
    </Show>
  );
}
