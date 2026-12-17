import { isAdminPath } from './shared/adminRoutes';
import { hydrate, render } from 'solid-js/web';
import App from './App';
import { pages, routeFor } from './shared/pages';
import './styles.css';

const root = document.getElementById('root')!;
const eventDetail = document.getElementById('event-page-data') || (import.meta.env.DEV && /^\/events\/[^/]+\/?$/.test(location.pathname));
const path = eventDetail ? '/event-detail' : routeFor(location.pathname);
const view = () => <App path={path} />;
if (isAdminPath(location.pathname)) {
  document.title = 'Admin | Third Spæce';
  void import('./admin/Admin').then(({ default: Admin }) => render(() => <Admin/>, root));
} else if (root.childElementCount) hydrate(view, root);
else {
  document.title = pages[path][0];
  render(view, root);
}

if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
  void import('motion').then(({ animate, inView }) => {
    inView('[data-reveal]', element => {
      animate(element, { opacity: [0.3, 1], y: [18, 0] }, { duration: 0.48, ease: 'easeOut' });
    });
  });
}
