import { AdminSections } from './Access';
import { NameTagSettingsForm } from './NameTagSettings';

/** Visible to the Owner only, like the rest of Admin. */
export function SettingsPage(props: { guard: (check?: () => Promise<boolean>) => void }) {
  return <>
    <div class="admin-row"><h1>Admin</h1></div>
    <AdminSections current="settings"/>
    <NameTagSettingsForm guard={props.guard}/>
  </>;
}
