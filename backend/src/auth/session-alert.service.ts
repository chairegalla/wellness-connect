import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma, Session } from '../generated/prisma/client.js';
import { SmsSender } from '../integrations/ports/sms.port.js';
import {
  NotificationService,
  type NewNotification,
} from '../notifications/notification.service.js';

export const SESSION_ALERT_QUEUE = 'session-alerts';

export type SessionAlert = 'new-device' | 'signed-out-everywhere';

/** The operators allow 30 characters for each value in an SMS. */
const SMS_VALUE_LENGTH = 30;

/** Tells patients by SMS, push and in the inbox when something happens to their sign-ins. */
@Injectable()
export class SessionAlertService {
  private readonly logger = new Logger(SessionAlertService.name);

  constructor(
    @InjectQueue(SESSION_ALERT_QUEUE) private readonly queue: Queue,
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationService,
    private readonly sms: SmsSender,
  ) {}

  /** Adds the message to the inbox, in the transaction of what it tells about. */
  async addToInbox(alert: SessionAlert, session: Session, tx: Prisma.TransactionClient) {
    await this.notifications.addToInbox(messageOf(alert, session), tx);
  }

  /** Sends the push and the SMS in the background. Call it after the transaction. */
  async announce(alert: SessionAlert, sessionId: string): Promise<void> {
    try {
      await this.queue.add(alert, { sessionId });
    } catch (error) {
      // The patient is signed in, and has the message in the inbox.
      this.logger.error({ err: error, sessionId }, 'Session alert not sent');
    }
  }

  /** The SMS comes last, because it is repeated when it fails, and the push is not. */
  async send(alert: SessionAlert, sessionId: string, isFirstTry: boolean): Promise<void> {
    const session = await this.prisma.session.findUnique({
      where: { id: sessionId },
      include: { account: true },
    });
    const mobile = session?.account.mobile;
    if (!mobile || session.account.status !== 'ACTIVE') return;
    if (isFirstTry) await this.notifications.sendPush(messageOf(alert, session));
    if (alert === 'new-device') {
      const values = { device: smsValue(session.deviceModel), time: timeOf(session.createdAt) };
      await this.sms.send({ mobile, template: 'new-device', values });
    } else {
      await this.sms.send({ mobile, template: 'signed-out-everywhere', values: {} });
    }
  }
}

function messageOf(alert: SessionAlert, session: Session): NewNotification {
  const { accountId, deviceModel, createdAt } = session;
  const message = { accountId, category: 'ACCOUNT_SECURITY' as const };
  if (alert === 'new-device') {
    return {
      ...message,
      title: 'New sign-in to your account',
      body: `${deviceModel}, ${timeOf(createdAt)}. If this was not you, sign that device out now.`,
      deepLink: '/devices',
    };
  }
  return {
    ...message,
    title: 'You were signed out on all devices',
    body: 'Someone may have copied a sign-in of yours. To be safe, we ended them all.',
    deepLink: '/devices',
  };
}

const timeOf = (time: Date) =>
  time.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  });

/** The phone chose this text, so nothing that could become a link gets into an SMS of ours. */
const smsValue = (text: string) =>
  text
    .replace(/[^\p{L}\p{N} +()-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, SMS_VALUE_LENGTH) || 'Unknown phone';
