import { z } from 'zod';
import { runVerify, verifyContext } from '@passport/core';
import { error, json, parseBody } from '@/lib/http';
import { authPlatform } from '@/lib/auth';
import { getIssuanceKey } from '@/lib/issuance';
import { makePorts } from '@/lib/store';
import { VERIFY_RULE, clientIp, rateLimit } from '@/lib/rateLimit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const body = z.object({
  assertion: z.string().min(1),
  action: z.string().min(1),
  amount: z.number().int().nonnegative(),
  currency: z.string().default('USD'),
});

/**
 * The Verify API (SPEC §3.2–3.4). Platform-authed. One round trip:
 * agent signature → mandate live check → scope/caps → KYC/sanctions →
 * signed, immutable verification record. Selective disclosure in the chain.
 */
export async function POST(req: Request) {
  // Rate-limit by source IP before doing any auth/KDF work (blunts credential-stuffing DoS).
  const rl = rateLimit(`verify:${clientIp(req)}`, VERIFY_RULE);
  if (!rl.allowed) {
    return error('rate limit exceeded', 429, { retry_after: rl.retryAfterSec });
  }

  const platform = authPlatform(req);
  if (!platform) return error('unauthorized — platform API key required', 401);

  const parsed = await parseBody(req, body);
  if (!parsed.ok) return parsed.res;

  const ctx = verifyContext.parse({
    action: parsed.data.action,
    amount: parsed.data.amount,
    currency: parsed.data.currency.toUpperCase(),
  });

  const { privateJwk } = await getIssuanceKey();
  const ports = makePorts(privateJwk);
  const { response } = await runVerify(parsed.data.assertion, ctx, platform.id, ports);

  // Always 200 at the transport layer; the decision lives in the body (spec §3.4).
  return json(response, 200);
}
