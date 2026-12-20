import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import type { JoinTokenRequest, VideoProvider } from '../ports/video.port.js';
import { expectIsoDateTime, expectPortError, type Setup } from './helpers.js';

export interface VideoContractSetup {
  adapter: VideoProvider;
  /** Makes someone with a token really enter the room. */
  enter: (roomId: string, role: 'patient' | 'doctor') => Promise<void>;
}

export function describeVideoContract(label: string, setup: Setup<VideoContractSetup>): void {
  describe(`VideoProvider contract: ${label}`, () => {
    let ctx: VideoContractSetup;
    beforeEach(async () => {
      ctx = await setup();
    });

    const inMinutes = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
    const createRoom = (consultationId: string = randomUUID()) =>
      ctx.adapter.createRoom({
        consultationId,
        startsAt: inMinutes(1),
        expiresAt: inMinutes(90),
      });
    const request = (
      roomId: string,
      role: JoinTokenRequest['role'] = 'patient',
    ): JoinTokenRequest => ({
      roomId,
      participantId: `${role}-1`,
      role,
      displayName: role,
      expiresAt: inMinutes(30),
    });

    it('creates one room for a consultation, which is not recorded', async () => {
      const consultationId = randomUUID();
      const room = await createRoom(consultationId);

      expect(room.isRecorded).toBe(false);
      expect(Date.parse(room.expiresAt)).toBeGreaterThan(Date.now());
      await expect(createRoom(consultationId)).resolves.toEqual(room);
      expect((await createRoom()).roomId).not.toBe(room.roomId);
    });

    it('gives the patient and the doctor different tokens, which end when asked', async () => {
      const { roomId } = await createRoom();
      const wanted = request(roomId);
      const patient = await ctx.adapter.createJoinToken(wanted);
      const doctor = await ctx.adapter.createJoinToken(request(roomId, 'doctor'));

      expect(patient.token).toBeTruthy();
      expect(patient.token).not.toBe(doctor.token);
      expect(patient.roomUrl).toBe(doctor.roomUrl);
      expect(patient.roomUrl).toMatch(/^https:/);
      expect(patient.roomUrl).not.toContain(patient.token);
      expect(doctor.browserUrl).toMatch(/^https:/);
      expect(Date.parse(patient.expiresAt)).toBeLessThanOrEqual(Date.parse(wanted.expiresAt));
    });

    it('knows who has been in the room, also after it has ended', async () => {
      const { roomId } = await createRoom();
      const attendance = () => ctx.adapter.getAttendance(roomId);
      await expect(attendance()).resolves.toEqual({ patientJoinedAt: null, doctorJoinedAt: null });

      await ctx.adapter.createJoinToken(request(roomId));
      await ctx.enter(roomId, 'patient');

      const { patientJoinedAt, doctorJoinedAt } = await attendance();
      expectIsoDateTime(patientJoinedAt!);
      expect(doctorJoinedAt).toBeNull();
      await ctx.adapter.endRoom(roomId);
      await expect(attendance()).resolves.toEqual({ patientJoinedAt, doctorJoinedAt: null });
    });

    it('refuses tokens for an ended or unknown room, which can be ended twice', async () => {
      const { roomId } = await createRoom();
      await ctx.adapter.endRoom(roomId);
      await ctx.adapter.endRoom(roomId);

      await expectPortError(ctx.adapter.createJoinToken(request(roomId)), 'NOT_FOUND');
      const unknown = request('room-does-not-exist');
      await expectPortError(ctx.adapter.createJoinToken(unknown), 'NOT_FOUND');
    });
  });
}
