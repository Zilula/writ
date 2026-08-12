# @writhq/verify

**Writ — KYA (Know Your Agent). Gate any endpoint on a verified agent passport.**

The platform-side middleware. Add ~10 lines and an endpoint accepts requests
**only** from agents presenting a valid, in-scope, in-cap, non-revoked passport.
It **fails closed**: a missing header, a denied decision, an over-cap amount, or
an unreachable passport all block. Blocked callers get a `403` "KYA required"
block body with an onboarding link — rejected traffic becomes leads.

Adapters ship for **Hono**, **Express**, and **Next.js** (App Router). The
agent side is [`@writhq/sdk`](https://www.npmjs.com/package/@writhq/sdk).

## Install

```bash
npm install @writhq/verify
```

Requires Node 20+. ESM only. Zero runtime dependencies.

## Configuration

Both are read from the environment (or pass them per-call):

- `PASSPORT_URL` — base URL of the passport service (default `http://localhost:3000`).
- `PLATFORM_API_KEY` — your platform's Bearer key for `POST /v1/verify`
  (`NORTHBANK_API_KEY` is also accepted as a fallback).

## Hono

```ts
import { Hono } from 'hono';
import { requireKYA } from '@writhq/verify';

const app = new Hono();

app.post(
  '/api/refill',
  requireKYA({
    action: 'account.refill',
    amount: async (c) => (await c.req.json()).amount_minor, // MINOR units
  }),
  async (c) => {
    const kya = c.get('kya'); // resolved verify response (chain, receipt, ...)
    return c.json({ ok: true, chain: kya.chain });
  },
);
```

## Express

```ts
import express from 'express';
import { requireKYAExpress } from '@writhq/verify';

const app = express();
app.use(express.json());

app.post(
  '/api/refill',
  requireKYAExpress({ action: 'account.refill', amount: (req) => req.body.amount_minor }),
  (req, res) => {
    res.json({ ok: true, chain: req.kya.chain }); // req.kya set on allow
  },
);
```

## Next.js (App Router)

```ts
import { guardKYA } from '@writhq/verify';

export async function POST(req: Request) {
  const gate = await guardKYA(req, {
    action: 'account.refill',
    amount: async () => (await req.clone().json()).amount_minor,
  });
  if (gate instanceof Response) return gate; // 403 block page / denial
  // gate is the verify response — gate.chain, gate.receipt, ...
  return Response.json({ ok: true, chain: gate.chain });
}
```

## The block body

Blocked callers receive (HTTP 403, or the passport's status on a denial):

```json
{
  "error": "KYA required",
  "message": "This action requires a verified agent passport.",
  "reason": "missing_passport",
  "onboarding_url": "https://.../onboarding"
}
```

Set `onboardingUrl` in the options to control where leads land.

## Lower level

- `KYAClient` — thin, never-throws client for `POST /v1/verify`. Any transport
  or protocol failure resolves to `{ ok: false }` so you fail closed.
- `evaluateRequest(ctx, opts, headerGetter)` — the framework-agnostic core the
  adapters wrap; use it to build your own adapter.
- `blockBody`, `PASSPORT_HEADER` (`"x-passport"`).

```ts
import { KYAClient } from '@writhq/verify';

const client = new KYAClient({ passportUrl: process.env.PASSPORT_URL, apiKey: process.env.PLATFORM_API_KEY });
const outcome = await client.verify({ assertion, action: 'account.refill', amount: 50_000 });
if (!outcome.ok) return deny(outcome.reason); // 'per_tx_cap' | 'mandate_revoked' | ...
```

## API

`requireKYA` (Hono) · `requireKYAExpress` (Express) · `guardKYA` (Next) ·
`evaluateRequest` · `KYAClient` · `blockBody` · `PASSPORT_HEADER`. Types:
`RequireKYAOptions`, `KYABlockBody`, `KYAContext`, `KYAClientConfig`,
`KYAOutcome`, `VerifyArgs`, `VerifyResponse`.

Live sandbox: <https://agent-passport-5y8.pages.dev> · Home (soon): writhq.com

## License

MIT © Tundra Industries
