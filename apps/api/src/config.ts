import { z } from 'zod';
import { RATE_LIMITS } from '@event-pass/schema/constants';

const csv = (value: string | undefined) =>
  (value ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  HOST: z.string().default('0.0.0.0'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  APP_ORIGIN: z.string().url().default('http://localhost:8081'),
  CORS_ORIGINS: z.string().optional(),
  APP_VERSION: z.string().optional(),
  IOS_TEAM_ID: z.string().default('TEAMID0000'),
  IOS_BUNDLE_ID: z.string().default('com.example.eventpass'),
  ANDROID_PACKAGE: z.string().default('com.example.eventpass'),
  ANDROID_SHA256_FINGERPRINTS: z.string().optional(),
  RATE_CODE_PER_IP_PER_MIN: z.coerce.number().int().positive().default(RATE_LIMITS.codeResolvePerIpPerMinute),
  RATE_CODE_GLOBAL_PER_MIN: z.coerce.number().int().positive().default(RATE_LIMITS.codeResolveGlobalPerMinute),
  RATE_SCAN_PER_SESSION_PER_SEC: z.coerce.number().int().positive().default(RATE_LIMITS.scanPerSessionPerSecond),
  RATE_REGISTRATION_PER_TOKEN_PER_MIN: z.coerce.number().int().positive().default(RATE_LIMITS.registrationPerTokenPerMinute),
  /** First admin for the portal, created on start only while no admin exists. Never commit real values. */
  ADMIN_EMAIL: z.string().email().optional(),
  ADMIN_INITIAL_PASSWORD: z.string().min(12, 'ADMIN_INITIAL_PASSWORD needs at least 12 characters').optional(),
  TRUST_PROXY: z
    .string()
    .optional()
    .transform((v) => v === 'true' || v === '1'),
  /** Header the hosting proxy always sets itself with the connecting address (Render: cf-connecting-ip). */
  CLIENT_IP_HEADER: z.string().optional().transform((v) => v?.trim().toLowerCase() || null),
});

export interface Config {
  env: 'development' | 'test' | 'production';
  port: number;
  host: string;
  databaseUrl: string;
  logLevel: string;
  appOrigin: string;
  corsOrigins: string[];
  version: string;
  trustProxy: boolean;
  clientIpHeader: string | null;
  bootstrapAdmin: { email?: string; password?: string };
  rateLimits: {
    codeResolvePerIpPerMinute: number;
    codeResolveGlobalPerMinute: number;
    registrationPerTokenPerMinute: number;
    scanPerSessionPerSecond: number;
  };
  links: {
    iosAppId: string;
    androidPackage: string;
    androidFingerprints: string[];
  };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment: ${issues}`);
  }
  const e = parsed.data;
  return {
    env: e.NODE_ENV,
    port: e.PORT,
    host: e.HOST,
    databaseUrl: e.DATABASE_URL,
    logLevel: e.LOG_LEVEL,
    appOrigin: e.APP_ORIGIN.replace(/\/$/, ''),
    corsOrigins: csv(e.CORS_ORIGINS),
    version: e.APP_VERSION ?? process.env.npm_package_version ?? '0.0.0-dev',
    trustProxy: e.TRUST_PROXY,
    clientIpHeader: e.CLIENT_IP_HEADER,
    bootstrapAdmin: { email: e.ADMIN_EMAIL, password: e.ADMIN_INITIAL_PASSWORD },
    rateLimits: {
      codeResolvePerIpPerMinute: e.RATE_CODE_PER_IP_PER_MIN,
      codeResolveGlobalPerMinute: e.RATE_CODE_GLOBAL_PER_MIN,
      registrationPerTokenPerMinute: e.RATE_REGISTRATION_PER_TOKEN_PER_MIN,
      scanPerSessionPerSecond: e.RATE_SCAN_PER_SESSION_PER_SEC,
    },
    links: {
      iosAppId: `${e.IOS_TEAM_ID}.${e.IOS_BUNDLE_ID}`,
      androidPackage: e.ANDROID_PACKAGE,
      androidFingerprints: csv(e.ANDROID_SHA256_FINGERPRINTS),
    },
  };
}
