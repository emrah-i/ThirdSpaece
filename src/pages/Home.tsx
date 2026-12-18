import { createEffect, createSignal, For, onCleanup, onMount, Show } from 'solid-js';
import { Gallery, Photo } from '../components/Media';
import { Icon } from '../components/Icon';
import { Ribbon } from '../components/Ribbon';
import { EventList } from '../components/EventList';
import { audiences, heroTitles, mosaic, questions, values } from '../content/community';

function HeroTitle() {
  const [step, setStep] = createSignal(0);
  const [reduced, setReduced] = createSignal(true);
  const current = () => reduced() ? heroTitles.length - 1 : step() % heroTitles.length;

  onMount(() => {
    const preference = matchMedia('(prefers-reduced-motion: reduce)');
    function syncMotion() {
      setReduced(preference.matches);
      if (preference.matches) setStep(0);
    }
    syncMotion();
    preference.addEventListener('change', syncMotion);
    onCleanup(() => preference.removeEventListener('change', syncMotion));
  });

  createEffect(() => {
    if (reduced()) return;
    const timer = window.setInterval(() => setStep(step => step + 1), 2000);
    onCleanup(() => window.clearInterval(timer));
  });

  return <h1>
    <span class="sr-only">Built for students, creators, founders, entrepreneurs, professionals, newcomers and everyone</span>
    <span class="hero-title" aria-hidden="true">
      <span>Built for</span>
      <span class="hero-audiences">
        <For each={heroTitles}>{(audience, i) => <span classList={{
          'hero-word-current': i() === current(),
          'hero-word-enter': i() === current() && step() > 0,
          'hero-word-exit': step() > 0 && i() === (step() - 1) % heroTitles.length,
        }}>{audience}</span>}</For>
      </span>
    </span>
  </h1>;
}

function Hero() {
  return <section class="hero">
    <div class="shell">
      <header class="title-glow">
        <p class="eyebrow">A shared space in an individual world</p>
        <HeroTitle/>
        <p class="lead">Coffee meetups, career nights, workshops and good company across the DMV and PA. Rooted in Islamic values. Open to everyone.</p>
      </header>
      <div class="actions">
        <a href="#events" class="button"><Icon name="date"/>See Upcoming Events</a>
        <a href="/contact?topic=partnership" class="text-link"><span class="link-label">Partner With Us</span> <Icon name="arrow-right"/></a>
      </div>
    </div>
    <Gallery/>
  </section>;
}

function SectionIntro(props: { title: string; highlight: string; lead?: string }) {
  return <header class="page-intro">
    <h2>{props.title} <span class="text-space-blue">{props.highlight}</span></h2>
    {props.lead && <p class="lead">{props.lead}</p>}
  </header>;
}

function PhotoMosaic() {
  let dialog!: HTMLDialogElement;
  let trigger: HTMLButtonElement;
  let touch: Touch | undefined;
  const [index, setIndex] = createSignal<number>();
  const move = (step: number) => setIndex(i => (i! + step + mosaic.length) % mosaic.length);
  function close() {
    if (dialog.getAnimations().some(animation => animation.effect?.getTiming().direction === 'reverse')) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return dialog.close();
    const fade = dialog.animate({ opacity: [0, 1] }, { duration: 150, direction: 'reverse' });
    fade.onfinish = () => dialog.close();
  }

  return <>
    <div class="photo-mosaic">
      <For each={mosaic}>{(name, i) => <button aria-haspopup="dialog" onClick={e => {
        trigger = e.currentTarget;
        setIndex(i());
        dialog.showModal();
      }}>
        <Photo name={name} sizes="(max-width: 767px) 50vw, (max-width: 1264px) 33vw, 390px"/>
      </button>}</For>
    </div>
    <dialog class="lightbox" ref={dialog} aria-label="Community photos"
      onClose={() => { setIndex(undefined); trigger.focus({ preventScroll: true }); }}
      onCancel={e => { e.preventDefault(); close(); }}
      onClick={e => { if (e.target === dialog) close(); }}
      onKeyDown={e => {
        if (e.key === 'ArrowLeft') move(-1);
        if (e.key === 'ArrowRight') move(1);
      }}
      onTouchStart={e => { touch = e.touches.length === 1 ? e.touches[0] : undefined; }}
      onTouchEnd={e => {
        if (!touch) return;
        const dx = e.changedTouches[0].clientX - touch.clientX;
        const dy = e.changedTouches[0].clientY - touch.clientY;
        if (Math.abs(dx) > Math.max(45, Math.abs(dy))) move(dx < 0 ? 1 : -1);
        touch = undefined;
      }}>
      <button aria-label="Close photos" onClick={close}><Icon name="close"/></button>
      <Show when={index() !== undefined}>
        <Photo name={mosaic[index()!]} sizes="100vw" eager/>
        <div>
          <button aria-label="Previous photo" onClick={() => move(-1)}><Icon name="arrow-left"/></button>
          <span aria-live="polite">{index()! + 1} / {mosaic.length}</span>
          <button aria-label="Next photo" onClick={() => move(1)}><Icon name="arrow-right"/></button>
        </div>
      </Show>
    </dialog>
  </>;
}

