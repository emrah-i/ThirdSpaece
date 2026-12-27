import type { ComponentProps } from 'solid-js';
import { Icon } from '../components/Icon';

type IconName = ComponentProps<typeof Icon>['name'];
type Tone = 'blue' | 'green' | 'purple' | 'amber' | 'red' | 'gray';
/** Every status in the portal. The icon and the word say the same thing, so color is never the only sign. */
const looks: Record<string, [IconName, Tone]> = {
  Upcoming: ['date', 'blue'], Ongoing: ['ongoing', 'green'], Scheduled: ['time', 'purple'], Draft: ['edit', 'amber'], Past: ['past', 'gray'], Archived: ['archive', 'gray'],
  Publishing: ['sync', 'blue'], Posted: ['check', 'green'], 'Partly Posted': ['warning', 'amber'], Failed: ['close', 'red'],
  Connected: ['check', 'green'], Reconnect: ['retry', 'amber'], 'Not Connected': ['ban', 'gray'],
  Confirmed: ['check', 'green'], Pending: ['waiting', 'amber'], Unsubscribed: ['ban', 'gray'], Bounced: ['warning', 'red'], 'Not Subscribed': ['ban', 'gray'],
  Owner: ['admin', 'blue'], Active: ['check', 'green'], Invited: ['mail', 'amber'], Disabled: ['ban', 'gray'],
  Attended: ['check', 'green'], Expected: ['time', 'gray'], Going: ['date', 'gray'], 'Pending approval': ['waiting', 'amber'], Waitlisted: ['waiting', 'gray'], 'Not going': ['ban', 'gray'],
};
const look = (status: string) => looks[status] ?? (['attendance', 'gray'] as [IconName, Tone]);

/** The colored icon that starts a row. The word beside it is what screen readers hear. */
export const StatusTile = (props: { status: string }) => (
  <span class="admin-tile" data-tone={look(props.status)[1]} aria-hidden="true"><Icon name={look(props.status)[0]} /></span>
);
/** Goes directly above a row's title. */
export const StatusWord = (props: { status: string }) => (
  <span class="admin-status" data-tone={look(props.status)[1]}>{props.status}</span>
);
/** For places that aren't rows, such as a top bar. */
export const StatusPill = (props: { status: string }) => (
  <span class="admin-status admin-pill" data-tone={look(props.status)[1]}><Icon name={look(props.status)[0]} />{props.status}</span>
);
