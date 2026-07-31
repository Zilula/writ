import { describe, expect, it } from 'vitest';
import { formatMinor, toMinor } from '../src/money.js';
import { periodWindowStart, withinReplayWindow } from '../src/time.js';

describe('money minor-unit helpers', () => {
  it('formats minor units with grouping and tabular-friendly cents', () => {
    expect(formatMinor(50_000)).toBe('$500.00');
    expect(formatMinor(250_000)).toBe('$2,500.00');
    expect(formatMinor(1)).toBe('$0.01');
  });
  it('parses human amounts to minor units', () => {
    expect(toMinor('$1,000')).toBe(100_000);
    expect(toMinor(500)).toBe(50_000);
    expect(toMinor('2500.50')).toBe(250_050);
  });
});

describe('period windows', () => {
  const anchor = 1_000_000_000_000;
  const WEEK = 7 * 24 * 60 * 60 * 1000;
  it('keeps the same window start within a week', () => {
    expect(periodWindowStart(anchor, 'week', anchor + 1000)).toBe(anchor);
    expect(periodWindowStart(anchor, 'week', anchor + WEEK - 1)).toBe(anchor);
  });
  it('advances to the next window after a week', () => {
    expect(periodWindowStart(anchor, 'week', anchor + WEEK + 1)).toBe(anchor + WEEK);
    expect(periodWindowStart(anchor, 'week', anchor + 2 * WEEK + 5)).toBe(anchor + 2 * WEEK);
  });
});

describe('replay window', () => {
  const now = 1_000_000_000_000;
  const nowSec = Math.floor(now / 1000);
  it('accepts timestamps within ±120s', () => {
    expect(withinReplayWindow(nowSec, now)).toBe(true);
    expect(withinReplayWindow(nowSec - 120, now)).toBe(true);
    expect(withinReplayWindow(nowSec + 120, now)).toBe(true);
  });
  it('rejects timestamps outside ±120s', () => {
    expect(withinReplayWindow(nowSec - 121, now)).toBe(false);
    expect(withinReplayWindow(nowSec + 121, now)).toBe(false);
  });
});
