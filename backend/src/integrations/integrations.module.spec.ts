import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { PORT_REGISTRY, type PortName } from './adapter-registry.js';
import { selectAdapters } from './adapter-selection.js';
import { IntegrationsModule } from './integrations.module.js';
import { MockPaymentGatewayAdapter } from './mock/mock-payment-gateway.adapter.js';
import { PaymentGateway } from './ports/payment-gateway.port.js';

const ALL_PORTS = Object.keys(PORT_REGISTRY) as PortName[];

describe('adapter selection', () => {
  it('covers every port', () => {
    expect(ALL_PORTS).toEqual([
      'hisPatient',
      'scheduling',
      'records',
      'billing',
      'pharmacy',
      'insurance',
      'paymentGateway',
      'video',
      'otp',
      'sms',
      'push',
      'fileStorage',
      'auditArchive',
      'malwareScanner',
    ]);
  });

  it('chooses the mock adapter for every port when nothing is configured', () => {
    const selections = selectAdapters({});

    expect(selections.map((selection) => selection.port)).toEqual(ALL_PORTS);
    for (const selection of selections) {
      expect(selection.adapterName).toBe('mock');
      expect(selection.adapter).toBe(PORT_REGISTRY[selection.port].adapters.mock);
    }
  });

  it('treats an empty setting as the default', () => {
    const [selection] = selectAdapters({ HIS_PATIENT_ADAPTER: '  ' });

    expect(selection?.adapterName).toBe('mock');
  });

  it('accepts an adapter name in any case', () => {
    const selections = selectAdapters({ PAYMENT_GATEWAY_ADAPTER: ' Mock ' });

    expect(selections.find((s) => s.port === 'paymentGateway')?.adapterName).toBe('mock');
  });

  it('refuses to start when an adapter name is unknown, listing every problem', () => {
    expect(() =>
      selectAdapters({ SCHEDULING_ADAPTER: 'fhir', PAYMENT_GATEWAY_ADAPTER: 'razorpay' }),
    ).toThrow(
      'Integration adapters are not set up: SCHEDULING_ADAPTER="fhir" (available: mock); ' +
        'PAYMENT_GATEWAY_ADAPTER="razorpay" (available: mock)',
    );
  });
});

describe('adapters in production', () => {
  it('may not be mocks, whether chosen or left out', () => {
    const chosen = { APP_ENV: 'production', MALWARE_SCANNER_ADAPTER: 'clamav' };

    expect(() => selectAdapters(chosen)).toThrow('OTP_ADAPTER is a mock');
    expect(() => selectAdapters(chosen)).not.toThrow('MALWARE_SCANNER_ADAPTER');
  });
});

describe('IntegrationsModule', () => {
  it('injects a mock adapter for every port by default', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [IntegrationsModule.forRoot({})],
    }).compile();

    for (const name of ALL_PORTS) {
      const { port, adapters } = PORT_REGISTRY[name];
      expect(moduleRef.get(port)).toBeInstanceOf(adapters.mock);
    }
    await moduleRef.close();
  });

  it('gives every consumer the same adapter instance', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [IntegrationsModule.forRoot({})],
    }).compile();

    const gateway = moduleRef.get(PaymentGateway);
    expect(gateway).toBeInstanceOf(MockPaymentGatewayAdapter);
    expect(moduleRef.get(PaymentGateway)).toBe(gateway);
    await moduleRef.close();
  });
});
