# Architecture & key decisions

This documents *why* the MVP is shaped the way it is, and the upgrade paths the
spec calls out. The product authority is [`../SPEC.md`](../SPEC.md).

## Design principles (from SPEC §7)

- **Records, not rails.** The passport never custodies or moves value. It
  produces *decisions and records*. Northbank moves the money; the passport only
  attests. This is the regulatory posture (attestation layer, no money
  transmission) and it shapes every boundary.
- **Fails closed.** Missing header, bad signature, unreachable passport,
  unknown agent, expired/revoked mandate, over-cap — every uncertain path denies.
- **Selective disclosure.** Platforms receive *attributes* (KYC level, country,
  accreditation) and never PII. The `name` column exists in the DB and is never
  serialized into a verify response or receipt.

## The deep module: `@passport/core`

Everything decision-related lives in `packages/core` with **zero framework
imports**, so it is exhaustively unit-testable and is the single source of truth.

- `evaluate()` is a **pure function**: every stateful input (records, clock,
  nonce-used flag, period spend, signature-valid flag, sanctions result) is
  passed in, and it returns `{ decision, reason, chain }`. No I/O, no crypto, no
  time lookups inside it. This is what the bulk of the test suite targets — caps,
  boundaries, expiry, revocation, replay, scope, platform, currency, KYC.
- `runVerify()` is the **orchestrator**: it decodes the assertion, verifies the
  agent signature, loads the chain, computes period spend, calls `evaluate()`,
  signs an immutable receipt, and (only on allow) consumes the nonce + increments
  the counter. All its I/O goes through a `VerifyPorts` interface.
- **`VerifyPorts` is the seam.** The Next app implements it against Drizzle
  (`apps/passport/src/lib/store.ts`); tests implement it in-memory
  (`packages/core/test/helpers.ts`). Core never learns what a database is.

### Check order (fail-closed, cheapest/most-fundamental first)

identity → signature → replay (nonce + ±120s window) → assertion↔context match →
mandate found/bound → revocation & validity window → scope/platform/currency →
per-tx cap → period cap → KYC → sanctions. Revocation is checked **before** caps,
so a revoked mandate reports `mandate_revoked` even when also over-cap.

## Crypto & tokens

- **Ed25519 (EdDSA) JWS** everywhere, via `jose`. Three signer roles, three keys:
  the **agent** signs assertions; the **passport issuance key** (CA) signs
  mandates and receipts; each **platform** signs countersignatures.
- **Assertion** = compact JWS over `{agent, mandate, action, amount, currency,
  platform, nonce, iat}`. `iat` (unix seconds) doubles as the replay timestamp.
  The passport decodes it unverified only to find the agent id, then verifies the
  signature against that agent's registered public key.
- **Context binding.** The platform passes what it is *about to execute*
  (`action/amount/currency`), and the passport rejects (`context_mismatch`) if it
  differs from the signed assertion. A `$500` signature cannot execute `$2,000`,
  and a platform cannot inflate the amount.
- **Receipts** are JWS by the issuance key; the public key is published at
  `/v1/issuer/jwks` so anyone can verify a mandate or receipt offline. The demo
  verifies each allow receipt against it.
- Token format tracks **W3C VC / JWS** so a standards migration is a serializer
  change, not a rewrite (SPEC §7).

## Replay protection

Single-use nonce **plus** a ±120s window. The nonce is consumed **only on
allow** (a double-spend vector), so a transiently denied call can be retried with
the same nonce once the condition is fixed. Both halves are unit-tested, and the
demo replays a real allowed assertion to prove it's blocked.

## Period counters

Tumbling windows anchored at the mandate's `not_before`. `periodWindowStart()`
computes the current bucket; the store sums allowed spend since that bound.
When the clock crosses into the next window the `since` bound moves forward and
the counter resets naturally — no cron, no reset job. `month` is a documented
30-day approximation for the MVP.

Everything money-related is **integer minor units** end to end; only the UI
formats to dollars (with `tabular-nums`).

## Storage

Drizzle ORM over `better-sqlite3` (synchronous, single-file, fine for a
single-region MVP). Tables are bootstrapped with idempotent `CREATE TABLE IF NOT
EXISTS` DDL on first boot (`src/db/index.ts`), so there is no separate migration
step to run; `drizzle.config.ts` is present for when you want generated
migrations or Studio. Verifications are append-only — a denial is as much a
signed record as an allow.

## Trust & auth (MVP)

- **Platform** endpoints (`/v1/verify`, `/v1/verifications`, `countersign`) —
  `Authorization: Bearer <platform api key>`.
- **Principal** endpoints (agents, mandates, KYC, dashboard) —
  `Authorization: Bearer <principal secret>` returned once at creation.
- **Platform registration** (`POST /v1/platforms`) — gated by
  `PASSPORT_ADMIN_TOKEN`; Northbank self-registers its public key + API key on
  boot (retried until the passport is up).

## Co-signing from day zero (SPEC §5)

After executing an allowed action, the platform signs
`{verification_id, decision, platform, platform_ref, ts}` with its key and POSTs
it to `countersign`. The passport verifies it against the platform's registered
public key and stores it. A record signed by **both** sides is the Evidence-Layer
L2 law, implemented from the start.

## Documented upgrade paths (SPEC §8 — out of scope, not built)

- **Principal-held keys / W3C Verifiable Credentials.** MVP issuance is custodial
  (the CA model): the passport signs mandates after the principal authorizes in
  the dashboard. The mandate document already carries an `issuer_sig` JWS with
  identical semantics; moving to principal-held keys/VCs is a change of *who
  holds the signing key* + a serializer, not a schema change.
- **Real KYC vendors.** `apps/passport/src/lib/kyc.ts` defines a `KycVendor`
  interface shaped like Persona / Stripe Identity (submit applicant → inquiry +
  status). The MVP ships a `sandbox` implementation; a real vendor is a new
  implementation of the same interface.
- **Real sanctions screening.** `screenSanctions()` is a boolean contract behind
  which an OFAC/list provider drops in unchanged.
- **Rails interop (x402 / AP2 / ACP).** We are rails-neutral by category. AP2
  mandates map ~1:1 to ours; any rail can call the KYA layer. Not built here.
- Webhooks, multi-sig mandates, per-jurisdiction rulepacks, agent reputation —
  the L3–L5 climb.

## What's stubbed / simplified in the MVP

- KYC and sanctions are sandbox stubs (interfaces are real).
- Principal/platform secrets are stored in plaintext in SQLite (MVP); production
  should hash them.
- Key rotation exists for agents (`/v1/agents/{id}/rotate`); issuance-key and
  platform-key rotation are not yet exposed.
- Single-region, single-file DB; no HA. Nonce/period tables are unbounded
  (add a sweeper for the `nonces` table in production — rows carry `not_after`).
