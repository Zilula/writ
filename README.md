# Writ

**KYA — Know Your Agent — for the agent economy. Give your agents authority they can prove.**

> **Brand:** Writ. The product marketing site currently serves from
> `agent-passport-5y8.pages.dev`; `writhq.com` is purchase-pending. Wire-level
> identifiers (the `X-Passport` header, `/v1` routes, the internal `@passport/*`
> workspace packages, Railway service names, product IDs) are unchanged — the
> rebrand is human-facing only. The published npm packages live under the
> **`@writhq`** scope.

Platforms receive API traffic from AI agents that want to do real economic
actions (refill an account, place an order, subscribe to a fund) and block it as
fraud, because no compliance regime can answer *who committed this action?*.
Writ resolves any agent action to its **chain of agency**:

```
action  ←  agent      (Ed25519 keypair, runtime metadata)
        ←  mandate    (scope, caps, expiry, revocable)
        ←  principal  (KYC'd human or entity)
        ←  liability
```

We are the neutral attestation layer — **records, not rails**. We never custody
or move funds; we sell *decisions and records*. Platforms integrate one
middleware (`requireKYA`), principals onboard once and issue scoped mandates,
agents present signed assertions on every call.

## See it work in one command

```bash
npx @writhq/demo
```

Runs the full KYA acceptance flow against the **live sandbox** — no signup, no
config. It onboards a principal, KYCs them, registers an agent, issues a mandate,
and then drives real HTTP through a demo brokerage's gated endpoint and the real
middleware:

```
$500 ALLOW  (resolved chain + verified receipt + co-signature)
replay      DENY replay
$2,000      DENY per_tx_cap
weekly cap  DENY period_cap
revoked     DENY mandate_revoked
anonymous   403 KYA required  → onboarding link
```

Exits non-zero if any expectation fails, so it's also a smoke test. Add `--json`
for CI.

## Live sandbox

- **Marketing / docs:** <https://agent-passport-5y8.pages.dev>
- **Passport API + dashboards:** <https://passport-production-f136.up.railway.app>
- **Northbank Sandbox** (demo brokerage): <https://northbank-production.up.railway.app>
- **Platform decision log:** `…/platform` (sandbox key `plt_sk_northbank_dev`)

## Packages

Published under the `@writhq` scope (MIT, Node 20+, ESM):

| Package | What it is |
|---|---|
| [`@writhq/sdk`](release/sdk) | **Agent side.** Ed25519 keypair, mandate-scoped assertion signing, the `X-Passport` header. |
| [`@writhq/verify`](release/verify) | **Platform side.** `requireKYA` middleware for Hono / Express / Next + a Verify API client. Fails closed. |
| [`@writhq/mcp`](release/mcp) | The MCP server — give Claude Code (or any MCP client) a verifiable passport. `npx @writhq/mcp`. |
| [`@writhq/demo`](release/demo) | The end-to-end demo & acceptance CLI. `npx @writhq/demo`. |

## Integrate a platform in ~10 lines

```ts
import { requireKYA } from '@writhq/verify';

app.post('/api/refill',
  requireKYA({
    action: 'account.refill',
    amount: async (c) => (await c.req.json()).amount_minor,   // minor units
  }),
  handler,   // only runs for verified agents; missing/denied/over-cap all fail closed
);
```

Blocked callers get a `403` with a `KYA required` block body and an onboarding
link — rejected traffic becomes leads. Adapters ship for **Hono**, **Express**
(`requireKYAExpress`), and **Next** (`guardKYA`).

## Give an agent a passport

```ts
import { PassportAgent } from '@writhq/sdk';

const agent = await PassportAgent.load({ name: 'treasury-bot', runtime: 'claude-code' });
console.log(JSON.stringify(agent.publicJwk));  // principal registers this
agent.setAgentId('agt_...');
agent.setContext({ mandate: 'mnd_...', platform: 'plt_northbank' });

const { status, body } = await agent.present(
  'https://northbank-production.up.railway.app/api/refill',
  { action: 'account.refill', amount: 50_000 },  // $500.00, minor units
);
```

For the raw HTTP / `curl` walkthrough of the `/v1` API, see
[`docs/guide/quickstart.md`](docs/guide/quickstart.md). The protocol is specified
in [`docs/SPEC.md`](docs/SPEC.md).

## Run it locally

```bash
npm install
npm run dev          # passport (:3000) + Northbank Sandbox (:3100)
npm run demo         # headless end-to-end acceptance test (11/11)
npm run seed         # provision the interactive CLI/MCP demo
npx @writhq/demo local # spin up both services + run the flow, from a checkout
```

| Command | What it does |
|---|---|
| `npm run dev` | Run passport + Northbank together. |
| `npm run demo` | Headless end-to-end acceptance test. |
| `npm run seed` | Provision the interactive CLI/MCP demo. |
| `npm test` | Vitest — core verify logic (caps, rollover, expiry, revocation, replay, tampering, …). |
| `npm run build` | Strict `tsc` across packages + `next build`. |
| `npm run typecheck` | Type-check every workspace. |
| `node release/build.mjs` | Build the publishable `@writhq/*` packages. |

## Architecture

```
packages/          Internal workspace source (wire-level names kept as @passport/*)
  core/       Pure domain logic — mandate schema, assertion sign/verify (Ed25519
              JWS), the evaluate() decision, replay window, period counters,
              receipts + countersign. 100% unit-tested, no framework imports.
  verify/     Platform middleware: requireKYA() (Hono/Express/Next). Fails closed.
  agent/      Agent SDK: keypair, assertion signing, header attach. MCP + CLI.
apps/
  passport/   Next.js 15. All /v1 API routes + principal & platform dashboards.
              Drizzle + better-sqlite3. Signs mandates & receipts (CA key).
  northbank/  "Northbank Sandbox" demo brokerage (Hono), gated by @passport/verify.
release/           Publishable, self-contained @writhq/* packages (bundled via tsup).
scripts/
  demo.ts     Headless end-to-end acceptance test.  seed.ts  Interactive setup.
docs/
  SPEC.md            Product & protocol authority (v0.1).
  guide/             Quickstart, agent, platform, and protocol guides.
  dev/ARCHITECTURE.md Key decisions + documented upgrade paths.
```

The request path: **agent** signs an assertion → **platform** calls
`POST /v1/verify` with its API key → **passport** verifies the signature, checks
the mandate live (revocation is instant), enforces scope/caps/KYC/sanctions,
writes an immutable receipt-signed record, and returns the decision + selectively
disclosed chain. The platform then `countersign`s → a record signed by **both
sides** (SPEC §5).

## Status

**Early. Solo-founder. Design partners wanted.** This is an honest v0.1: sandbox
KYC + stub sanctions, single-region Railway deploy, SQLite via Drizzle. The
protocol, the middleware, the mandate/receipt/countersign machinery, and the
full acceptance flow are real and green. If you run a platform losing
agent-originated volume you'd love to accept — trading/prop, exchanges/on-ramps,
API-credit or ad-budget top-ups, marketplaces — I'd love to talk.
lanceomerrill@gmail.com.

## License

MIT © Tundra Industries. See [`LICENSE`](LICENSE).
