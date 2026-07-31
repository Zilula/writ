import { lt } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import * as schema from '../db/schema.js';

/**
 * Expired-nonce sweeper (SPEC §3.1 replay window). Nonces are consumed on every
 * allow and only need to live as long as the replay window; once `notAfter` has
 * passed they can never cause a replay hit again, so they are dead weight. This
 * keeps the boring in-process interval that trims them — safe for single-region
 * SQLite (one writer), self-unref'd so it never holds the process open.
 */

type Db = BetterSQLite3Database<typeof schema>;

/** Delete every nonce whose replay window closed before `beforeMs`. Returns rows removed. */
export function sweepExpiredNonces(db: Db, beforeMs: number = Date.now()): number {
  const res = db.delete(schema.nonces).where(lt(schema.nonces.notAfter, beforeMs)).run();
  return res.changes;
}

export interface NonceSweeperHandle {
  /** Run one sweep immediately; returns rows removed. */
  runOnce(): number;
  /** Stop the interval. */
  stop(): void;
}

export interface NonceSweeperOptions {
  /** How often to sweep. Default 10 minutes. */
  intervalMs?: number;
  /** Called after each sweep with the number of rows removed (for logging/tests). */
  onSweep?: (removed: number) => void;
}

const DEFAULT_INTERVAL_MS = 10 * 60 * 1000;

/**
 * Start a periodic sweep. Decoupled from the DB so it is trivially testable: the
 * caller supplies `sweep()`. The interval is `.unref()`'d so it never keeps a
 * process (or a test runner) alive.
 */
export function startNonceSweeper(sweep: () => number, opts: NonceSweeperOptions = {}): NonceSweeperHandle {
  const intervalMs = opts.intervalMs ?? DEFAULT_INTERVAL_MS;
  const tick = () => {
    try {
      const removed = sweep();
      opts.onSweep?.(removed);
    } catch {
      /* never let a sweep failure crash the host */
    }
  };
  const timer = setInterval(tick, intervalMs);
  if (typeof timer.unref === 'function') timer.unref();
  return {
    runOnce: () => {
      const removed = sweep();
      opts.onSweep?.(removed);
      return removed;
    },
    stop: () => clearInterval(timer),
  };
}
