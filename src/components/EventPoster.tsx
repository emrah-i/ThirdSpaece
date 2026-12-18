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
  cover: string; art: string; paper: string; ink: string; widths: [number, number];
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
};

function sampleDesign(event: Listing) {
  const design = designs[event.id];
  return design && event.photo === design.cover ? design : undefined;
}

export function EventPoster(props: { event: Listing; detail?: boolean }) {
  const event = props.event;
  const design = sampleDesign(event);
  const detailClass = props.detail ? 'event-detail-photo' : '';
  if (!design) return <Photo name={event.photo ?? eventPhoto(event.title)} class={detailClass}
    sizes={props.detail ? '(min-width: 1064px) 400px, (min-width: 768px) 40vw, 100vw' : '(min-width: 768px) 33vw, 90vw'}
    eager={props.detail} decorative/>;

  const words = event.title.trim().split(/\s+/);
  const split = design.split ?? 1;
  const lines = [words.slice(0, split).join(' '), words.slice(split).join(' ')];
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
        <span>{start ? start.toLocaleDateString('en-US', { ...zone, weekday:'short', month:'short', day:'numeric', year:'numeric' }) : 'Date to be announced'}</span>
        <span>{start && (event.allDay ? 'All day' : start.toLocaleTimeString('en-US', { ...zone, hour:'numeric', minute:'2-digit', timeZoneName:'short' }))}</span>
      </div>
      <span>{event.location}</span>
    </div>
  </div>;
}
