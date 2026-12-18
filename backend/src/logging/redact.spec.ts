import { describe, expect, it } from 'vitest';
import { REDACTED, redact, redactLogLine, redactText } from './redact.js';

describe('redact', () => {
  it('hides sensitive fields at any depth, however they are spelled', () => {
    expect(
      redact({
        accountId: 'acc-1',
        date_of_birth: '1986-03-14',
        nested: [{ fullName: 'Lakshmi Rao', Mobile: 9000000001, reportId: 'RPT-1001' }],
        report: { results: [{ name: 'HbA1c', value: '6.9' }] },
      }),
    ).toEqual({
      accountId: 'acc-1',
      date_of_birth: REDACTED,
      nested: [{ fullName: REDACTED, Mobile: REDACTED, reportId: 'RPT-1001' }],
      report: REDACTED,
    });
  });

  it('hides a code that looks like an OTP but keeps error codes', () => {
    expect(redact({ code: '482913' })).toEqual({ code: REDACTED });
    expect(redact({ code: 'P2002' })).toEqual({ code: 'P2002' });
  });

  it.each([
    '+919000000001',
    '919000000001',
    '9000000001',
    '+91 90000 00001',
    '90000-00001',
    '%2B919000000001',
    'lakshmi.rao@example.com',
    'MRN-100001',
    'Bearer abc.def-123',
    'eyJhbGciOi.eyJzdWIiOi.c2lnbmF0dXJl',
  ])('hides %s inside text', (value) => {
    expect(redactText(`failed for ${value}, retrying`)).toBe(`failed for ${REDACTED}, retrying`);
  });

  it.each([
    '0192f3a4-5b6c-7d8e-9876-987654321012',
    '2026-12-18T10:30:00.000Z',
    '1797588600000',
    'BILL-8002',
    'amount 175000',
  ])('keeps %s', (value) => {
    expect(redactText(value)).toBe(value);
  });

  it('drops a line it cannot read', () => {
    const line = redactLogLine('call +919000000001\n');

    expect(line).not.toContain('9000000001');
    expect(JSON.parse(line)).toMatchObject({ msg: 'Log line dropped: not JSON' });
  });
});
