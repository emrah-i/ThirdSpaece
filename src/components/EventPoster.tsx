import { dateRange, eventDays } from '../shared/days';
import type { Listing } from '../shared/events';
import { Photo } from './Media';

function eventPhoto(title: string) {
  if (/coffee|caf[eé]|brunch/i.test(title)) return 'cafe-friends';
  if (/hack|cod(e|ing)/i.test(title)) return 'hackathon';
  if (/workshop|class/i.test(title)) return 'workshop';
  if (/career|fair|mentor/i.test(title)) return 'career-chat';
  if (/chat|talk|speaker|panel/i.test(title)) return 'fireside-chat';
  if (/social|outdoor|sunset/i.test(title)) return 'string-lights';
  return 'networking-night';
}

// Each edition pairs the original sample cover with art direction for its two title lines.
const designs: Record<string, {
  cover?: string; title?: [string, string]; art: string; paper: string; ink: string; widths: [number, number];
  split?: number; serif?: boolean; reverse?: boolean; dark?: boolean;
}> = {
  'sample-upcoming-1': { cover: 'cafe-friends', art: 'coffee', paper: '#fff1ce', ink: '#492218', widths: [550, 620], serif: true },
  'sample-upcoming-2': { cover: 'networking-night', art: 'network', paper: '#061541', ink: '#b5eaff', widths: [704, 428], dark: true, reverse: true },
  'sample-upcoming-3': { cover: 'hackathon', art: 'digital', paper: '#c0fc34', ink: '#171914', widths: [495, 706] },
  'sample-upcoming-4': { cover: 'fireside-chat', art: 'embers', paper: '#251a19', ink: '#ffcb8d', widths: [599, 367], dark: true, serif: true, reverse: true },
  'sample-past-1': { cover: 'cafe-friends', art: 'cafe', paper: '#dbe6c5', ink: '#1c4939', widths: [678, 660], serif: true },
  'sample-past-2': { cover: 'workshop', art: 'portfolio', paper: '#203dd6', ink: '#fffbed', widths: [674, 477], split: 2, dark: true, reverse: true },
  'sample-past-3': { cover: 'career-chat', art: 'voices', paper: '#ffebd7', ink: '#761631', widths: [407, 697], serif: true },
  'sample-past-4': { cover: 'friends-at-the-table', art: 'games', paper: '#6932c0', ink: '#ffda2f', widths: [666, 692], dark: true, reverse: true },
  'sample-past-5': { cover: 'hackathon', art: 'construct', paper: '#ff795f', ink: '#201e1b', widths: [485, 708], reverse: true },
  'sample-past-6': { cover: 'fireside-chat', art: 'collage', paper: '#871d20', ink: '#fff2d5', widths: [638, 704], split: 2, dark: true, serif: true },
  'sample-past-7': { cover: 'networking-night', art: 'founders', paper: '#0c392f', ink: '#ffe09b', widths: [518, 690], dark: true, serif: true },
  'sample-past-8': { cover: 'evening-courtyard', art: 'park', paper: '#a9defa', ink: '#143f32', widths: [490, 705] },
  'sample-archived-1': { cover: 'evening-courtyard', art: 'lawn', paper: '#f6d34a', ink: '#1d4a33', widths: [690, 640] },
  'sample-archived-2': { cover: 'cafe-friends', art: 'morning', paper: '#ffd9c7', ink: '#5a1f3a', widths: [500, 690], serif: true },
  'sample-archived-3': { cover: 'workshop', art: 'print', paper: '#1b1b3a', ink: '#ffe45c', widths: [470, 690], dark: true, reverse: true },
  'sample-mix-ongoing': { cover: 'workshop', art: 'repair', paper: '#ffb52e', ink: '#1d2b4f', widths: [560, 680], reverse: true },
  'sample-mix-upcoming-full': { cover: 'string-lights', art: 'festival', paper: '#0f2f5c', ink: '#eaf6ff', widths: [700, 700], dark: true },
  'sample-mix-upcoming-days': { cover: 'hackathon', art: 'retreat', paper: '#f7e7cf', ink: '#23423a', widths: [560, 700], serif: true },
  'sample-mix-upcoming-area': { cover: 'fireside-chat', art: 'stories', paper: '#4a1f4f', ink: '#ffd9a0', widths: [560, 400], title: ['Stories', '& Tea'], dark: true, serif: true, reverse: true },
  'sample-mix-upcoming-minimal': { cover: 'evening-courtyard', art: 'cleanup', paper: '#bfe8a6', ink: '#16432b', widths: [330, 640], reverse: true },
  'sample-mix-upcoming-online': { cover: 'career-chat', art: 'resume', paper: '#d9d2ff', ink: '#2a1a73', widths: [520, 700] },
  'sample-mix-scheduled-full': { cover: 'evening-courtyard', art: 'market', paper: '#ffe9ec', ink: '#c02a3f', widths: [500, 700], serif: true },
  'sample-mix-scheduled-minimal': { cover: 'coffee-and-laughs', art: 'walk', paper: '#ff9b6a', ink: '#3b1740', widths: [700, 360], split: 2, reverse: true },
  'sample-mix-draft-empty': { cover: 'laughing', art: 'books', paper: '#0e5a5e', ink: '#ffe9c4', widths: [400, 420], dark: true, serif: true },
  'sample-mix-draft-unfinished': { cover: 'cafe-friends', art: 'language', paper: '#ffd23e', ink: '#7a1238', widths: [560, 700], reverse: true },
  'sample-mix-draft-ready': { cover: 'workshop', art: 'pottery', paper: '#e8d3bd', ink: '#7b2f1c', widths: [560, 690], serif: true },
  'sample-mix-draft-past': { cover: 'friends-at-the-table', art: 'trivia', paper: '#141414', ink: '#ff6fb1', widths: [520, 440], dark: true, reverse: true },
  'sample-mix-past-full': { cover: 'networking-night', art: 'ideas', paper: '#7a2e12', ink: '#ffd98a', widths: [660, 560], split: 2, dark: true, serif: true },
  'sample-mix-archived-full': { cover: 'string-lights', art: 'rooftop', paper: '#2b1a55', ink: '#ffc27a', widths: [490, 700], dark: true },
  '41275bf88d154b2faaeb5e58ece104fb': { cover: 'coffee-and-laughs', art: 'mingle', paper: '#f3efe4', ink: '#1b4bd1', widths: [470, 440], title: ['Social', 'Menus'] },
  '946e5ab567df484382ca7a4108fb3d5d': { art: 'portfolio', paper: '#203dd6', ink: '#fffbed', widths: [674, 477], split: 2, dark: true, reverse: true },
};

