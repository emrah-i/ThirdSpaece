import { For, Show, type JSX } from 'solid-js';
import { adminRoute, analyticsPath, attendancePath, isEditor, paths, rolesPath, settingsPath, socialEditorPath, subscriberPath } from '../shared/adminRoutes';
import { directories } from '../shared/admin';

/*
 * What each page looks like while it loads. These use the pages' own layout classes, and a bar is as tall as
 * the line of text it stands for, so nothing moves when the content arrives. Change them along with their page.
 */

/** Widths are in pixels, and a bar never grows past the room it has. */
const Text = (props: { w: number }) => <span class="skeleton-text" style={{ '--w': props.w + 'px' }} />;
/** A page title, which is smaller on phones, so its width follows its font size. */
const Title = (props: { w: number }) => <span class="skeleton-text" style={{ '--w': props.w / 42 + 'em' }} />;
type Shape = 'button' | 'secondary' | 'square' | 'field' | 'tile' | 'check' | 'thumb' | 'choice' | 'poster' | 'tag' | 'chart' | 'switch';
const Block = (props: { is: Shape; w?: number; h?: number }) =>
  <span class={'skeleton-' + props.is} style={{ '--w': props.w && props.w + 'px', '--h': props.h && props.h + 'px' }} />;
const repeat = (count: number) => Array.from({ length: count });

/** Adds nothing to the layout, so its children sit where the page's own will. */
const Body = (props: { children: JSX.Element }) => <div class="skeleton calendar-skeleton" aria-hidden="true">{props.children}</div>;

const Heading = (props: { w: number; buttons?: number[] }) => (
  <div class="admin-row">
    <h1><Title w={props.w} /></h1>
    <div class="admin-tools">
      <For each={props.buttons}>{(w, i) => <Block is={i() === props.buttons!.length - 1 ? 'button' : 'secondary'} w={w} />}</For>
    </div>
  </div>
);
const Tabs = (props: { widths: number[] }) => (
  <div class="admin-tools admin-views"><For each={props.widths}>{w => <div class="skeleton-tab"><Text w={w} /></div>}</For></div>
);
const Filters = (props: { selects?: number[] }) => (
  <div class="admin-tools admin-filters skeleton-filters" classList={{ 'skeleton-several': (props.selects?.length ?? 0) > 1 }}>
    <Block is="field" /><For each={props.selects}>{w => <Block is="field" w={w} />}</For>
  </div>
);

/** One row of a list: what starts it, its title, the lines below and its buttons. */
function Row(props: { start?: JSX.Element; status?: boolean; title?: number; plain?: boolean; lines: number[]; buttons?: number[]; menu?: boolean; class?: string; tools?: string }) {
  return (
    <div class={'admin-line ' + (props.class ?? '')}>
      {props.start}
      <div class="admin-main admin-row-target">
        <Show when={props.status}><div class="admin-status"><Text w={70} /></div></Show>
        <Show when={props.title}>{w => <Show when={!props.plain} fallback={<div class="admin-name"><Text w={w()} /></div>}><h3><Text w={w()} /></h3></Show>}</Show>
        <For each={props.lines}>{w => <div class="skeleton-line"><Text w={w} /></div>}</For>
      </div>
      <Show when={props.buttons?.length || props.menu}>
        <div class={'admin-tools ' + (props.tools ?? '')}>
          <For each={props.buttons}>{w => <Block is="secondary" w={w} />}</For>
          <Show when={props.menu}><Block is="square" /></Show>
        </div>
      </Show>
    </div>
  );
}
/** Titles of different lengths, so the rows look like a list and not a table. */
const titles = [230, 300, 190, 260, 210, 280];

export const EventRows = (props: { count?: number }) => (
  <div class="admin-list admin-events">
    <For each={repeat(props.count ?? 5)}>{(_, i) =>
      <Row start={<Block is="tile" />} status title={titles[i() % 6]} lines={[250]} buttons={[104, 129]} menu tools="admin-event-actions" />}</For>
  </div>
);
const SubscriberRows = () => (
  <div class="admin-list admin-events">
    <For each={repeat(6)}>{(_, i) =>
      <Row start={<Block is="tile" />} status plain title={titles[i()]} lines={[200]} buttons={[79]} menu tools="admin-event-actions" />}</For>
  </div>
);
const Thumb = () => <Block is="thumb" />;
const PostRows = () => (
  <div class="admin-list admin-events">
    <For each={repeat(5)}>{(_, i) =>
      <Row class="social-line" start={<Thumb />} status plain title={titles[i()]} lines={[240]} buttons={[79, 104]} menu tools="admin-event-actions" />}</For>
  </div>
);

