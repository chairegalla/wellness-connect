import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import type { VideoProvider } from '../ports/video.port.js';
import { expectPortError, type Setup } from './helpers.js';

export interface VideoContractSetup {
  adapter: VideoProvider;
}

export function describeVideoContract(label: string, setup: Setup<VideoContractSetup>): void {
  describe(`VideoProvider contract: ${label}`, () => {
    let ctx: VideoContractSetup;
    beforeEach(async () => {
      ctx = await setup();
    });

    function createRoom() {
      const startsAt = new Date(Date.now() + 60_000);
      return ctx.adapter.createRoom({
        consultationId: randomUUID(),
        startsAt: startsAt.toISOString(),
        endsAt: new Date(startsAt.getTime() + 15 * 60_000).toISOString(),
      });
    }

    it('creates a room with distinct, short-lived tokens for patient and doctor', async () => {
      const room = await createRoom();
      const patient = await ctx.adapter.createJoinToken({
        roomId: room.roomId,
        participantId: 'MRN-1',
        role: 'patient',
        displayName: 'Patient',
      });
      const doctor = await ctx.adapter.createJoinToken({
        roomId: room.roomId,
        participantId: 'DR-1',
        role: 'doctor',
        displayName: 'Doctor',
      });

      expect(patient.token).toBeTruthy();
      expect(patient.token).not.toBe(doctor.token);
      expect(Date.parse(patient.expiresAt)).toBeGreaterThan(Date.now());
      expect(Date.parse(patient.expiresAt)).toBeLessThanOrEqual(Date.now() + 60 * 60_000);
    });

    it('refuses tokens for an ended or unknown room', async () => {
      const room = await createRoom();
      await ctx.adapter.endRoom(room.roomId);
      const join = { participantId: 'MRN-1', role: 'patient' as const, displayName: 'Patient' };

      await expectPortError(
        ctx.adapter.createJoinToken({ ...join, roomId: room.roomId }),
        'NOT_FOUND',
      );
      await expectPortError(
        ctx.adapter.createJoinToken({ ...join, roomId: 'room-does-not-exist' }),
        'NOT_FOUND',
      );
    });
  });
}
