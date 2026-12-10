import NotFound from './+not-found';

/**
 * Replaces Expo Router's built-in /_sitemap page (a list of all routes, meant for development).
 * The plugin option `sitemap: false` alone did not remove it from the client bundle in SDK 58,
 * so this route takes its place and shows the normal not-found page.
 */
export default NotFound;
