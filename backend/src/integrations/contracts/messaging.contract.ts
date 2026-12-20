import { beforeEach, describe, expect, it } from 'vitest';
import { otpText, type OtpSender } from '../ports/otp.port.js';
import type { PushSender } from '../ports/push.port.js';
import type { SmsSender } from '../ports/sms.port.js';
import type { Setup } from './helpers.js';

export interface OtpContractSetup {
  adapter: OtpSender;
  /** A number that can receive test SMS. */
  mobile: string;
}

export function describeOtpContract(label: string, setup: Setup<OtpContractSetup>): void {
  describe(`OtpSender contract: ${label}`, () => {
    let ctx: OtpContractSetup;
    beforeEach(async () => {
      ctx = await setup();
    });

    it('sends a code and returns a message ID', async () => {
      const result = await ctx.adapter.send({
        mobile: ctx.mobile,
        code: '482913',
        purpose: 'sign-in',
        text: otpText('sign-in', '482913'),
      });

      expect(result.messageId).toBeTruthy();
    });
  });
}

export interface SmsContractSetup {
  adapter: SmsSender;
  /** A number that can receive test SMS. */
  mobile: string;
}

export function describeSmsContract(label: string, setup: Setup<SmsContractSetup>): void {
  describe(`SmsSender contract: ${label}`, () => {
    it.each(['refund-started', 'refund-delayed'] as const)('sends %s', async (template) => {
      const { adapter, mobile } = await setup();

      const result = await adapter.send({ mobile, template, values: { amount: '800.00' } });

      expect(result.messageId).toBeTruthy();
    });

    it.each(['appointment-cancelled', 'appointment-moved'] as const)(
      'sends %s',
      async (template) => {
        const { adapter, mobile } = await setup();
        const values = { doctor: 'Dr. Ananya Rao', time: 'Mon, 21 Dec, 9:30 am' };

        const result = await adapter.send({ mobile, template, values });

        expect(result.messageId).toBeTruthy();
      },
    );

    it('sends manage-own-records', async () => {
      const { adapter, mobile } = await setup();

      const result = await adapter.send({ mobile, template: 'manage-own-records', values: {} });

      expect(result.messageId).toBeTruthy();
    });
  });
}

export interface PushContractSetup {
  adapter: PushSender;
  validToken: string;
  /** A token the push service reports as no longer registered. */
  invalidToken: string;
}

export function describePushContract(label: string, setup: Setup<PushContractSetup>): void {
  describe(`PushSender contract: ${label}`, () => {
    let ctx: PushContractSetup;
    beforeEach(async () => {
      ctx = await setup();
    });

    it('returns one result per message, in order, flagging invalid tokens', async () => {
      const message = {
        title: 'Report ready',
        body: 'A new report is ready to view.',
        data: { screen: 'records' },
      };
      const results = await ctx.adapter.send([
        { ...message, deviceToken: ctx.validToken },
        { ...message, deviceToken: ctx.invalidToken },
      ]);

      expect(results).toEqual([
        { deviceToken: ctx.validToken, status: 'sent' },
        { deviceToken: ctx.invalidToken, status: 'invalid-token' },
      ]);
    });

    it('accepts an empty batch', async () => {
      await expect(ctx.adapter.send([])).resolves.toEqual([]);
    });
  });
}
