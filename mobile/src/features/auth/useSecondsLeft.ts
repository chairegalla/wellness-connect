import { useEffect, useState } from 'react';

/** Counts down to a time. It follows the clock, so it stays right after the app was paused. */
export function useSecondsLeft(until: number): number {
  const [now, setNow] = useState(Date.now);
  const secondsLeft = Math.max(0, Math.ceil((until - now) / 1000));
  const isRunning = until > now;

  useEffect(() => {
    if (!isRunning) return;
    const tick = () => setNow(Date.now());
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [until, isRunning]);

  return secondsLeft;
}
