import { SpanStatusCode, metrics, trace } from '@opentelemetry/api';
import {
  AggregationTemporality,
  InMemoryMetricExporter,
  PeriodicExportingMetricReader,
} from '@opentelemetry/sdk-metrics';
import { NodeSDK } from '@opentelemetry/sdk-node';
import { InMemorySpanExporter, SimpleSpanProcessor } from '@opentelemetry/sdk-trace';
import { Test, type TestingModule } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { IntegrationsModule } from '../integrations/integrations.module.js';
import { HisPatientPort } from '../integrations/ports/his-patient.port.js';
import { PaymentGateway } from '../integrations/ports/payment-gateway.port.js';
import { PortError } from '../integrations/ports/common.js';
import { SchedulingPort } from '../integrations/ports/scheduling.port.js';
import { RedactingSpanExporter } from './redacting-span-exporter.js';
import { tracePort } from './trace-port.js';

const spans = new InMemorySpanExporter();
const metricExporter = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);
const reader = new PeriodicExportingMetricReader({ exporter: metricExporter });
const sdk = new NodeSDK({
  autoDetectResources: false,
  spanProcessors: [new SimpleSpanProcessor({ exporter: new RedactingSpanExporter(spans) })],
  metricReaders: [reader],
  logRecordProcessors: [],
});
let moduleRef: TestingModule;

beforeAll(async () => {
  sdk.start();
  moduleRef = await Test.createTestingModule({
    imports: [IntegrationsModule.forRoot({})],
  }).compile();
});

beforeEach(() => spans.reset());

afterAll(async () => {
  await moduleRef.close();
  await sdk.shutdown();
  trace.disable();
  metrics.disable();
});

/** Everything recorded so far, as text, to search for values that must not be there. */
function recorded(): string {
  return JSON.stringify(
    spans.getFinishedSpans().map(({ name, attributes, events, status }) => ({
      name,
      attributes,
      events,
      status,
    })),
  );
}

describe('port calls', () => {
  it('get one span each, without arguments or results', async () => {
    const patients = await moduleRef
      .get(HisPatientPort)
      .findByMobileAndDateOfBirth('+919000000001', '1986-03-14');

    expect(patients).toHaveLength(1);
    expect(spans.getFinishedSpans()).toHaveLength(1);
    expect(spans.getFinishedSpans()[0]).toMatchObject({
      name: 'hisPatient.findByMobileAndDateOfBirth',
      attributes: {
        'wellness.port': 'hisPatient',
        'wellness.port.method': 'findByMobileAndDateOfBirth',
        'wellness.adapter': 'mock',
        'wellness.outcome': 'ok',
      },
    });
    for (const secret of ['9000000001', '1986-03-14', 'Lakshmi', 'MRN-100001']) {
      expect(recorded()).not.toContain(secret);
    }
  });

  it('record an expected refusal by its code, not as a fault', async () => {
    const call = moduleRef.get(SchedulingPort).holdSlot('SL-MISSING', 'MRN-100001');

    await expect(call).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const [span] = spans.getFinishedSpans();
    expect(span?.attributes['wellness.outcome']).toBe('NOT_FOUND');
    expect(span?.status.code).toBe(SpanStatusCode.UNSET);
    expect(recorded()).not.toContain('MRN-100001');
  });

  it.each([
    ['UNAVAILABLE', new PortError('UNAVAILABLE', 'HIS timed out for Lakshmi Rao')],
    ['UNEXPECTED', new TypeError('bad reply for Lakshmi Rao')],
  ])('mark %s as a fault, without the message', async (outcome, error) => {
    const adapter = tracePort('records', 'test', { read: () => Promise.reject(error) });

    await expect(adapter.read()).rejects.toBe(error);
    const [span] = spans.getFinishedSpans();
    expect(span?.attributes['wellness.outcome']).toBe(outcome);
    expect(span?.status).toMatchObject({ code: SpanStatusCode.ERROR });
    expect(recorded()).not.toContain('Lakshmi');
  });

  it('work for methods that do not return a promise', () => {
    expect(moduleRef.get(PaymentGateway).verifyWebhookSignature('{}', 'bad')).toBe(false);
    expect(spans.getFinishedSpans()[0]?.name).toBe('paymentGateway.verifyWebhookSignature');
  });

  it('are timed per port, method and outcome', async () => {
    await moduleRef.get(SchedulingPort).listBranches();
    await reader.forceFlush();

    const points = metricExporter
      .getMetrics()
      .flatMap((resource) => resource.scopeMetrics)
      .flatMap((scope) => scope.metrics)
      .filter((metric) => metric.descriptor.name === 'wellness.port.call.duration')
      .flatMap((metric) => metric.dataPoints.map((point) => point.attributes));
    expect(points).toContainEqual({
      'wellness.port': 'scheduling',
      'wellness.port.method': 'listBranches',
      'wellness.adapter': 'mock',
      'wellness.outcome': 'ok',
    });
  });

  it('run lifecycle hooks on the adapter once, not again through the wrapper', () => {
    const adapter = { onModuleDestroy: vi.fn() };

    expect(tracePort('records', 'test', adapter).onModuleDestroy).toBeUndefined();
  });
});

describe('RedactingSpanExporter', () => {
  it('removes query strings, addresses and personal data from any span', () => {
    trace
      .getTracer('test')
      .startSpan('GET /patients/MRN-100001', {
        attributes: {
          'url.path': '/patients/MRN-100001',
          'url.query': 'name=Lakshmi',
          'url.full': 'https://his.example/p?name=Lakshmi',
          'client.address': '203.0.113.7',
          'http.response.status_code': 200,
        },
      })
      .addEvent('exception', { 'exception.message': 'no reply for +919000000001' })
      .setStatus({ code: SpanStatusCode.ERROR, message: 'failed for a@example.com' })
      .end();

    for (const secret of ['MRN-100001', 'Lakshmi', '203.0.113.7', '9000000001', 'a@example']) {
      expect(recorded()).not.toContain(secret);
    }
    expect(spans.getFinishedSpans()[0]?.attributes).toEqual({
      'url.path': '/patients/[redacted]',
      'url.full': 'https://his.example/p',
      'http.response.status_code': 200,
    });
  });
});
