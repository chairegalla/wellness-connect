import * as Sentry from '@sentry/react-native';
import { sanitizeBreadcrumb, sanitizeErrorEvent, sanitizeTransaction } from './sanitizeEvent';

const TRACES_SAMPLE_RATE = 0.1;

export function monitoringOptions(dsn: string): Sentry.ReactNativeOptions {
  return {
    dsn,
    environment: process.env.EXPO_PUBLIC_APP_ENV ?? 'local',
    tracesSampleRate: TRACES_SAMPLE_RATE,
    beforeSend: sanitizeErrorEvent,
    beforeSendTransaction: sanitizeTransaction,
    beforeBreadcrumb: sanitizeBreadcrumb,
    // Stated even where they match the defaults: each of these could send what is on the screen.
    sendDefaultPii: false,
    attachScreenshot: false,
    attachViewHierarchy: false,
    enableCaptureFailedRequests: false,
    enableUserInteractionTracing: false,
    enableLogs: false,
    // Our API gets no tracing headers until the backend is set up to read them.
    tracePropagationTargets: [],
  };
}

/** Starts crash reporting. Without EXPO_PUBLIC_SENTRY_DSN, as in local development, it is off. */
export function startMonitoring(dsn = process.env.EXPO_PUBLIC_SENTRY_DSN): void {
  if (dsn) Sentry.init(monitoringOptions(dsn));
}
