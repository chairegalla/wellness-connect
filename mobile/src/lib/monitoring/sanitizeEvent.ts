import type {
  Breadcrumb,
  ErrorEvent,
  Event,
  StackFrame,
  TransactionEvent,
} from '@sentry/react-native';

const REDACTED = '[redacted]';

// Keep in step with backend/src/logging/redact.ts.
const SENSITIVE_PATTERNS: RegExp[] = [
  /\bBearer\s+[^\s"',]+/gi,
  /\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, // JSON web tokens
  /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, // Email addresses
  /(?:\+|%2B)\d{10,15}(?!\d)/gi, // International phone numbers
  /(?<![\w-])(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}(?!\w)/g, // Indian mobile numbers
  /\bMRN-[\w-]+/gi, // Hospital patient IDs
  /"[^"]*"|'[^']*'|`[^`]*`/g, // Quoted text, which error messages use for the data they failed on
];

/**
 * Errors raised by the JavaScript engine or by our API client, whose messages describe the code.
 * Any other message is dropped, because it may repeat patient data that no pattern can recognise.
 */
const ERRORS_WITH_SAFE_MESSAGES = new Set([
  'TypeError',
  'ReferenceError',
  'RangeError',
  'ApiError',
]);

/** Span types whose description is a screen or component name. Others can contain URLs. */
const SAFE_SPAN_OPS = /^(ui|navigation|app)\b/;

function redactText(text: string): string {
  return SENSITIVE_PATTERNS.reduce((result, pattern) => result.replace(pattern, REDACTED), text);
}

/** A route with its parameters removed: `/records/RPT-1001?x=1` becomes `/records/:id`. */
function cleanRoute(route: string): string {
  return (route.split('?')[0] ?? '')
    .split('/')
    .map((part) => (/\d/.test(part) ? ':id' : redactText(part)))
    .join('/');
}

function pick<T extends object, const K extends keyof T>(
  source: T | undefined,
  keys: readonly K[],
): Pick<T, K> {
  const result = {} as Pick<T, K>;
  for (const key of keys) if (source?.[key] !== undefined) result[key] = source[key];
  return result;
}

function cleanFrame(frame: StackFrame): StackFrame {
  return pick(frame, [
    ...(['filename', 'function', 'module', 'lineno', 'colno', 'in_app'] as const),
    ...(['abs_path', 'platform', 'instruction_addr', 'addr_mode', 'debug_id'] as const),
  ]);
}

function cleanCommon(event: Event): Event {
  const { contexts } = event;
  return {
    ...pick(event, ['event_id', 'timestamp', 'start_timestamp', 'platform', 'level', 'sdk']),
    ...pick(event, ['release', 'dist', 'environment', 'debug_meta']),
    ...(event.transaction ? { transaction: cleanRoute(event.transaction) } : {}),
    contexts: {
      // The device's own name is often its owner's name, so only its model is kept.
      device: pick(contexts?.device, ['model', 'manufacturer', 'brand', 'family', 'simulator']),
      os: pick(contexts?.os, ['name', 'version']),
      app: pick(contexts?.app, ['app_version', 'app_build', 'app_identifier']),
      ...(contexts?.trace
        ? { trace: pick(contexts.trace, ['trace_id', 'span_id', 'parent_span_id', 'op', 'status']) }
        : {}),
    },
  };
}

/**
 * Builds a new crash report from fields known to be safe, instead of removing unsafe ones. So
 * anything added to reports later, by us or by a Sentry update, is left out until it is listed here.
 */
export function sanitizeErrorEvent(event: ErrorEvent): ErrorEvent {
  return {
    ...cleanCommon(event),
    type: undefined,
    breadcrumbs: event.breadcrumbs?.flatMap((breadcrumb) => sanitizeBreadcrumb(breadcrumb) ?? []),
    exception: {
      values: event.exception?.values?.map((exception) => ({
        type: exception.type,
        value: ERRORS_WITH_SAFE_MESSAGES.has(exception.type ?? '')
          ? redactText(exception.value ?? '')
          : REDACTED,
        mechanism: exception.mechanism && pick(exception.mechanism, ['type', 'handled']),
        stacktrace: { frames: exception.stacktrace?.frames?.map(cleanFrame) },
      })),
    },
  } as ErrorEvent;
}

/** The same for performance reports: timings and screen names only. */
export function sanitizeTransaction(event: TransactionEvent): TransactionEvent {
  return {
    ...cleanCommon(event),
    type: 'transaction',
    transaction_info: event.transaction_info,
    measurements: event.measurements,
    spans: event.spans?.map((span) => ({
      ...pick(span, ['span_id', 'parent_span_id', 'trace_id', 'op', 'status', 'origin']),
      ...pick(span, ['start_timestamp', 'timestamp']),
      ...(SAFE_SPAN_OPS.test(span.op ?? '') && span.description
        ? { description: cleanRoute(span.description) }
        : {}),
      data: {},
    })),
  } as TransactionEvent;
}

/**
 * Keeps only which screen was opened and when. Native crashes are sent by the phone's own code and
 * never reach `sanitizeErrorEvent`, so anything unsafe must be stopped here, as it is recorded.
 */
export function sanitizeBreadcrumb(breadcrumb: Breadcrumb): Breadcrumb | null {
  if (breadcrumb.category !== 'navigation') return null;
  const clean: Breadcrumb = { ...pick(breadcrumb, ['category', 'type', 'level', 'timestamp']) };
  const { from, to } = breadcrumb.data ?? {};
  clean.data = {
    ...(typeof from === 'string' ? { from: cleanRoute(from) } : {}),
    ...(typeof to === 'string' ? { to: cleanRoute(to) } : {}),
  };
  return clean;
}
