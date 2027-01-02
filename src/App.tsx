import { createSignal, For, onCleanup, onMount, Show } from 'solid-js';
import type { Route } from './shared/pages';
import site from './content/site.json';
import Home from './pages/Home';
import { About, Contact, Events, Policies, Missing, QrCode } from './pages/Supporting';
import { CheckIn, Confirm, Newsletter } from './components/Forms';
import { DevLabel } from './components/DevLabel';
import { Icon } from './components/Icon';
import { EventDetails } from './components/EventDetails';

const nav = [['/events', 'Events'], ['/about', 'About'], ['/contact', 'Contact']] as const;
const socialIcons = Object.keys(site.socials) as (keyof typeof site.socials)[];
/** One footer row per name, holding every network that uses it. */
const socialHandles = [...new Set(Object.values(site.socials).map(social => social.handle))];

function Header(props: { path: Route }) {
  const [open, setOpen] = createSignal(false);
  let toggle!: HTMLButtonElement;
  let header!: HTMLElement;
  onMount(() => {
    const dismiss = (e: Event) => { if (!header.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    onCleanup(() => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
    });
  });
  return <header class="topbar" ref={header} onKeyDown={e => {
    if (open() && e.key === 'Escape') { setOpen(false); toggle.focus(); }
  }}>
    <div class="shell header-row">
      <div class="logo-row">
        <a href="/" aria-label="Third Spæce home"><img class="wide-logo" src="/brand/wide.svg" alt="Third Spæce" width="184" height="31"/></a>
        <DevLabel/>
      </div>
      <div class="contents">
        <button ref={toggle} class="menu-toggle" aria-controls="primary-nav" aria-expanded={open()}
          aria-label={open() ? 'Close menu' : 'Open menu'} onClick={() => { toggle.focus(); setOpen(!open()); }}>
          <Icon name={open() ? 'close' : 'menu'}/>
        </button>
        <nav id="primary-nav" aria-label="Main" classList={{open: open()}}>
          <For each={nav}>{([href, label]) => <a href={href} onClick={() => setOpen(false)} aria-current={props.path === href ? 'page' : undefined}><span class="link-label">{label}</span></a>}</For>
        </nav>
        <a class="button join-link" href="/events" onClick={() => setOpen(false)}>Find Events <Icon name="arrow-right"/></a>
      </div>
    </div>
  </header>;
}

function Footer() {
  return <footer class="shell">
    <div class="footer-main">
      <a href="/" class="w-fit" aria-label="Third Spæce home">
        <picture>
          <source media="(max-width: 940px)" srcset="/brand/wide.svg" width="184" height="31"/>
          <img src="/brand/primary.svg" width="118" height="60" alt="Third Spæce" loading="lazy"/>
        </picture>
      </a>
      <nav class="footer-socials" aria-label="Social Media">
        <For each={socialHandles}>{handle => <div>
          <For each={socialIcons.filter(icon => site.socials[icon].handle === handle)}>{icon =>
            <a href={site.socials[icon].url} target="_blank" rel="noopener noreferrer" aria-label={site.socials[icon].label + ' ' + handle}><Icon name={icon}/></a>
          }</For>
          <span>{handle}</span>
        </div>}</For>
      </nav>
      <a class="footer-email" href={'mailto:' + site.email}><span class="link-label">{site.email}</span></a>
    </div>
    <div class="footer-line text-silver">
      <span>© {new Date().getFullYear()} Third Spæce</span>
      <div class="footer-legal"><a href="/privacy">Privacy</a><a href="/terms">Terms</a></div>
    </div>
  </footer>;
}

function Page(props: {path: Route}) {
  switch (props.path) {
    case '/': return <Home/>;
    case '/events': return <Events/>;
    case '/event-detail': return <EventDetails/>;
    case '/about': return <About/>;
    case '/contact': return <Contact/>;
    case '/privacy': return <Policies privacy/>;
    case '/terms': return <Policies/>;
    case '/qr-code': return <QrCode/>;
    case '/check-in': return <CheckIn/>;
    case '/confirm': return <Confirm/>;
    default: return <Missing/>;
  }
}

export default function App(props: { path: Route }) {
  return <div class="site">
    <a class="skip" href="#main">Skip to content</a>
    <Header path={props.path}/>
    <main id="main" tabindex="-1" class="atmosphere" classList={{
      'full-grain': ['/', '/events', '/event-detail', '/about', '/contact', '/qr-code', '/check-in'].includes(props.path),
    }}>
      <Page path={props.path}/>
      {/* At the door, a second email field would only confuse people who are checking in. */}
      <Show when={props.path !== '/check-in'}>
        <div id="newsletter" tabindex="-1" class="shell newsletter-section block-space border-t border-charcoal">
          <Newsletter/>
        </div>
      </Show>
    </main>
    <Footer/>
  </div>;
}
