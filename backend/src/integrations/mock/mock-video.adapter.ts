import { randomBytes, randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { PortError } from '../ports/common.js';
import {
  VideoProvider,
  type JoinToken,
  type JoinTokenRequest,
  type RoomAttendance,
  type VideoRoom,
  type VideoRoomRequest,
} from '../ports/video.port.js';

interface MockRoom extends VideoRoom, RoomAttendance {
  isEnded: boolean;
}

/** There is no call behind it. Whoever gets a token counts as being in the room at once. */
@Injectable()
export class MockVideoAdapter implements VideoProvider {
  /** By the consultation. */
  protected readonly rooms = new Map<string, MockRoom>();

  async createRoom({ consultationId, expiresAt }: VideoRoomRequest): Promise<VideoRoom> {
    const room = this.rooms.get(consultationId) ?? {
      roomId: `room_mock_${randomUUID()}`,
      expiresAt,
      isRecorded: false,
      isEnded: false,
      patientJoinedAt: null,
      doctorJoinedAt: null,
    };
    this.rooms.set(consultationId, room);
    return { roomId: room.roomId, expiresAt: room.expiresAt, isRecorded: room.isRecorded };
  }

  async createJoinToken({ roomId, role, expiresAt }: JoinTokenRequest): Promise<JoinToken> {
    const room = this.requireRoom(roomId);
    if (room.isEnded || Date.parse(room.expiresAt) <= Date.now()) {
      throw new PortError('NOT_FOUND', `Room ${roomId} has ended`);
    }
    this.simulateJoin(roomId, role);
    const token = randomBytes(24).toString('base64url');
    const roomUrl = `https://video.example/${roomId}`;
    return { roomUrl, token, browserUrl: `${roomUrl}?t=${token}`, expiresAt };
  }

  async getAttendance(roomId: string): Promise<RoomAttendance> {
    const { patientJoinedAt, doctorJoinedAt } = this.requireRoom(roomId);
    return { patientJoinedAt, doctorJoinedAt };
  }

  async endRoom(roomId: string): Promise<void> {
    const room = [...this.rooms.values()].find((item) => item.roomId === roomId);
    if (room) room.isEnded = true;
  }

  /** For tests and demos: someone enters the room. */
  simulateJoin(roomId: string, role: 'patient' | 'doctor', at = new Date()): void {
    const room = this.requireRoom(roomId);
    if (role === 'patient') room.patientJoinedAt ??= at.toISOString();
    else room.doctorJoinedAt ??= at.toISOString();
  }

  private requireRoom(roomId: string): MockRoom {
    const room = [...this.rooms.values()].find((item) => item.roomId === roomId);
    if (!room) throw new PortError('NOT_FOUND', `Room ${roomId} not found`);
    return room;
  }
}
