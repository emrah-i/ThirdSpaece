export interface Env {
  /** Set only for staging and local runs. Without it, the Worker runs as production. */
  ENVIRONMENT?: 'staging';
  RATE_LIMITER?: RateLimit;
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
