import { For, onMount } from 'solid-js';
import site from '../content/site.json';
import { Photo } from '../components/Media';
import { Icon } from '../components/Icon';
import { EventList } from '../components/EventList';
import { InquiryForm } from '../components/Forms';

export function Events() {
  return <section class="inner">
    <div class="shell">
      <header class="page-intro title-glow events-intro">
        <h1>Events in the <span class="text-space-blue">DMV and PA</span></h1>
        <p class="lead">Find coffee meetups, workshops and more across the DMV and PA</p>
      </header>
      <EventList/>
    </div>
  </section>;
}

export function About() {
  return <section class="shell inner about-page">
    <div class="mission">
      <div class="photo-strip">
        <Photo name="coffee-meetup" sizes="210px" eager decorative/>
        <Photo name="workshop" sizes="210px" decorative/>
        <Photo name="laughing" sizes="210px" decorative/>
        <Photo name="evening-courtyard" sizes="210px" decorative/>
      </div>
      <div class="mission-story">
        <div class="title-glow">
        <header class="page-intro">
          <h1>A Shared Space in an <span class="text-space-blue">Individual World</span></h1>
        </header>
        <p>Home is your first place. Work or school is your second. A third place is somewhere you can show up without an agenda, meet someone new and eventually become a familiar face.</p>
        </div>
        <p>We created Third Spæce because making friends as an adult shouldn’t feel so complicated. Sometimes all it takes is a shared table, a thoughtful conversation or something interesting to work on together.</p>
        <p>It also takes feeling welcome. Our hospitality is rooted in Islam, where honoring guests and caring for neighbors are part of the faith. Often that’s as simple as noticing who came alone, saying hello and bringing them into the conversation.</p>
        <p>You’ll find that same welcome at our community events across the DMV and PA. From coffee meetups and career nights to workshops and hackathons, we bring together people from different walks of life to connect, learn and grow.</p>
        <p>People of all faiths and backgrounds belong here. Whether you’ve just moved to the area or lived here your whole life, there’s a seat for you.</p>
        <a href="/events" class="button">Explore Events <Icon name="arrow-right"/></a>
      </div>
      <div class="photo-strip">
        <Photo name="string-lights" sizes="210px" eager decorative/>
        <Photo name="friends-at-the-table" sizes="210px" decorative/>
        <Photo name="networking-night" sizes="210px" decorative/>
        <Photo name="fireside-chat" sizes="210px" decorative/>
      </div>
    </div>
  </section>;
}

export function Contact() {
  onMount(() => {
    if (location.hash === '#inquiry') history.replaceState(history.state, '', location.pathname + location.search);
  });
  return <section class="inner">
    <div class="shell inquiry-page">
      <header class="page-intro title-glow">
        <h1>Connect With <span class="text-space-blue">Us</span></h1>
        <p class="lead">Ask about an event, suggest a meetup, or work with us on a gathering</p>
      </header>
      <InquiryForm/>
    </div>
  </section>;
}

const privacy = [
  ['Event Updates', 'When you sign up, we use Resend to send a confirmation link to the email address you provide. The link expires after 24 hours. After you confirm, we share your email address with Mailchimp to send a welcome email and event announcements. The unsubscribe link in each email stops all marketing emails from this audience.'],
  ['Messages', 'When you contact us, we use your name, email address, message, inquiry type and any organization you provide to respond. Resend delivers your message to our inbox and sends you a receipt. Inquiries do not sign you up for announcements.'],
  ['Events on Luma', 'Luma manages event registration, tickets, payments and waitlists. Information you submit on Luma is handled under its privacy policy. We may receive registration details as event organizers. If you sign up at the door of an event, we add your name, email address and any job title and company you enter to the event’s guest list on Luma and print your name tag.'],
  ['Website Services', 'Cloudflare hosts this website. We use Turnstile and request limits to reduce spam. Cloudflare may process network and browser information for these purposes. When enabled, Cloudflare Web Analytics helps us understand page visits and performance.'],
  ['Your Choices', 'We keep correspondence as needed to handle inquiries. Subscription records and unsubscribe preferences are kept in Mailchimp to manage delivery and respect your choices. Contact us to ask about, correct or delete information you have shared.'],
];
const terms = [
  ['Using the Site', 'Use this website to explore Third Spæce gatherings or get in touch. Please provide accurate information and use an email address you control. Do not use forms to send spam or disrupt the site.'],
  ['Attending an Event', 'Our calendar is a guide. Check the Luma listing for current dates, venue details, eligibility, prices and cancellation or refund terms. Registration, ticketing and payments take place on Luma under the terms shown there.'],
  ['Emails and Inquiries', 'Joining the email list does not reserve a seat. Sending us a proposal does not establish a partnership or confirm an event. We’ll contact you directly about any next steps.'],
  ['Our Community', 'Treat other attendees, hosts and venue staff with respect. Follow the event and venue rules and ask before photographing or sharing another person’s image.'],
];
export function Policies(props: {privacy?: boolean}) {
  return <article class="shell inner policy">
    <h1 class="title-glow">{props.privacy ? 'Privacy Policy' : 'Terms of Use'}</h1>
    <For each={props.privacy ? privacy : terms}>{([title, text]) => <section class="mt-6">
      <h2>{title}</h2><p class="mt-2">{text}</p>
    </section>}</For>
    <p class="mt-8">Questions? <a class="inline-link" href={'mailto:' + site.email}>{site.email}</a></p>
  </article>;
}

/** Where the QR code on the banner leads. */
export function QrCode() {
  return <section class="shell inner focused">
    <h1 class="sr-only">QR Code</h1>
    <img class="qr-photo" src="/images/qr-code-cat.png" width="176" height="189"
      alt="White kitten standing upright in a knit cap, holding prayer beads and a small book"/>
  </section>;
}

export function Missing() {
  return <section class="shell inner focused">
    <p class="eyebrow">404: Page Not Found</p>
    <header class="title-glow">
      <h1>A Whole Lot of <span class="text-space-blue">Nothing</span></h1>
      <picture>
        <source media="(prefers-reduced-motion: reduce)" srcset="/images/nothing-here-still.webp"/>
        <img class="missing-photo" src="/images/nothing-here.webp" width="490" height="476"
          alt="Man in a black suit looking around, confused, with a coat over his arm"/>
      </picture>
      <p class="lead">Enough nothing. Let’s find you something to do.</p>
    </header>
    <div class="actions mt-6"><a class="button" href="/"><Icon name="house"/>Back Home</a><a class="button" href="/events"><Icon name="date"/>See Events</a></div>
  </section>;
}
