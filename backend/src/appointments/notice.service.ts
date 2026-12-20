import { Injectable } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { SchedulingPort, type HisAppointment } from '../integrations/ports/scheduling.port.js';
import {
  NotificationService,
  type NewNotification,
} from '../notifications/notification.service.js';

/** Messages about an appointment, to every account linked to the person it is for. */
@Injectable()
export class NoticeService {
  constructor(
    private readonly scheduling: SchedulingPort,
    private readonly notifications: NotificationService,
  ) {}

  /** Adds it to the inboxes. Pass the result to `push` once the transaction is complete. */
  async addToInboxes(
    profileId: string,
    appointmentId: string,
    { title, body }: { title: string; body: string },
    tx: Prisma.TransactionClient,
  ): Promise<NewNotification[]> {
    const links = await tx.profileLink.findMany({ where: { profileId, endedAt: null } });
    const messages = links.map(({ accountId, relationship }) => ({
      accountId,
      profileId,
      category: 'APPOINTMENTS' as const,
      title: relationship === 'SELF' ? title : `${title} for a family member`,
      body,
      deepLink: `/appointment?id=${encodeURIComponent(appointmentId)}`,
    }));
    for (const message of messages) await this.notifications.addToInbox(message, tx);
    return messages;
  }

  async push(messages: NewNotification[]): Promise<void> {
    for (const message of messages) await this.notifications.sendPush(message);
  }

  /** Without the specialty, which could tell others who see the phone about a health problem. */
  async describe({ doctorId, branchId, mode, startsAt }: HisAppointment): Promise<string> {
    const [doctor, branches] = await Promise.all([
      this.scheduling.getDoctor(doctorId),
      this.scheduling.listBranches(),
    ]);
    const parts = [
      doctor?.name,
      mode === 'video' ? 'Video consultation' : undefined,
      branches.find((branch) => branch.branchId === branchId)?.name,
      formatTime(startsAt),
    ];
    return parts.filter(Boolean).join(' · ');
  }
}

/** In India, for example "Mon, 21 Dec, 9:30 am". */
export function formatTime(startsAt: string): string {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(new Date(startsAt));
}
