import { randomBytes, randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { PortError } from '../ports/common.js';
import {
  VideoProvider,
  type JoinToken,
  type JoinTokenRequest,
  type VideoRoom,
  type VideoRoomRequest,
} from '../ports/video.port.js';

const TOKEN_MINUTES = 15;

@Injectable()
export class MockVideoAdapter implements VideoProvider {
  protected readonly rooms = new Map<string, VideoRoom>();

  async createRoom(request: VideoRoomRequest): Promise<VideoRoom> {
    const room: VideoRoom = { roomId: `room_mock_${randomUUID()}`, expiresAt: request.endsAt };
    this.rooms.set(room.roomId, room);
    return room;
  }

  async createJoinToken(request: JoinTokenRequest): Promise<JoinToken> {
    if (!this.rooms.has(request.roomId)) {
      throw new PortError('NOT_FOUND', `Room ${request.roomId} not found`);
    }
    return {
      token: randomBytes(24).toString('base64url'),
      expiresAt: new Date(Date.now() + TOKEN_MINUTES * 60_000).toISOString(),
    };
  }

  async endRoom(roomId: string): Promise<void> {
    this.rooms.delete(roomId);
  }
}
