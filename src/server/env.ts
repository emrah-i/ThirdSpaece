import config from '../../wrangler.json';

export interface Env {
  /** Set only for staging and local runs. Without it, the Worker runs as production. */
  ENVIRONMENT?: 'staging';
  RATE_LIMITER?: RateLimit;
  /** Looser, because everyone at a venue can share one address. */
  DOOR_LIMITER?: RateLimit;
  RESEND_API_KEY?: string;
  LUMA_API_KEY?: string;
  MAILCHIMP_API_KEY?: string;
  MAILCHIMP_AUDIENCE_ID?: string;
  POST_FOR_ME_API_KEY?: string;
  /** Where Post for Me stores uploads, such as https://storage.example.com. Browsers send files straight there. */
  POST_FOR_ME_UPLOAD_ORIGIN?: string;
  TURNSTILE_SECRET_KEY?: string;
  CONFIRMATION_KEY?: string;
  SUPABASE_URL: string;
  SUPABASE_PUBLISHABLE_KEY: string;
}

export interface WorkerEnv extends Env {
  ASSETS: Fetcher;
}

/**
 * Development holds copies of production's events, and Luma, Mailchimp, Resend and Post for Me have no separate test side.
 * So whoever uses the development database never gets their keys, even if one was added by mistake.
 */
export function withoutLiveServices<T extends Env>(env: T): T {
  if (env.SUPABASE_URL !== config.env.staging.vars.SUPABASE_URL) return env;
  return { ...env, LUMA_API_KEY: undefined, MAILCHIMP_API_KEY: undefined, RESEND_API_KEY: undefined, POST_FOR_ME_API_KEY: undefined };
}
