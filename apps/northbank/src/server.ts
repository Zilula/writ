import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { countersign, formatMinor, type VerifyResponse } from '@passport/core';
import { requireKYA, type HonoLikeContext } from '@passport/verify';
import { loadIdentity, selfRegister, type PlatformIdentity } from './identity.js';
import { page } from './ui.js';

const PORT = Number(process.env.NORTHBANK_PORT ?? 3100);
const PASSPORT_URL = (process.env.PASSPORT_URL ?? 'http://localhost:3000').replace(/\/$/, '');

// Northbank's single demo account (in-memory ledger — Northbank moves the money; the passport never does).
const account = { balanceMinor: 0, currency: 'USD' };

async function main() {
  const identity: PlatformIdentity = await loadIdentity();
  const registered = await selfRegister(identity, PASSPORT_URL);
  console.log(`[northbank] platform ${identity.id} — passport registration: ${registered ? 'ok' : 'FAILED (will 502 on verify)'}`);
  // Never log the full API key. Show a short fingerprint so operators can sanity-check which key is loaded.
  const keyHint = identity.apiKey.length > 10 ? `${identity.apiKey.slice(0, 7)}…${identity.apiKey.slice(-4)}` : '(set)';
  console.log(`[northbank] api key: ${keyHint}`);

  const app = new Hono<{ Variables: { kya: VerifyResponse } }>();

  app.get('/', (c) => c.html(page(account.balanceMinor)));
  app.get('/api/account', (c) => c.json({ balance_minor: account.balanceMinor, balance: formatMinor(account.balanceMinor), currency: account.currency }));

  // The gated endpoint. ~10 lines: the middleware fails closed; the handler only runs for verified agents.
  app.post(
    '/api/refill',
    requireKYA<HonoLikeContext>({
      action: 'account.refill',
      passportUrl: PASSPORT_URL,
      apiKey: identity.apiKey,
      onboardingUrl: `${PASSPORT_URL}/onboarding`,
      amount: async (c) => {
        const body = (await c.req.json().catch(() => ({}))) as { amount_minor?: number };
        return Number(body.amount_minor ?? 0);
      },
    }),
    async (c) => {
      const kya = c.get('kya') as VerifyResponse;
      const body = (await c.req.json().catch(() => ({}))) as { amount_minor?: number };
      const amount = Number(body.amount_minor ?? 0);

      // Northbank executes the movement it just got authorization for.
      account.balanceMinor += amount;

      // Co-sign the verification: a record signed by BOTH sides (SPEC §5).
      let cosigned = false;
      try {
        const cs = await countersign(
          { verification_id: kya.verification_id, decision: kya.decision, platform: identity.id, platform_ref: `nb_tx_${Date.now()}`, ts: new Date().toISOString() },
          identity.privateJwk,
        );
        const res = await fetch(`${PASSPORT_URL}/v1/verifications/${kya.verification_id}/countersign`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${identity.apiKey}` },
          body: JSON.stringify({ countersig: cs }),
        });
        cosigned = res.ok;
      } catch {
        cosigned = false;
      }

      return c.json({
        ok: true,
        decision: kya.decision,
        reason: kya.reason,
        amount_minor: amount,
        balance_minor: account.balanceMinor,
        balance: formatMinor(account.balanceMinor),
        chain: kya.chain,
        verification_id: kya.verification_id,
        receipt: kya.receipt,
        countersigned: cosigned,
      });
    },
  );

  serve({ fetch: app.fetch, port: PORT }, (info) => {
    console.log(`[northbank] Northbank Sandbox listening on http://localhost:${info.port}`);
  });
}

main().catch((err) => {
  console.error('[northbank] fatal:', err);
  process.exit(1);
});
