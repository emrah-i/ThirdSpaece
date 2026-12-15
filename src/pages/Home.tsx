import { createEffect, createSignal, For, onCleanup, onMount, Show } from 'solid-js';
import { Gallery, Photo } from '../components/Media';
import { Icon } from '../components/Icon';
import { Ribbon } from '../components/Ribbon';
import { EventList } from '../components/EventList';
import { Signup } from '../components/Forms';
import { formats, questions } from '../content/community';

const audiences = ['Creators', 'Founders', 'Students', 'Developers', 'Professionals', 'Designers', 'Freelancers', 'Neighbors'];

function HeroTitle() {
  const [step, setStep] = createSignal(0);
  const [paused, setPaused] = createSignal(false);
  const [reduced, setReduced] = createSignal(true);
  const current = () => step() % audiences.length;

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
    if (reduced() || paused()) return;
    const timer = window.setInterval(() => setStep(step => step + 1), 2400);
    onCleanup(() => window.clearInterval(timer));
  });

  return <div class="hero-title-row">
    <h1>
      <span class="sr-only">Built for creators, founders, students, developers, professionals, designers, freelancers and neighbors</span>
      <span class="hero-title" aria-hidden="true">
        <span>Built for</span>
        <span class="hero-audiences">
          <For each={audiences}>{(audience, i) => <span classList={{
            'hero-word-current': i() === current(),
            'hero-word-enter': i() === current() && step() > 0,
            'hero-word-exit': step() > 0 && i() === (step() - 1) % audiences.length,
          }}>{audience}</span>}</For>
        </span>
      </span>
    </h1>
    <button type="button" class="hero-motion" disabled={reduced()}
      aria-label={paused() ? 'Resume Audience Rotation' : 'Pause Audience Rotation'}
      onClick={() => setPaused(value => !value)}>
      <Icon name={paused() ? 'play' : 'pause'}/>
    </button>
  </div>;
}

function Hero() {
  return <section class="hero atmosphere atmosphere-subtle">
    <div class="shell">
      <p class="eyebrow">Make Plans. Meet People.</p>
      <HeroTitle/>
      <p class="lead">Coffee meetups, career nights, workshops and good company across DC, Maryland and Virginia.</p>
      <div class="actions">
        <a href="#events" class="button"><Icon name="date"/>See Upcoming Events</a>
        <a href="/contact" class="text-link"><span class="link-label">Host With Us</span> <Icon name="arrow-right"/></a>
      </div>
    </div>
    <Gallery/>
  </section>;
}

function Formats() {
  return <section class="shell block-space community" data-reveal>
    <h2>What We Do</h2>
    <ul class="flex flex-wrap justify-center gap-3">
      <For each={formats}>{([icon, name]) => <li><Icon name={icon}/>{name}</li>}</For>
    </ul>
  </section>;
}

const attendees = [
  ['student', 'Students'], ['workshop', 'Creatives'], ['hackathon', 'Founders'],
  ['networking', 'Professionals'], ['community', 'Neighbors'],
] as const;

export default function Home() {
  return <>
    <Hero/>
    <section class="shell block-space" id="events">
      <div class="section-heading">
        <h2>Upcoming Events</h2>
        <a class="text-link" href="/events"><span class="link-label">Full Calendar</span> <Icon name="arrow-right"/></a>
      </div>
      <EventList preview/>
    </section>
    <Ribbon href="/#join" message="Get updates on DMV meetups and workshops"/>
    <section class="shell block-space community" data-reveal>
      <h2>Come as You Are</h2>
      <p class="lead">New to the neighborhood or just looking for someone to share a coffee with? Come on your own or bring a friend.</p>
      <ul class="flex flex-wrap justify-center gap-3">
        <For each={attendees}>{([icon, name]) => <li><Icon name={icon}/>{name}</li>}</For>
      </ul>
    </section>
    <Formats/>
    <section class="shell split block-space border-t border-charcoal" data-reveal>
      <Photo name="coffee-and-laughs" class="feature-photo"/>
      <div>
        <h2>Somewhere in Between</h2>
        <p class="lead">Home is the first place. Work is the second. A third place is where you can wander in, strike up a conversation and start to feel like a regular.</p>
        <a class="text-link mt-3" href="/about"><span class="link-label">Our Story</span> <Icon name="arrow-right"/></a>
      </div>
    </section>
    <Ribbon href="/contact" message="Host or sponsor a community event in the DMV" downward/>
    <section class="shell faq block-space" id="faqs" data-reveal>
      <h2>Frequently Asked Questions</h2>
      <div>
        <For each={questions}>{([question, answer], i) => <details>
          <summary>{question}<Icon name="chevron"/></summary>
          <div class="faq-answer"><div>
            <p>{answer} <Show when={i() === questions.length - 1}><a class="inline-link" href="/contact">Get in Touch</a></Show></p>
          </div></div>
        </details>}</For>
      </div>
    </section>
    <Signup/>
  </>;
}
