export type Period = 'day' | 'week' | 'month';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Length of a period bucket in milliseconds. `month` is a documented 30-day approximation for the MVP. */
export function periodLengthMs(period: Period): number {
  switch (period) {
    case 'day':
      return DAY_MS;
    case 'week':
      return 7 * DAY_MS;
    case 'month':
      return 30 * DAY_MS;
  }
}

/**
 * Tumbling-window start for the period containing `now`, anchored at `anchorMs`
 * (the mandate's not_before). Windows do not slide; when `now` crosses into the
 * next window the cumulative counter naturally resets because the `since` bound
 * moves forward. Deterministic and trivially testable.
 */
export function periodWindowStart(anchorMs: number, period: Period, nowMs: number): number {
  const len = periodLengthMs(period);
  if (nowMs <= anchorMs) return anchorMs;
  const elapsed = nowMs - anchorMs;
  return anchorMs + Math.floor(elapsed / len) * len;
}

/** Replay window per SPEC §3: assertions must be within ±windowSec of now. */
export const REPLAY_WINDOW_SEC = 120;

/** True if a unix-seconds timestamp is within ±windowSec of nowMs. */
export function withinReplayWindow(tsSec: number, nowMs: number, windowSec = REPLAY_WINDOW_SEC): boolean {
  const nowSec = Math.floor(nowMs / 1000);
  return Math.abs(nowSec - tsSec) <= windowSec;
}
