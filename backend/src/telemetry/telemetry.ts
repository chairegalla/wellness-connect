import { register } from 'node:module';
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-http';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { HttpInstrumentation } from '@opentelemetry/instrumentation-http';
import { PeriodicExportingMetricReader } from '@opentelemetry/sdk-metrics';
import { NodeSDK } from '@opentelemetry/sdk-node';
import { RedactingSpanExporter } from './redacting-span-exporter.js';

let sdk: NodeSDK | undefined;

/**
 * Starts sending traces and metrics to the collector at OTEL_EXPORTER_OTLP_ENDPOINT. With no
 * endpoint set, as in local development, nothing is collected. Call it before NestJS is imported,
 * because the HTTP instrumentation can only see modules loaded after it.
 */
export function startTelemetry(): void {
  if (!process.env.OTEL_EXPORTER_OTLP_ENDPOINT || sdk) return;
  register('@opentelemetry/instrumentation/hook.mjs', import.meta.url);
  sdk = new NodeSDK({
    serviceName: process.env.OTEL_SERVICE_NAME || 'wellness-backend',
    traceExporter: new RedactingSpanExporter(new OTLPTraceExporter()),
    metricReaders: [new PeriodicExportingMetricReader({ exporter: new OTLPMetricExporter() })],
    logRecordProcessors: [],
    instrumentations: [
      new HttpInstrumentation({
        ignoreIncomingRequestHook: (request) => request.url === '/health',
      }),
    ],
  });
  sdk.start();
}

/** Sends whatever is still waiting. A collector that is down must not block shutdown. */
export async function stopTelemetry(): Promise<void> {
  await sdk?.shutdown().catch(() => undefined);
  sdk = undefined;
}
