// This file configures the initialization of Sentry on the client (browser).
// Next.js will automatically load this when using the App Router via the
// `instrumentation-client.ts` file convention.
// https://docs.sentry.io/platforms/javascript/guides/nextjs/

import * as Sentry from '@sentry/nextjs';
import { createBeforeSend, getSentryEnvironment, CLIENT_IGNORE_ERRORS } from '@/lib/monitoring/sentry-filters';

// Validate DSN is configured
const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;

if (!dsn) {
  console.warn('Sentry DSN not configured, error tracking disabled');
  // Early exit - don't initialize Sentry if DSN is missing
} else {
  // Parse sample rate from environment variable or use defaults
  const getSampleRate = (): number => {
    if (process.env.SENTRY_TRACES_SAMPLE_RATE) {
      const rate = parseFloat(process.env.SENTRY_TRACES_SAMPLE_RATE);
      return isNaN(rate) ? (process.env.NODE_ENV === 'production' ? 0.1 : 1.0) : rate;
    }
    return process.env.NODE_ENV === 'production' ? 0.1 : 1.0;
  };

  Sentry.init({
    dsn,

    // Environment name (NODE_ENV is always "production" in deployed builds;
    // use the shared resolver so dev deploys don't report as production)
    environment: getSentryEnvironment(),

    // Release name, e.g. "ready-set@2.16.2+75b7fce": package version plus the
    // short commit of the image. Inlined at build time by next.config.js
    // (`env.APP_RELEASE`), so the browser and the server report the same value.
    release: process.env.APP_RELEASE,

    // Adjust this value in production, or use tracesSampler for greater control
    // Configurable via SENTRY_TRACES_SAMPLE_RATE environment variable
    // Default: 0.1 (10%) in production, 1.0 (100%) in development
    tracesSampleRate: getSampleRate(),

    // Setting this option to true will print useful information to the console while you're setting up Sentry.
    debug: false,

    // Session Replay configuration
    replaysOnErrorSampleRate: 1.0, // Capture 100% of sessions where an error occurred
    replaysSessionSampleRate: 0.1, // Capture 10% of all sessions for replay

    // Enable session replay
    integrations: [
      Sentry.replayIntegration({
        // Mask all text content for privacy
        maskAllText: true,
        // Block all media elements (images, videos, audio)
        blockAllMedia: true,
      }),
      Sentry.browserTracingIntegration(),
    ],

    // Filter out known non-critical errors using shared filtering logic
    beforeSend: createBeforeSend({
      includeClientFilters: true,
    }),

    // Ignore specific errors using shared error list
    ignoreErrors: CLIENT_IGNORE_ERRORS,
  });
}

// Required by Sentry to instrument client-side navigations in Next.js App Router.
// This hooks into router transitions so navigation performance and errors
// can be correlated with route changes.
export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;



