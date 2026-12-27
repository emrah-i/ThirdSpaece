import { createEffect, createUniqueId, For, Index, Show, type JSX } from 'solid-js';
import type { SetStoreFunction } from 'solid-js/store';
import { maxDays, type TypedDay } from '../shared/admin';
import { Icon } from '../components/Icon';
import { confirmAction } from './Dialog';
import { addDays, agendaMinutes, agendaTime, clockLabel, dayLabel, dayLength, endsNextDay, isTimed, type Schedule } from './editor';
import { TimeZoneField } from './Fields';
import { move, Order } from './Order';

/** A date or time input. Browsers clear half-typed text when the value is set again, so it is only set when it differs. */
function PickerInput(props: {
  type: 'date' | 'time';
  value: string;
  change: (value: string) => void;
  onFocus?: () => void;
  /** Goes back to the last complete value when left empty. */
  keep?: boolean;
  required?: boolean;
  error?: string;
  describedby?: string;
}) {
  return (
    <input
      type={props.type}
      required={props.required}
      aria-invalid={props.error ? true : undefined}
      aria-describedby={props.describedby}
      ref={(el) => {
        createEffect(() => { if (el.value !== props.value) el.value = props.value; });
        createEffect(() => el.setCustomValidity(props.error ?? ''));
      }}
      onFocus={() => props.onFocus?.()}
      onInput={(e) => (e.currentTarget.value || !props.keep) && props.change(e.currentTarget.value)}
      onBlur={(e) => { if (props.keep) e.currentTarget.value = props.value; }}
    />
  );
}

type ScheduleProps = { schedule: Schedule; set: SetStoreFunction<Schedule>; zone: string };
const timeRange = (day: TypedDay) => clockLabel(day.start) + ' to ' + clockLabel(day.end);

export function DateAndTime(props: ScheduleProps & { setZone: (zone: string) => void; template: boolean }) {
  const days = () => props.schedule.days;
  const several = () => days().length > 1;
  let filling = false;

  function setDate(index: number, date: string) {
    props.set('days', index, 'date', date);
    // Undated days follow Day 1, as when an event starts from a template.
    if (!index && filling) for (let i = 1; i < days().length; i++) props.set('days', i, 'date', addDays(date, i));
  }
  function addDay() {
    const last = days().at(-1)!;
    props.set({ days: [...days(), { ...last, date: addDays(last.date, 1) }], agenda: [...props.schedule.agenda, []] });
  }
  async function keepDays(kept: (index: number) => boolean, title: string, action: string) {
    const lost = props.schedule.agenda.reduce((sum, rows, i) => sum + (kept(i) ? 0 : rows.length), 0);
    if (lost && !await confirmAction({ title, action, destructive: true,
      message: 'This also deletes ' + lost + ' agenda ' + (lost === 1 ? 'activity' : 'activities') + '.' })) return;
    props.set({ days: days().filter((_, i) => kept(i)), agenda: props.schedule.agenda.filter((_, i) => kept(i)) });
  }
  const fields = (day: TypedDay, index: number, extra?: JSX.Element) => (
    <>
      <div class="admin-when">
        <Show when={!props.template}>
          <label>
            Date
            <PickerInput type="date" value={day.date} change={(date) => setDate(index, date)}
              onFocus={() => { filling = days().slice(1).every((other) => !other.date); }} />
          </label>
        </Show>
        <label>
          Start Time
          <PickerInput type="time" value={day.start} change={(time) => props.set('days', index, 'start', time)} />
        </label>
        <label>
          End Time
          <PickerInput type="time" value={day.end} change={(time) => props.set('days', index, 'end', time)}
            error={day.start && day.end === day.start ? 'Choose an end time after the start time.' : ''} />
        </label>
        {extra}
      </div>
      <Show when={endsNextDay(day)}><small>Ends the next day</small></Show>
    </>
  );

  return (
    <section>
      <div class="admin-row admin-section-top">
        <h2>Date and Time</h2>
        <div class="admin-length">
          <TimeZoneField value={props.zone} change={props.setZone} />
          <div class="admin-switch" role="group" aria-label="Event Length">
            <button type="button" aria-pressed={!several()}
              onClick={() => several() && void keepDays((i) => !i, 'Switch to Single Day', 'Keep Day 1 Only')}>Single Day</button>
            <button type="button" aria-pressed={several()} onClick={() => several() || addDay()}>Multi-Day</button>
          </div>
        </div>
      </div>
      <Show when={several()} fallback={<div class="admin-day">{fields(days()[0], 0)}</div>}>
        <Index each={days()}>
          {(day, i) => (
            <div class="admin-day" role="group" aria-label={'Day ' + (i + 1)}>
              <h3>Day {i + 1}</h3>
              {fields(day(), i,
                <button type="button" class="admin-secondary admin-square admin-remove" aria-label={'Remove Day ' + (i + 1)}
                  onClick={() => void keepDays((other) => other !== i, 'Remove Day ' + (i + 1), 'Remove Day')}>
                  <Icon name="close" />
                </button>)}
            </div>
          )}
        </Index>
        <button type="button" class="admin-secondary admin-add-day" disabled={days().length >= maxDays} onClick={addDay}><Icon name="plus" /> Add Day</button>
      </Show>
    </section>
  );
}