export const SubscribersSkeleton = () => <Body><SubscriberRows /></Body>;
export const PostsSkeleton = () => <Body><PostRows /></Body>;
/** One of the dashboard's two lists of posts. */
export const PostListSkeleton = () => (
  <Body><div class="admin-list"><For each={repeat(3)}>{(_, i) => <Row class="social-line" start={<Thumb />} plain title={titles[i()]} lines={[200]} />}</For></div></Body>
);

export const PeopleSkeleton = () => (
  <Body><div class="admin-list">
    <Row start={<Block is="tile" />} status title={40} lines={[330]} />
    <For each={repeat(3)}>{(_, i) => <Row start={<Block is="tile" />} status title={titles[i()] - 60} lines={[250]} buttons={[79, 86, 50, 96]} />}</For>
  </div></Body>
);
export const RolesSkeleton = () => (
  <Body><div class="admin-list"><For each={repeat(4)}>{(_, i) => <Row title={titles[i()] - 100} lines={[70, 420]} buttons={[79, 96]} />}</For></div></Body>
);

/** Shows only the buttons the person has, which the page knows before its guests arrive. */
export const AttendanceSkeleton = (props: { sync?: boolean; edit?: boolean; menu?: boolean }) => (
  <Body>
    <div class="admin-panel attendance-form">
      <div class="admin-row">
        <h2><Text w={150} /></h2>
        <div class="admin-tools"><Show when={props.sync}><Block is="secondary" w={168} /></Show><Block is="secondary" w={137} /><Block is="secondary" w={143} /></div>
      </div>
      <div class="admin-tools attendance-filters">
        <For each={[95, 36]}>{w => <div class="skeleton-label"><Text w={w} /><Block is="field" /></div>}</For>
      </div>
      <p><Text w={150} /></p>
      <div class="attendance-selection">
        <div class="admin-check"><Block is="check" /><Text w={60} /></div>
        <div><Text w={70} /></div>
        <div class="skeleton-end"><Block is="button" w={185} h={46} /></div>
      </div>
      <div class="admin-list attendance-roster">
        <For each={repeat(6)}>{(_, i) =>
          <Row start={<Block is="check" />} status title={titles[i()] - 70} lines={[titles[5 - i()]]} buttons={props.edit ? [79, 119] : [119]} menu={props.menu} />}</For>
      </div>
    </div>
  </Body>
);

/** The headline numbers of the dashboard and the Analytics tab. */
export const NumbersSkeleton = (props: { count: number }) => (
  <Body><dl class="social-numbers"><For each={repeat(props.count)}>{() =>
    <div><dt><Text w={90} /></dt><dd><Text w={70} /></dd><dd class="social-change"><Text w={170} /></dd></div>}</For></dl></Body>
);
export const AnalyticsSkeleton = () => (
  <Body>
    <div class="social-results">
      <NumbersSkeleton count={4} />
      <div class="social-panel">
        <div class="admin-row"><h2><Text w={210} /></h2><Block is="switch" w={200} /></div>
        <Block is="chart" />
        <div class="skeleton-summary"><Text w={110} /></div>
      </div>
      <div class="admin-columns">
        <div class="social-stack">
          <div class="social-panel">
            <h2><Text w={100} /></h2>
            <div class="skeleton-table"><For each={repeat(5)}>{() => <Text w={600} />}</For></div>
          </div>
          <div class="social-panel social-best">
            <h2><Text w={150} /></h2>
            <div><strong><Text w={140} /></strong><p><Text w={260} /></p></div>
            <ul><For each={repeat(7)}>{() => <li><Text w={70} /><Text w={600} /><Text w={40} /></li>}</For></ul>
          </div>
        </div>
        <div class="social-panel">
          <h2><Text w={90} /></h2>
          <div class="social-top"><For each={repeat(5)}>{(_, i) => <Row class="social-line" start={<Thumb />} plain title={titles[i()]} lines={[180, 220]} />}</For></div>
        </div>
      </div>
    </div>
  </Body>
);

const Field = (props: { label: number; h?: number }) => <div class="skeleton-label"><Text w={props.label} /><Block is="field" h={props.h} /></div>;
export const SettingsSkeleton = () => (
  <Body>
    <div class="admin-list admin-settings">
      <h2><Text w={130} /></h2>
      <p><Text w={760} /></p>
      <div class="admin-settings-columns">
        <div class="admin-settings-fields">
          <Block is="secondary" w={250} />
          <div class="admin-tools"><For each={[130, 130, 95]}>{w => <span class="admin-check"><Text w={w} /></span>}</For></div>
          <div class="attendance-label-settings">
            <div><For each={[100, 100, 80]}>{w => <Field label={w} />}</For></div>
            <p><Text w={100} /></p>
            <div><For each={[40, 30, 60, 60]}>{w => <Field label={w} />}</For></div>
          </div>
        </div>
        <div class="attendance-preview skeleton-tag"><Block is="tag" /></div>
      </div>
      <div class="skeleton-end"><Block is="button" w={174} /></div>
    </div>
  </Body>
);

