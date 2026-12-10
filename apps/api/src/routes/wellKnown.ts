import type { FastifyInstance } from 'fastify';
import type { Config } from '../config.js';

/**
 * Universal Links (iOS) and App Links (Android) association files (briefing 4.8).
 * Served from the app domain (Caddy routes /.well-known/* here), JSON, never redirected.
 * /t/* is deliberately NOT associated: a QR scanned with a normal camera opens the harmless web page.
 */
export function appleAppSiteAssociation(config: Config) {
  return {
    applinks: {
      details: [
        {
          appIDs: [config.links.iosAppId],
          components: [
            { '/': '/i/*', comment: 'personal invitation link' },
            { '/': '/code', comment: 'code entry' },
            { '/': '/staff', comment: 'team area (team QR code on the door sheet)' },
          ],
        },
      ],
    },
  };
}

export function assetLinks(config: Config) {
  return [
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: config.links.androidPackage,
        sha256_cert_fingerprints: config.links.androidFingerprints,
      },
    },
  ];
}

export async function wellKnownRoutes(app: FastifyInstance): Promise<void> {
  const aasa = JSON.stringify(appleAppSiteAssociation(app.config));
  const links = JSON.stringify(assetLinks(app.config));

  app.get('/.well-known/apple-app-site-association', async (_req, reply) => {
    reply.header('Content-Type', 'application/json').header('Cache-Control', 'public, max-age=3600');
    return reply.send(aasa);
  });

  app.get('/.well-known/assetlinks.json', async (_req, reply) => {
    reply.header('Content-Type', 'application/json').header('Cache-Control', 'public, max-age=3600');
    return reply.send(links);
  });
}