function DayAgenda(props: ScheduleProps & { index: number; heading: JSX.Element; prefix: string }) {
  const id = createUniqueId();
  const day = () => props.schedule.days[props.index];
  const rows = () => props.schedule.agenda[props.index];
  const locked = () => !isTimed(day());
  const status = () => !day().start ? 'Pick a start time to use the agenda'
    : !day().end ? 'Pick an end time to use the agenda'
      : locked() ? 'Pick an end time after the start time' : timeRange(day());
  const length = () => dayLength(day(), props.zone);
  const update = (next: Schedule['agenda'][number]) => props.set('agenda', props.index, next);
  function add() {
    const latest = Math.max(-15, ...rows().map((row) => row[0]));
    update([...rows(), [Math.min(latest + 15, length() - 1), '']]);
  }
  return (
    <div class="admin-agenda" role="group" aria-labelledby={id}>
      <header>
        <span id={id}>{props.heading}</span>
        <span class="admin-agenda-times">{status()}</span>
      </header>
      <fieldset disabled={locked()}>
        <Index each={rows()}>
          {(line, i) => {
            const error = () => !locked() && line()[0] >= length() ? 'Choose a time from ' + timeRange(day()) + '.' : '';
            const errorId = createUniqueId();
            return (
              <div class="admin-activity">
                <div class="admin-row">
                  <label>
                    Time
                    <PickerInput type="time" keep required error={error()} describedby={error() ? errorId : undefined}
                      value={agendaTime(day(), line()[0], props.zone)}
                      change={(time) => props.set('agenda', props.index, i, 0, agendaMinutes(day(), time, props.zone))} />
                  </label>
                  <label>
                    Activity
                    <input required placeholder="Welcome and introductions" value={line()[1]}
                      onInput={(e) => props.set('agenda', props.index, i, 1, e.currentTarget.value)} />
                  </label>
                  <Order index={i} name={props.prefix + 'activity ' + (i + 1)} count={rows().length}
                    move={(to) => update(move(rows(), i, to))} remove={() => update(rows().filter((_, j) => i !== j))} />
                </div>
                <Show when={error()}><small id={errorId} class="admin-danger">{error()}</small></Show>
                <label>
                  Notes
                  <input placeholder="Anything guests should know" value={line()[2] ?? ''}
                    onInput={(e) => props.set('agenda', props.index, i, 2, e.currentTarget.value)} />
                </label>
              </div>
            );
          }}
        </Index>
        <button type="button" class="admin-secondary" onClick={add} aria-label={props.prefix ? 'Add Activity to ' + props.prefix.trim() : undefined}>
          <Icon name="plus" /> Add Activity
        </button>
      </fieldset>
    </div>
  );
}

export function Agenda(props: ScheduleProps) {
  return (
    <section>
      <Show when={props.schedule.days.length > 1} fallback={<DayAgenda {...props} index={0} prefix="" heading={<h2>Agenda</h2>} />}>
        <h2>Agenda</h2>
        <For each={props.schedule.days.map((_, i) => i)}>
          {(i) => <DayAgenda {...props} index={i} prefix={'Day ' + (i + 1) + ' '}
            heading={<h3>Day {i + 1}{props.schedule.days[i]?.date ? ': ' + dayLabel(props.schedule.days[i].date) : ''}</h3>} />}
        </For>
      </Show>
    </section>
  );
}