function toggleAnswer(event: MouseEvent) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  event.preventDefault();
  const summary = event.currentTarget as HTMLElement;
  const details = summary.parentElement as HTMLDetailsElement;
  const answer = summary.nextElementSibling!;
  const closing = details.open && !details.classList.contains('closing');

  // Native details hides its contents immediately, so defer closing until the animation ends.
  details.open = true;
  details.classList.toggle('closing', closing);
  const running = answer.getAnimations()[0];
  if (running) {
    running.reverse();
    return;
  }
  const animation = answer.animate({ gridTemplateRows: ['0fr', '1fr'] }, {
    duration: Number(getComputedStyle(details).getPropertyValue('--action-ms')),
    easing: 'ease-in-out',
    direction: closing ? 'reverse' : 'normal',
  });
  animation.onfinish = () => {
    if (details.classList.contains('closing')) {
      details.open = false;
      details.classList.remove('closing');
    }
  };
}

export default function Home() {
  return <>
    <Hero/>
    <section class="shell block-space" id="events">
      <SectionIntro title="Upcoming" highlight="Events"
        lead="Find your next coffee meetup, workshop or night out across the DMV and PA"/>
      <p class="mb-6 text-center text-silver">Coming solo? You’re always welcome.</p>
      <EventList preview/>
      <a class="text-link calendar-link" href="/events"><span class="link-label">Full Calendar</span> <Icon name="arrow-right"/></a>
    </section>
    <Ribbon href="/events" message="Discover Community Events, Meetups & Workshops in the DMV and PA"/>
    <section class="shell block-space text-center" data-reveal>
      <SectionIntro title="At the Heart of" highlight="Third Spæce"
        lead="Third Spæce is a place beyond home, school, and work to meet people, learn, and build friendships"/>
      <h3 id="values">What We <span class="text-space-blue">Value</span></h3>
      <ul class="badges" aria-labelledby="values">
        <For each={values}>{([name, icon]) => <li><Icon name={icon}/>{name}</li>}</For>
      </ul>
      <h3 class="mt-9" id="welcome">Who We <span class="text-space-blue">Welcome</span></h3>
      <ul class="badges" aria-labelledby="welcome">
        <For each={audiences}>{([name, icon]) => <li><Icon name={icon}/>{name}</li>}</For>
      </ul>
      <a class="text-link story-link mt-6" href="/about"><span class="link-label">Our Story</span> <Icon name="arrow-right"/></a>
    </section>
    <section class="shell block-space border-t border-charcoal" data-reveal>
      <SectionIntro title="Good Company," highlight="Great Conversations"
        lead="A few moments from our coffee meetups, workshops and nights around the table"/>
      <PhotoMosaic/>
    </section>
    <Ribbon href="/events" message="Meet New People, Build Friendships & Find Your Community" downward/>
    <section class="shell faq block-space" id="faqs" data-reveal>
      <SectionIntro title="Frequently Asked" highlight="Questions"
        lead="Everything you need to know before your first Third Spæce event"/>
      <div>
        <For each={questions}>{([question, answer], i) => <details>
          <summary onClick={toggleAnswer}>
            {question}
            <span class="faq-toggle"><Icon name="plus"/><Icon name="minus"/></span>
          </summary>
          <div class="faq-answer"><div>
            <p>{answer} <Show when={i() === questions.length - 1}><a class="inline-link" href="/contact">Get in Touch</a></Show></p>
          </div></div>
        </details>}</For>
      </div>
    </section>
  </>;
}
