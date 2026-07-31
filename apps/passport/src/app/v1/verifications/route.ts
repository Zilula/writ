import { error, json } from '@/lib/http';
import { authPlatform } from '@/lib/auth';
import { listVerificationsForPlatform } from '@/lib/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Audit export (SPEC §4): a platform exports its own immutable decision log. */
export async function GET(req: Request) {
  const platform = authPlatform(req);
  if (!platform) return error('unauthorized — platform API key required', 401);

  const url = new URL(req.url);
  const limit = Math.min(Number(url.searchParams.get('limit') ?? 200) || 200, 1000);
  const rows = listVerificationsForPlatform(platform.id, limit);

  const records = rows.map((r) => ({
    id: r.id,
    created_at: r.createdAt,
    platform: r.platform,
    agent: r.agent,
    mandate: r.mandate,
    principal: r.principal,
    action: r.action,
    amount: r.amount,
    currency: r.currency,
    decision: r.decision,
    reason: r.reason,
    chain: r.chain ? JSON.parse(r.chain) : null,
    receipt: r.receipt,
    countersig: r.countersig,
    countersigned_at: r.countersignedAt,
  }));

  return json({ platform: platform.id, count: records.length, verifications: records });
}
