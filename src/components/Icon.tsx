import { For } from 'solid-js';
import { faInstagram, faLinkedin, faTiktok } from '@fortawesome/free-brands-svg-icons';
import {
  faArrowLeft,
  faArrowRight,
  faArrowUpRightFromSquare,
  faBars,
  faBriefcase,
  faCalendarDays,
  faChevronDown,
  faClock,
  faCode,
  faComments,
  faGraduationCap,
  faLocationDot,
  faMugHot,
  faPause,
  faPlay,
  faPeopleGroup,
  faPersonChalkboard,
  faUserGroup,
  faXmark,
} from '@fortawesome/free-solid-svg-icons';

const icons = {
  'arrow-left': faArrowLeft,
  'arrow-right': faArrowRight,
  'external-link': faArrowUpRightFromSquare,
  menu: faBars,
  close: faXmark,
  pause: faPause,
  play: faPlay,
  instagram: faInstagram,
  linkedin: faLinkedin,
  tiktok: faTiktok,
  chevron: faChevronDown,
  date: faCalendarDays,
  time: faClock,
  location: faLocationDot,
  'coffee-meetup': faMugHot,
  'career-fair': faBriefcase,
  student: faGraduationCap,
  networking: faUserGroup,
  workshop: faPersonChalkboard,
  hackathon: faCode,
  conversation: faComments,
  community: faPeopleGroup,
} as const;

export function Icon(props: { name: keyof typeof icons; class?: string }) {
  const definition = () => icons[props.name];
  const paths = () => {
    const path = definition().icon[4];
    return typeof path === 'string' ? [path] : path;
  };

  return <svg
    class={props.class ? 'icon ' + props.class : 'icon'}
    viewBox={`0 0 ${definition().icon[0]} ${definition().icon[1]}`}
    width="18"
    height="18"
    aria-hidden="true"
    data-icon={definition().iconName}
    fill="currentColor"
  >
    <For each={paths()}>{path => <path d={path}/>}</For>
  </svg>;
}
