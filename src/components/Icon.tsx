import { For } from 'solid-js';
import { faFacebook, faInstagram, faLinkedin, faTiktok } from '@fortawesome/free-brands-svg-icons';
import {
  faArrowLeft,
  faArrowRight,
  faArrowUpRightFromSquare,
  faBars,
  faBoxArchive,
  faBook,
  faBookOpen,
  faBriefcase,
  faCalendarDays,
  faCamera,
  faChalkboardUser,
  faChevronDown,
  faClock,
  faComments,
  faGears,
  faGlobe,
  faGraduationCap,
  faHandHoldingHeart,
  faHandshake,
  faHeart,
  faHouse,
  faLightbulb,
  faLink,
  faLocationDot,
  faMinus,
  faMoon,
  faPeopleGroup,
  faPeopleRoof,
  faPlus,
  faRocket,
  faSeedling,
  faShareNodes,
  faStore,
  faXmark,
} from '@fortawesome/free-solid-svg-icons';

const icons = {
  'arrow-left': faArrowLeft,
  'arrow-right': faArrowRight,
  'external-link': faArrowUpRightFromSquare,
  menu: faBars,
  archive: faBoxArchive,
  close: faXmark,
  facebook: faFacebook,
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
  briefcase: faBriefcase,
  house: faHouse,
  people: faPeopleGroup,
  idea: faLightbulb,
  comments: faComments,
  moon: faMoon,
  heart: faHeart,
  share: faShareNodes,
  link: faLink,
  seedling: faSeedling,
  handshake: faHandshake,
  book: faBookOpen,
  store: faStore,
  teacher: faChalkboardUser,
  helping: faHandHoldingHeart,
  gears: faGears,
  family: faPeopleRoof,
  books: faBook,
  globe: faGlobe,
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
