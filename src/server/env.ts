export interface Env {
  ENVIRONMENT: 'staging' | 'production';
  RATE_LIMITER?: RateLimit;
  EMAIL_FROM?: string;
  LEAD_EMAIL?: string;
  RESEND_API_KEY?: string;
  RESEND_SEGMENT_ID?: string;
  TURNSTILE_SECRET_KEY?: string;
  CONFIRMATION_KEY?: string;
  SUPABASE_URL: string;
  SUPABASE_PUBLISHABLE_KEY: string;
}

export interface WorkerEnv extends Env {
  ASSETS: Fetcher;
}
