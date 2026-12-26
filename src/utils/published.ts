/** True in the built site, which has no server behind it to save the design to. */
export const PUBLISHED = import.meta.env.PROD;

/** Address of a file in `public`, wherever the site is hosted. */
export const publicFile = (path: string) => import.meta.env.BASE_URL + path.replace(/^\//, '');
