import type { IsoDateTime } from './common.js';

export interface VideoRoomRequest {
  consultationId: string;
  startsAt: IsoDateTime;
  endsAt: IsoDateTime;
}

export interface VideoRoom {
  roomId: string;
  expiresAt: IsoDateTime;
}

export interface JoinTokenRequest {
  roomId: string;
  participantId: string;
  role: 'patient' | 'doctor';
  displayName: string;
}

export interface JoinToken {
  token: string;
  expiresAt: IsoDateTime;
}

/** The video vendor for teleconsultations. Rooms are private and joined only with a short-lived token. */
export abstract class VideoProvider {
  abstract createRoom(request: VideoRoomRequest): Promise<VideoRoom>;

  abstract createJoinToken(request: JoinTokenRequest): Promise<JoinToken>;

  abstract endRoom(roomId: string): Promise<void>;
}
