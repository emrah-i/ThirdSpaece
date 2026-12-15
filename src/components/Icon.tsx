import { For } from 'solid-js';
import { faInstagram, faLinkedin, faTiktok } from '@fortawesome/free-brands-svg-icons';
import {
  faArrowLeft,
  faArrowRight,
  faArrowUpRightFromSquare,
  faBars,
  faBriefcase,
  faCalendarDays,
  faCamera,
  faChevronDown,
  faClock,
  faCode,
  faComments,
  faGraduationCap,
  faHouse,
  faLaptop,
  faLightbulb,
  faLocationDot,
  faMinus,
  faMugHot,
  faPalette,
  faPenNib,
  faPeopleGroup,
  faPlus,
  faRocket,
  faXmark,
} from '@fortawesome/free-solid-svg-icons';

const icons = {
  'arrow-left': faArrowLeft,
  'arrow-right': faArrowRight,
  'external-link': faArrowUpRightFromSquare,
  menu: faBars,
  close: faXmark,
  instagram: faInstagram,
  linkedin: faLinkedin,
  tiktok: faTiktok,
  chevron: faChevronDown,
  plus: faPlus,
  minus: faMinus,
  date: faCalendarDays,
  time: faClock,
  location: faLocationDot,
  camera: faCamera,
  rocket: faRocket,
  graduation: faGraduationCap,
  code: faCode,
  briefcase: faBriefcase,
  palette: faPalette,
  pen: faPenNib,
  house: faHouse,
  coffee: faMugHot,
  people: faPeopleGroup,
  idea: faLightbulb,
  laptop: faLaptop,
  comments: faComments,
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
