export interface Env {
  ENVIRONMENT: 'staging' | 'production';
  ASSETS: Fetcher;
  RATE_LIMITER?: RateLimit;
  EMAIL_FROM?: string;
  LEAD_EMAIL?: string;
  RESEND_API_KEY?: string;
  RESEND_SEGMENT_ID?: string;
  TURNSTILE_SECRET_KEY?: string;
  CONFIRMATION_KEY?: string;
  LUMA_ICAL_URL?: string;
}
