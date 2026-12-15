import { createEffect, createSignal, For, onCleanup, onMount, Show } from 'solid-js';
import { Gallery } from '../components/Media';
import { Icon } from '../components/Icon';
import { Ribbon } from '../components/Ribbon';
import { EventList } from '../components/EventList';
import { audiences, highlights, questions } from '../content/community';

function HeroTitle() {
  const [step, setStep] = createSignal(0);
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
    if (reduced()) return;
    const timer = window.setInterval(() => setStep(step => step + 1), 2400);
    onCleanup(() => window.clearInterval(timer));
  });

  return <h1>
    <span class="sr-only">Built for creators, founders, students, developers, professionals, designers, freelancers and neighbors</span>
    <span class="hero-title" aria-hidden="true">
      <span>Built for</span>
      <span class="hero-audiences">
        <For each={audiences}>{([audience], i) => <span classList={{
          'hero-word-current': i() === current(),
          'hero-word-enter': i() === current() && step() > 0,
          'hero-word-exit': step() > 0 && i() === (step() - 1) % audiences.length,
        }}>{audience}</span>}</For>
      </span>
    </span>
  </h1>;
}

function Hero() {
  return <section class="hero atmosphere atmosphere-subtle">
    <div class="shell">
      <p class="eyebrow">Make Plans, Meet People</p>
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

function SectionIntro(props: { eyebrow: string; title: string; highlight: string; lead: string }) {
  return <header class="page-intro">
    <p class="eyebrow">{props.eyebrow}</p>
    <h2>{props.title} <span class="text-space-blue">{props.highlight}</span></h2>
    <p class="lead">{props.lead}</p>
  </header>;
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
      <SectionIntro eyebrow="On the Calendar" title="Upcoming" highlight="Events"
        lead="Find your next coffee meetup, workshop or night out across DC, Maryland and Virginia."/>
      <EventList preview/>
      <a class="text-link calendar-link" href="/events"><span class="link-label">Full Calendar</span> <Icon name="arrow-right"/></a>
    </section>
    <Ribbon href="/events" message="Discover meetups, workshops and events in the DMV"/>
    <section class="shell block-space text-center" data-reveal>
      <SectionIntro eyebrow="Our Community" title="Meet People" highlight="You Click With"
        lead="From students finding their footing to founders building their next idea, there’s room for you here."/>
      <ul class="audience-badges">
        <For each={audiences}>{([name, icon]) => <li><Icon name={icon}/>{name}</li>}</For>
      </ul>
      <p class="mt-6 text-balance">We draw on Islam’s tradition of hospitality and welcome people of all backgrounds.</p>
      <a class="text-link mt-3" href="/about"><span class="link-label">Our Story</span> <Icon name="arrow-right"/></a>
    </section>
    <section class="shell block-space border-t border-charcoal" data-reveal>
      <SectionIntro eyebrow="The Third Spæce Experience" title="Good Company," highlight="Great Conversations"
        lead="Come on your own or bring a friend. Every gathering gives you something to do and someone to meet."/>
      <ul class="highlights">
        <For each={highlights}>{([icon, text]) => <li>
          <Icon name={icon}/>
          <span>{text}</span>
        </li>}</For>
      </ul>
    </section>
    <Ribbon href="/contact" message="Host or sponsor a community event in the DMV" downward/>
    <section class="shell faq block-space" id="faqs" data-reveal>
      <SectionIntro eyebrow="Before You Join Us" title="Frequently Asked" highlight="Questions"
        lead="Everything you need to know before your first Third Spæce event."/>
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