const SaveBar = (props: { bar?: number; save: number }) => (
  <div class="admin-save">
    <Show when={props.bar}>{bar => <div class="admin-group"><Block is="secondary" w={bar()} /></div>}</Show>
    <div class="button skeleton-save"><Block is="button" w={props.save} /></div>
  </div>
);
/** The sticky bars and sections every editor has. */
const Editor = (props: { title: number; status?: boolean; bar?: number; save: number; children: JSX.Element }) => (
  <div class="admin-editor calendar-skeleton" aria-hidden="true">
    <div class="admin-topbar">
      <h1><Title w={props.title} /></h1>
      <Show when={props.status}><div class="draft-status"><Text w={90} /></div></Show>
      <Block is="secondary" w={90} />
    </div>
    {props.children}
    <SaveBar bar={props.bar} save={props.save} />
  </div>
);
const EditorSection = (props: { title: number; switch?: number; children: JSX.Element }) => (
  <section>
    <Show when={props.switch} fallback={<h2><Text w={props.title} /></h2>}>{w =>
      <div class="admin-row admin-section-top"><h2><Text w={props.title} /></h2><Block is="switch" w={w()} /></div>}</Show>
    {props.children}
  </section>
);
const lines = (count: number) => count * 23.2 + 22;
const EventEditorSkeleton = (props: { template: boolean }) => (
  <Editor title={props.template ? 269 : 190} status={!props.template} bar={props.template ? undefined : 560} save={props.template ? 180 : 154}>
    <EditorSection title={203} switch={props.template ? undefined : 340}>
      <Show when={props.template}><Field label={105} /><Field label={190} /></Show>
      <Field label={70} />
      <Field label={100} h={lines(2)} />
      <Field label={75} h={lines(7)} />
      <Field label={170} h={lines(4)} />
      <small><Text w={620} /></small>
      <Show when={!props.template}><Field label={160} h={lines(3)} /><Field label={85} h={220} /></Show>
    </EditorSection>
    <EditorSection title={150} switch={220}><div class="admin-when"><For each={[40, 70, 65]}>{w => <Field label={w} />}</For></div></EditorSection>
    <EditorSection title={90}><div class="admin-when"><For each={[45, 120]}>{w => <Field label={w} />}</For></div></EditorSection>
  </Editor>
);
export const PostEditorSkeleton = () => (
  <Editor title={165} status bar={330} save={146}>
    <EditorSection title={100}><div class="social-choices"><For each={repeat(4)}>{() => <Block is="choice" />}</For></div></EditorSection>
    <EditorSection title={170}><p><Text w={520} /></p><Block is="secondary" /></EditorSection>
    <EditorSection title={120}><Field label={125} h={lines(7)} /><small><Text w={600} /></small></EditorSection>
  </Editor>
);
const facts = [[100, 150], [90, 170], [110, 130], [80, 160], [120, 140], [70, 150]];
const Facts = () => (
  <dl class="admin-facts"><For each={facts}>{([name, value]) => <div><dt><Text w={name} /></dt><dd><Text w={value} /></dd></div>}</For></dl>
);
const subscriberSections = () => <>
  <section><div class="admin-row"><h2><Text w={130} /></h2></div><Facts /></section>
  <section><div class="admin-row"><h2><Text w={70} /></h2></div><Facts /></section>
  <For each={[60, 65]}>{w =>
    <section><div class="admin-row"><h2><Text w={w} /></h2><Block is="secondary" w={118} /></div><p><Text w={240} /></p></section>}</For>
</>;
export const SubscriberSkeleton = () => <Body>{subscriberSections()}<SaveBar bar={530} save={162} /></Body>;

