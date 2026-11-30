/**
 * Development on a phone: "localhost" would be the phone itself. When the configured API host is
 * localhost, use the PC's address that the app was loaded from (Metro's hostUri, e.g.
 * "192.168.1.34:8082") and keep the API port. Only in dev builds and never on the web; release
 * builds always use EXPO_PUBLIC_API_URL as configured.
 */
export function resolveApiUrl(configured: string, opts: { dev: boolean; os: string; hostUri?: string | null }): string {
  if (!opts.dev || opts.os === 'web' || !opts.hostUri) return configured;
  let url: URL;
  try {
    url = new URL(configured);
  } catch {
    return configured;
  }
  if (url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') return configured;
  const devHost = opts.hostUri.split('/')[0]!.replace(/:\d+$/, '');
  if (!devHost || devHost === 'localhost' || devHost === '127.0.0.1') return configured;
  url.hostname = devHost;
  return url.toString().replace(/\/$/, '');
}
