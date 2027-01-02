/** The site and portal on a local or preview build, which use the development database. Never part of the live site. */
const development = import.meta.env.DEV || import.meta.env.MODE === 'local-preview' || import.meta.env.VITE_DATABASE === 'development';

/** Marks the logo, so a development page is never mistaken for the live one. */
export const DevLabel = () => development ? <span class="dev-label">dev</span> : null;
