# Integrate as a platform

Add one middleware in front of the routes agents call. It verifies the full chain of agency in one round trip and **fails closed** — so you can accept agent-originated volume you'd otherwise reject as fraud.

## Install & get keys

Create a platform (`plt_…`) in the platform dashboard and mint an API key. The key authenticates your server-to-server calls to `/v1/verify`. Then install the middleware:

```bash
npm i @writhq/verify
```

The package ships `requireKYA` (Hono), `requireKYAExpress` (Express), and the framework-agnostic `evaluateRequest` + `KYAClient` for everything else. Set `PLATFORM_API_KEY` and `PASSPORT_URL` (defaults to `http://localhost:3000` for local dev) in your environment, or pass `apiKey` / `passportUrl` explicitly.

## The `requireKYA` middleware

Guard a route by naming the action it performs. The middleware reads the `X-Passport` header, calls verify, and either attaches the resolved chain to the request or short-circuits with a deny / 403. Roughly ten lines to integrate:

```ts
import { requireKYA } from "@writhq/verify";

// Accept agent traffic — one round trip, fails closed.
app.post(
  "/api/refill",
  requireKYA({
    action: "account.refill",
    // Bind the REAL transaction amount (minor units) into the verify call,
    // so per-tx and period caps are enforced against what actually moves.
    amount: async (c) => {
      const body = await c.req.json().catch(() => ({}));
      return Number(body.amount_minor ?? 0);
    },
  }),
  async (c) => {
    const { chain, verification_id } = c.get("kya");
    await accounts.refill(await c.req.json());
    return c.json({ ok: true, principal: chain.principal });
  }
);
```

> **Amount binding.** The `amount` resolver is required and returns **minor units**. The middleware binds it into the verify call, so the passport enforces per-tx and period caps against the *real* amount — never a client-declared one.

## Options

| Option | Type | Description |
|---|---|---|
| `action` | `string` | Required. The scope action this route performs, e.g. `account.refill`. |
| `amount` | `(ctx) => number` | Required. Resolver for the transaction amount in **minor units**. |
| `currency` | `string` | Expected currency. Defaults to `"USD"`. |
| `onboardingUrl` | `string` | Where blocked/anonymous traffic is sent to get a passport. Defaults to `{passportUrl}/onboarding`. |
| `passportUrl` | `string` | Base URL of the passport service. Defaults to env `PASSPORT_URL`, else `http://localhost:3000`. |
| `apiKey` | `string` | Your platform API key for `/v1/verify`. Defaults to env `PLATFORM_API_KEY`. |

There is no `failOpen`. The middleware always fails **closed** — a missing header, a deny, or an unreachable passport all block the request. To customize the deny response, wrap the framework-agnostic `evaluateRequest` instead of the adapter.

## The 403 "KYA required" block page

When a request arrives with no `X-Passport` header — an anonymous agent — the middleware never runs your handler. It returns a structured 403 with an onboarding link, so rejected traffic becomes a lead instead of a dead end.

```json
{
  "error": "KYA required",
  "message": "This action requires a verified agent passport.",
  "reason": "missing_passport",
  "onboarding_url": "https://passport-production-f136.up.railway.app/onboarding"
}
```

Point `onboarding_url` at your co-branded onboarding flow. The funnel:

```mermaid
flowchart LR
    A["anonymous agent"] --> B["403 · KYA required + onboarding_url"]
    B --> C["principal onboards — KYC → prn_ · key → agt_"]
    C --> D["mandate issued — scope + caps → mnd_"]
    D --> E["verified buyer — allow · co-signed receipts"]
```

## Verify API

The middleware calls this for you, but here is the raw contract for custom integrations. One round trip.

```
POST /v1/verify
```

**Request** — the raw agent assertion plus your platform context:

```json
{
  "assertion": "<JWS signed by the agent key>",
  "platform_id": "plt_northbank",
  "action": "account.refill",
  "amount": 50000,
  "currency": "USD"
}
```

**Response** — a decision, the resolved chain (attributes only), a verification id, and a signed receipt:

```json
{
  "decision": "allow",
  "reason": "ok",
  "chain": {
    "principal": { "type": "individual", "country": "US", "kyc": "verified", "accredited": true },
    "agent": { "id": "agt_9f…", "name": "treasury-bot", "runtime": "claude-code" },
    "mandate": { "id": "mnd_tr7…", "remaining_this_period": 150000 }
  },
  "verification_id": "vrf_9c1…",
  "receipt": "<JWS signed by passport>"
}
```

> **Selective disclosure.** You receive **attributes** — KYC level, country, an accreditation flag — never the principal's identity documents, unless the mandate grants disclosure or a lawful request compels it. Subject access, correction, and dispute flows are first-class and FCRA-shaped.

## The check pipeline

On every verify the passport runs, in order — first failure decides:

```mermaid
flowchart TD
    IN["POST /v1/verify"] --> C1{"1 · signature verifies?"}
    C1 -->|no| D1["deny · unknown_agent"]
    C1 -->|yes| C2{"2 · fresh? ts ±120s · nonce unused"}
    C2 -->|no| D2["deny · replay"]
    C2 -->|yes| C3{"3 · mandate live?"}
    C3 -->|no| D3["deny · mandate_revoked / expired"]
    C3 -->|yes| C4{"4 · in scope? action · platform"}
    C4 -->|no| D4["deny · out_of_scope"]
    C4 -->|yes| C5{"5 · under caps? per-tx · period"}
    C5 -->|no| D5["deny · per_tx_cap / period_cap"]
    C5 -->|yes| C6{"6 · KYC current?"}
    C6 -->|no| D6["deny · kyc_lapsed"]
    C6 -->|yes| C7{"7 · sanctions clear?"}
    C7 -->|no| D7["deny · sanctions_hit"]
    C7 -->|yes| OK["ALLOW — chain + signed receipt · vrf_"]
```

1. **Agent signature** — the assertion verifies against the registered agent public key.
2. **Replay** — timestamp within a ±120s window and the nonce is single-use.
3. **Mandate liveness** — active, not expired, not revoked (a live check — revocation is instant).
4. **Scope** — the mandate covers this action, amount, and platform.
5. **Period counters** — cumulative spend this period stays under the cap (we maintain the counters).
6. **KYC status** — the principal's KYC has not lapsed.
7. **Sanctions** — screen passes (stub interface in the alpha).

## Decision reasons

`ok` · `mandate_revoked` · `per_tx_cap` · `period_cap` · `kyc_lapsed` · `unknown_agent` · `replay` · `out_of_scope` · `expired` · `sanctions_hit`

`allow` always carries `ok`. Any other reason accompanies a `deny`. The list is open — treat unknown reasons as a deny.

## Countersigning

After you execute the action, countersign the verification. A record signed by *both* sides — the passport's receipt plus your platform key — is nearly incontestable. This is the evidence-layer law, on from day zero.

```
POST /v1/verifications/{id}/countersign
```

```json
{
  "outcome": "executed",
  "platform_ref": "txn_88f2…",
  "platform_sig": "<JWS signed by your platform key>"
}
// → { "id": "vrf_9c1…", "cosigned": true }
```

## Audit export

Every decision is an immutable, signed `vrf_…` record. Export the log for reconciliation, dispute handling, or compliance review:

```
GET /v1/verifications?since=&platform_id=
```

The platform dashboard renders the same decision log with API-key management alongside it.

---

Next: [For agents →](agents.md)
