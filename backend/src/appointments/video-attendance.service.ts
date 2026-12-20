import { Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import type { VideoVisit } from '../generated/prisma/client.js';
import type { HisAppointment } from '../integrations/ports/scheduling.port.js';
import { VideoProvider } from '../integrations/ports/video.port.js';

/** Who has been in the room of a video consultation. Only the video provider knows. */
@Injectable()
export class VideoAttendanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly video: VideoProvider,
  ) {}

  /** Our row for an appointment at its present time. */
  find({
    appointmentId,
    startsAt,
  }: Pick<HisAppointment, 'appointmentId' | 'startsAt'>): Promise<VideoVisit | null> {
    return this.prisma.videoVisit.findUnique({
      where: { appointmentId_startsAt: { appointmentId, startsAt: new Date(startsAt) } },
    });
  }

  /** The same row with what the provider knows now. */
  async refresh(visit: VideoVisit): Promise<VideoVisit> {
    const { id, roomId, patientJoinedAt, doctorJoinedAt } = visit;
    if (!roomId || (patientJoinedAt && doctorJoinedAt)) return visit;
    const seen = await this.video.getAttendance(roomId);
    return this.prisma.videoVisit.update({
      where: { id },
      data: {
        patientJoinedAt: patientJoinedAt ?? seen.patientJoinedAt,
        doctorJoinedAt: doctorJoinedAt ?? seen.doctorJoinedAt,
      },
    });
  }
}
