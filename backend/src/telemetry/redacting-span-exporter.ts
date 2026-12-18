import type { Attributes } from '@opentelemetry/api';
import type { ReadableSpan, SpanExporter } from '@opentelemetry/sdk-trace';
import { redact, redactText } from '../logging/redact.js';

/** Patients' IP addresses and everything after the `?` in a URL are never sent. */
const DROPPED_ATTRIBUTES = new Set(['client.address', 'network.peer.address', 'url.query']);

function cleanAttributes(attributes: Attributes = {}): Attributes {
  const kept = Object.entries(attributes)
    .filter(([key]) => !DROPPED_ATTRIBUTES.has(key))
    .map(([key, value]) => [
      key,
      key.startsWith('url.') && typeof value === 'string' ? value.split('?')[0] : value,
    ]);
  return redact(Object.fromEntries(kept)) as Attributes;
}

function cleanSpan(span: ReadableSpan): ReadableSpan {
  return {
    name: redactText(span.name),
    kind: span.kind,
    spanContext: () => span.spanContext(),
    parentSpanContext: span.parentSpanContext,
    startTime: span.startTime,
    endTime: span.endTime,
    status: {
      code: span.status.code,
      message: span.status.message && redactText(span.status.message),
    },
    attributes: cleanAttributes(span.attributes),
    links: span.links.map((link) => ({ ...link, attributes: cleanAttributes(link.attributes) })),
    events: span.events.map((event) => ({
      ...event,
      attributes: cleanAttributes(event.attributes),
    })),
    duration: span.duration,
    ended: span.ended,
    resource: span.resource,
    instrumentationScope: span.instrumentationScope,
    droppedAttributesCount: span.droppedAttributesCount,
    droppedEventsCount: span.droppedEventsCount,
    droppedLinksCount: span.droppedLinksCount,
  };
}

/** Removes personal and health data from every span, with the same rules as the logs. */
export class RedactingSpanExporter implements SpanExporter {
  constructor(private readonly target: SpanExporter) {}

  export(...[spans, done]: Parameters<SpanExporter['export']>): void {
    this.target.export(spans.map(cleanSpan), done);
  }

  forceFlush(): Promise<void> {
    return this.target.forceFlush?.() ?? Promise.resolve();
  }

  shutdown(): Promise<void> {
    return this.target.shutdown();
  }
}