export function sampleDesign(event: Listing) {
  const design = designs[event.id];
  return design && (event.photo ?? undefined) === design.cover ? design : undefined;
}

export function EventPoster(props: { event: Listing; detail?: boolean }) {
  const event = props.event;
  const design = sampleDesign(event);
  const detailClass = props.detail ? 'event-detail-photo' : '';
  if (!design) return <div class={'image-poster ' + detailClass}
    style={{ '--fit': props.event.crop?.fill ? 'cover' : 'contain', '--focus': (props.event.crop?.x ?? 50) + '% ' + (props.event.crop?.y ?? 50) + '%',
      '--zoom': props.event.crop?.zoom ?? 1 }}>
    <Photo name={props.event.photo ?? eventPhoto(props.event.title)}
    sizes={props.detail ? '(min-width: 1064px) 400px, (min-width: 768px) 40vw, 100vw' : '(min-width: 768px) 33vw, 90vw'}
      eager={props.detail} decorative/>
  </div>;

  const words = event.title.trim().split(/\s+/);
  const split = design.split ?? 1;
  const lines = design.title ?? [words.slice(0, split).join(' '), words.slice(split).join(' ')];
  const start = event.start && new Date(event.start);
  const zone = { timeZone: event.timeZone };
  return <div class={'sample-poster ' + detailClass} aria-hidden="true" data-art={design.art}
    style={{ background: design.paper, color: design.ink }}>
    <div class="poster-brand">
      <img src="/brand/wide.svg" alt="" width="180" height="30" style={{filter: design.dark ? 'none' : 'brightness(0)'}}/>
    </div>
    <svg class="poster-title" classList={{'poster-serif': design.serif}} viewBox="0 0 800 300">
      {lines.map((line, i) => <text x="400" y={lines[1] ? 126 + 134*i : 195} text-anchor="middle"
        style={{ "font-size": line.length > 13 ? "117px" : undefined }} textLength={design.widths[i]} lengthAdjust="spacingAndGlyphs">{line}</text>)}
    </svg>
    <img class="poster-art" classList={{'art-first': design.reverse}} src={'/posters/' + design.art + '.svg'}
      width="800" height="420" alt="" loading={props.detail ? 'eager' : 'lazy'}/>
    <div class="poster-meta">
      <div>
        <span>{dateRange(event) || (start ? start.toLocaleDateString('en-US', { ...zone, weekday:'short', month:'short', day:'numeric', year:'numeric' }) : 'Date to be announced')}</span>
        <span>{eventDays(event).length ? eventDays(event).length + ' days' : start && (event.allDay ? 'All day' : start.toLocaleTimeString('en-US', { ...zone, hour:'numeric', minute:'2-digit', timeZoneName:'short' }))}</span>
      </div>
      <span>{event.location}</span>
    </div>
  </div>;
}