const DashboardSkeleton = () => (
  <Body>
    <div class="admin-stats"><For each={[70, 60, 85, 65]}>{w => <div class="skeleton-stat"><Text w={w} /><strong><Text w={24} /></strong></div>}</For></div>
    <div class="admin-columns">
      <div class="feature-editor">
        <div class="admin-row"><h2><Text w={170} /></h2></div>
        <div class="admin-list"><For each={repeat(3)}>{(_, i) =>
          <div class="admin-line feature-row">
            <div class="feature-position"><Text w={12} /></div>
            <Block is="poster" />
            <div class="admin-main"><h3><Text w={titles[i()] - 60} /></h3><p><Text w={90} /></p></div>
            <div class="search-select"><Block is="field" /></div>
          </div>}</For></div>
      </div>
      <div class="admin-column">
        <div class="admin-row"><h2><Text w={170} /></h2><Text w={90} /></div>
        <EventRows count={3} />
      </div>
    </div>
    <div class="social-summary">
      <div class="admin-row"><h2><Text w={160} /></h2><Text w={110} /></div>
      <p><Text w={300} /></p>
      <NumbersSkeleton count={3} />
    </div>
    <div class="social-summary">
      <div class="admin-row"><h2><Text w={130} /></h2><Text w={80} /></div>
      <div class="admin-columns"><For each={[130, 140]}>{w => <div class="admin-column"><h3><Text w={w} /></h3><PostListSkeleton /></div>}</For></div>
    </div>
  </Body>
);

/** The page inside the portal, for the first load. It assumes full access, which isn't known yet. */
function Page(props: { path: string }) {
  const path = props.path;
  if (path === paths.dashboard) return <><Heading w={212} buttons={[143]} /><DashboardSkeleton /></>;
  if (socialEditorPath.test(path)) return <PostEditorSkeleton />;
  if (isEditor(path)) return <EventEditorSkeleton template={path.startsWith(paths.templates)} />;
  if (attendancePath.test(path)) return (
    <div class="attendance-page">
      <div class="admin-row"><div class="admin-main"><h1><Title w={241} /></h1><p><Text w={420} /></p><div class="skeleton-line skeleton-wrapped"><Text w={130} /></div></div><Block is="button" w={167} /></div>
      <AttendanceSkeleton sync edit menu />
    </div>
  );
  if (subscriberPath.test(path)) return <Editor title={270} status bar={530} save={162}>{subscriberSections()}</Editor>;
  if (path === paths.subscribers) return <><Heading w={236} buttons={[179]} /><Filters selects={[150]} /><SubscriberRows /></>;
  if (path === paths.social || path === analyticsPath) return <>
    <Heading w={253} buttons={[122, 137]} />
    <Tabs widths={[40, 65]} />
    <Show when={path === paths.social} fallback={<>
      <div class="admin-tools admin-filters skeleton-filters"><Block is="switch" w={270} /><Block is="field" w={140} /></div>
      <AnalyticsSkeleton />
    </>}><Filters selects={[140, 135]} /><PostRows /></Show>
  </>;
  if (path === paths.access || path === rolesPath || path === settingsPath) return <>
    <Show when={path !== settingsPath} fallback={<div class="admin-row"><h1><Title w={128} /></h1></div>}><Heading w={128} buttons={[path === rolesPath ? 135 : 172]} /></Show>
    <Tabs widths={[50, 40, 60]} />
    {path === paths.access ? <PeopleSkeleton /> : path === rolesPath ? <RolesSkeleton /> : <SettingsSkeleton />}
  </>;
  if (path === paths.templates) return <>
    <Heading w={209} buttons={[172]} />
    <div class="admin-list"><For each={repeat(4)}>{(_, i) => <Row title={titles[i()] - 60} lines={[260]} buttons={[79, 115, 96]} />}</For></div>
  </>;
  if (path === paths.events || path === paths.archived) return <><Heading w={130} buttons={[143]} /><Tabs widths={[45, 65]} /><Filters selects={[130]} /><EventRows /></>;
  return <>
    <Heading w={178} buttons={[137]} />
    <Tabs widths={directories.map(kind => kind.length * 8)} />
    <Filters />
    <div class="admin-list"><For each={repeat(6)}>{(_, i) => <Row title={titles[i()] - 50} lines={[titles[5 - i()]]} buttons={[96]} />}</For></div>
  </>;
}

/** The whole portal, before it knows who is signed in. */
export function PortalSkeleton() {
  const path = adminRoute(location.pathname)?.base ?? location.pathname;
  return <>
    <span class="sr-only" role="progressbar" aria-label="Loading admin" />
    <div class="admin-skeleton skeleton calendar-skeleton" aria-hidden="true">
      <aside>
        <div class="admin-row"><span class="skeleton-logo" /></div>
        <div class="skeleton-nav"><For each={[80, 55, 80, 75, 90, 100, 50]}>{w => <div><Text w={w + 32} /></div>}</For></div>
      </aside>
      <main><Page path={path} /></main>
    </div>
  </>;
}
