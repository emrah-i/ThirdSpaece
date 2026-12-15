import { createSignal, For, onCleanup, onMount } from 'solid-js';
import type { Route } from './shared/pages';
import site from './content/site.json';
import Home from './pages/Home';
import { About, Contact, Events, Policies, Missing } from './pages/Supporting';
import { Confirm } from './components/Forms';
import { Icon } from './components/Icon';
import { EventDetails } from './components/EventDetails';

const nav = [['/events', 'Events'], ['/about', 'About'], ['/contact', 'Contact']] as const;
const socialProfiles: { url: string; label: string }[] = site.socials;
const socialLinks = [
  { icon: 'instagram', label: 'Instagram', home: 'https://www.instagram.com/' },
  { icon: 'tiktok', label: 'TikTok', home: 'https://www.tiktok.com/' },
  { icon: 'linkedin', label: 'LinkedIn', home: 'https://www.linkedin.com/' },
] as const;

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
      <a href="/" aria-label="Third Spæce home"><img class="wide-logo" src="/brand/wide.svg" alt="Third Spæce" width="168" height="28"/></a>
      <div class="contents">
        <button ref={toggle} class="menu-toggle" aria-controls="primary-nav" aria-expanded={open()}
          aria-label={open() ? 'Close menu' : 'Open menu'} onClick={() => { toggle.focus(); setOpen(!open()); }}>
          <Icon name={open() ? 'close' : 'menu'}/>
        </button>
        <nav id="primary-nav" aria-label="Main" classList={{open: open()}}>
          <For each={nav}>{([href, label]) => <a href={href} onClick={() => setOpen(false)} aria-current={props.path === href ? 'page' : undefined}><span class="link-label">{label}</span></a>}</For>
        </nav>
        <a class="button join-link" href="/#join" onClick={() => setOpen(false)}>Join Us <Icon name="arrow-right"/></a>
      </div>
    </div>
  </header>;
}

function Footer() {
  return <footer class="shell">
    <div class="footer-main">
      <a href="/" class="w-fit" aria-label="Third Spæce home"><img src="/brand/primary.svg" width="118" height="60" alt="Third Spæce"/></a>
      <nav aria-label="Footer">
        <For each={nav}>{([href, label]) => <a href={href}><span class="link-label">{label}</span></a>}</For>
      </nav>
      <a href={'mailto:' + site.email}><span class="link-label">{site.email}</span></a>
    </div>
    <div class="footer-line text-silver">
      <span>© {new Date().getFullYear()} Third Spæce</span>
      <nav class="footer-socials" aria-label="Social Media">
        <For each={socialLinks}>{social => <a
          href={socialProfiles.find(profile => profile.label === social.label)?.url || social.home}
          aria-label={social.label}>
          <Icon name={social.icon}/>
        </a>}</For>
      </nav>
      <div class="footer-legal"><a href="/privacy"><span class="link-label">Privacy</span></a><a href="/terms"><span class="link-label">Terms</span></a></div>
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
    case '/confirm': return <Confirm/>;
    default: return <Missing/>;
  }
}

export default function App(props: { path: Route }) {
  return <div class="site">
    <a class="skip" href="#main">Skip to content</a>
    <Header path={props.path}/>
    <main id="main" tabindex="-1"><Page path={props.path}/></main>
    <Footer/>
  </div>;
}
