import type { IsoDateTime } from './common.js';

export interface VideoRoomRequest {
  /** Our own ID. The same one again gives the same room. */
  consultationId: string;
  startsAt: IsoDateTime;
  /** When the provider ends the call of anyone who is still in the room. */
  expiresAt: IsoDateTime;
}

export interface VideoRoom {
  roomId: string;
  expiresAt: IsoDateTime;
  /** As the provider has set it. It must be false: consultations are never recorded. */
  isRecorded: boolean;
}

export interface JoinTokenRequest {
  roomId: string;
  participantId: string;
  role: 'patient' | 'doctor';
  /** The other one sees it. Never the patient's name: the provider does not need it. */
  displayName: string;
  /** Nobody can enter with the token after this. It does not end a call. */
  expiresAt: IsoDateTime;
}

export interface JoinToken {
  /** The address of the room for the SDK in the app, without the token. */
  roomUrl: string;
  token: string;
  /** Opens the call in a web browser, for the doctor. It contains the token. */
  browserUrl: string;
  expiresAt: IsoDateTime;
}

/** When each of them was first in the room. Null when they never were. */
export interface RoomAttendance {
  patientJoinedAt: IsoDateTime | null;
  doctorJoinedAt: IsoDateTime | null;
}

/**
 * The video vendor for teleconsultations. Rooms are private, encrypted in transit, joined only with
 * a token of the backend, and never recorded.
 */
export abstract class VideoProvider {
  abstract createRoom(request: VideoRoomRequest): Promise<VideoRoom>;

  /** Throws `NOT_FOUND` once the room has ended. */
  abstract createJoinToken(request: JoinTokenRequest): Promise<JoinToken>;

  /**
   * Who has really been in the room, by the role of the token. Having a token is not enough. It
   * still answers after the room has ended.
   */
  abstract getAttendance(roomId: string): Promise<RoomAttendance>;

  /** Ends the call for everyone. Does nothing when it has ended already. */
  abstract endRoom(roomId: string): Promise<void>;
}
