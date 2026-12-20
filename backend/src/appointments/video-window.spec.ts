import { describe, expect, it } from 'vitest';
import { isLive, videoTimes } from './video-window.js';

describe('a video consultation', () => {
  it('opens 10 minutes before the start, and closes 30 minutes after it', () => {
    expect(videoTimes('2026-12-21T18:00:00+05:30')).toEqual({
      opensAt: new Date('2026-12-21T17:50:00+05:30'),
      doctorDueAt: new Date('2026-12-21T18:15:00+05:30'),
      closesAt: new Date('2026-12-21T18:30:00+05:30'),
      roomExpiresAt: new Date('2026-12-21T19:30:00+05:30'),
    });
  });

  it('can take place until it is completed, cancelled or not attended', () => {
    expect((['booked', 'checked-in', 'in-consultation'] as const).every(isLive)).toBe(true);
    expect((['completed', 'cancelled', 'no-show'] as const).some(isLive)).toBe(false);
  });
});
