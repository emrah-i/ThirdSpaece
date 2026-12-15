import { generateHydrationScript, renderToString } from 'solid-js/web';
import App from './App';
import type { Route } from './shared/pages';

export { pages } from './shared/pages';
export function renderPage(path: Route) {
  return { html: renderToString(() => <App path={path} />), hydration: generateHydrationScript() };
}
