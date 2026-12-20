import { HttpStatus, Injectable } from '@nestjs/common';
import { isLive, videoTimes } from '../appointments/video-window.js';
import { apiError } from '../config/api-error.js';
import { PrismaService } from '../database/prisma.service.js';
import type { VideoVisit } from '../generated/prisma/client.js';
import { PortError } from '../integrations/ports/common.js';
import type { HisAppointment } from '../integrations/ports/scheduling.port.js';
import { VideoProvider, type JoinToken } from '../integrations/ports/video.port.js';

/** The room of a video consultation, for the booked patient and the assigned doctor only. */
@Injectable()
export class VisitRoomService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly video: VideoProvider,
  ) {}

  /** Throws unless the consultation can still take place, now or later. */
  requireNotOver(visit: VideoVisit | null, { status, startsAt }: HisAppointment): void {
    if (isLive(status) && visit?.doctorMissedAt) {
      throw apiError(
        HttpStatus.CONFLICT,
        'DOCTOR_MISSED_VISIT',
        'The doctor did not join this video consultation in time.',
      );
    }
    const isOver = !visit || visit.outcomeSavedAt || videoTimes(startsAt).closesAt < new Date();
    if (!isLive(status) || isOver) throw visitOver();
  }

  requireOpen(visit: VideoVisit | null, appointment: HisAppointment): void {
    this.requireNotOver(visit, appointment);
    const { opensAt } = videoTimes(appointment.startsAt);
    if (opensAt <= new Date()) return;
    throw apiError(
      HttpStatus.CONFLICT,
      'JOIN_TOO_EARLY',
      'This video consultation cannot be joined yet.',
      { opensAt: opensAt.toISOString() },
    );
  }

  /** Call `requireOpen` first. The room is created when the first of the two wants to join. */
  async createToken(
    visit: VideoVisit,
    role: 'patient' | 'doctor',
    displayName: string,
  ): Promise<JoinToken> {
    const { closesAt } = videoTimes(visit.startsAt);
    const roomId = visit.roomId ?? (await this.createRoom(visit));
    try {
      return await this.video.createJoinToken({
        roomId,
        participantId: `${role}-${visit.id}`,
        role,
        displayName,
        expiresAt: closesAt.toISOString(),
      });
    } catch (error) {
      if (error instanceof PortError && error.code === 'NOT_FOUND') throw visitOver();
      throw error;
    }
  }

  private async createRoom({ id, startsAt }: VideoVisit): Promise<string> {
    const { roomId, isRecorded } = await this.video.createRoom({
      consultationId: id,
      startsAt: startsAt.toISOString(),
      expiresAt: videoTimes(startsAt).roomExpiresAt.toISOString(),
    });
    // Rather no consultation than a recorded one.
    if (isRecorded) throw new PortError('UNAVAILABLE', 'The video provider records this room');
    await this.prisma.videoVisit.update({ where: { id }, data: { roomId } });
    return roomId;
  }
}

export function visitOver() {
  return apiError(HttpStatus.CONFLICT, 'VISIT_OVER', 'This video consultation is over.');
}

export function visitNotFound() {
  return apiError(
    HttpStatus.NOT_FOUND,
    'VISIT_NOT_FOUND',
    'This video consultation was not found.',
  );
}
