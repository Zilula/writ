# @writhq/sdk

**Writ — KYA (Know Your Agent). Give your agents authority they can prove.**

The agent-side SDK. It holds an agent's Ed25519 keypair, signs mandate-scoped
assertions, and presents them as the `X-Passport` header so a platform can
resolve the full **chain of agency** on every call:

```
action  ← agent      (this keypair)
        ← mandate    (scope, caps, expiry, revocable)
        ← principal  (KYC'd human or entity)
        ← liability
```

The platform side is [`@writhq/verify`](https://www.npmjs.com/package/@writhq/verify).
Drive the whole flow in one command with
[`npx @writhq/demo`](https://www.npmjs.com/package/@writhq/demo).

## Install

```bash
npm install @writhq/sdk
```

Requires Node 20+. ESM only.

## Quickstart

An agent generates a keypair locally, the **principal** registers its public key
(dashboard or their own backend), then the agent signs and presents assertions.

```ts
import { PassportAgent } from '@writhq/sdk';

// Loads (or creates on first run) the agent's local keypair under
// $PASSPORT_AGENT_HOME (default ./.passport-agent). PASSPORT_URL defaults to
// http://localhost:3000.
const agent = await PassportAgent.load({
  passportUrl: 'https://passport-production-f136.up.railway.app',
  name: 'treasury-bot',
  runtime: 'claude-code',
});

// Hand this public JWK to your principal to register the agent. They return an
// agent id (agt_...); record it so the agent can sign.
console.log(JSON.stringify(agent.publicJwk));
agent.setAgentId('agt_...');

// Point the agent at a mandate + platform (persisted locally).
agent.setContext({ mandate: 'mnd_...', platform: 'plt_northbank' });

// Present a signed, verified action. amount is in MINOR units (cents).
const { status, body } = await agent.present(
  'https://northbank-production.up.railway.app/api/refill',
  { action: 'account.refill', amount: 50_000 }, // $500.00
);
console.log(status, body); // 200 + { decision:'allow', receipt, balance_minor, ... }
```

## Signing without presenting

`sign()` returns the compact JWS you attach yourself as the `X-Passport` header:

```ts
const jws = await agent.sign({ action: 'account.refill', amount: 50_000 });

await fetch('https://platform.example.com/api/refill', {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'x-passport': jws },
  body: JSON.stringify({ amount_minor: 50_000 }),
});
```

## Low-level primitives

The core cryptography is re-exported for direct use (e.g. building your own
onboarding or a headless test — this is exactly what `@writhq/demo` does):

```ts
import { generateKeypair, publicFromPrivate, buildAssertion, verifyAssertion, toMinor, formatMinor } from '@writhq/sdk';

const { publicJwk, privateJwk } = await generateKeypair(); // Ed25519 JWKs
toMinor('$1,000');       // 100000
formatMinor(50000);      // "$500.00"

const jws = await buildAssertion(
  { agent: 'agt_x', mandate: 'mnd_x', action: 'account.refill', amount: 50_000, currency: 'USD', platform: 'plt_northbank' },
  privateJwk,
);
const check = await verifyAssertion(jws, publicJwk); // { valid, payload }
```

## API

- `PassportAgent.load(config?)` — load/create the local identity. Config:
  `{ passportUrl?, name?, runtime? }`.
- `agent.publicJwk` / `agent.agentId` / `agent.identity` — the identity.
- `agent.setAgentId(id)` — record the registered `agt_...` id.
- `agent.setContext({ mandate?, platform? })` — persist demo/default context.
- `agent.sign(args)` → compact JWS. `args`: `{ action, amount, currency?, platform?, mandate? }`.
- `agent.present(url, args)` → `{ status, body }` — sign + POST with the header.
- Primitives: `generateKeypair`, `publicFromPrivate`, `buildAssertion`,
  `verifyAssertion`, `peekAgentId`, `signCompact`, `verifyCompact`,
  `tryVerifyCompact`, `toMinor`, `formatMinor`, `isValidMinor`, `ALG`.
- Types: `JWK`, `KeyPairJWK`, `BuildAssertionInput`, `AssertionPayload`,
  `AssertionCheck`, `VerifyResponse`, `PassportAgentConfig`, `PresentArgs`,
  `AgentIdentity`.

## Notes

- **Amounts are always integer minor units** (cents for USD). Never floats.
- The wire header stays `X-Passport` and the assertion is a compact EdDSA JWS —
  Writ is the human-facing brand for the same protocol.
- Live sandbox: <https://agent-passport-5y8.pages.dev> · Home (soon): writhq.com

## License

MIT © Tundra Industries
