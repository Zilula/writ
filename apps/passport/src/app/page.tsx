export const dynamic = 'force-dynamic';

export default function Home() {
  return (
    <div>
      <h1>Know Your Agent</h1>
      <p className="sub">
        The neutral attestation layer that resolves any agent action to its chain of agency —
        agent → mandate → principal → liability. Records, not rails.
      </p>

      <div className="card">
        <h2>The chain</h2>
        <pre style={{ marginBottom: 0 }}>{`action  ←  agent      (Ed25519 keypair, runtime metadata)
        ←  mandate    (scope, caps, expiry, revocable)
        ←  principal  (KYC'd human or entity)
        ←  liability`}</pre>
      </div>

      <div className="hero-actions">
        <a href="/principal">
          <span className="t">Principal dashboard →</span>
          <span className="d">Pass sandbox KYC, register an agent, issue &amp; revoke scoped mandates, watch activity.</span>
        </a>
        <a href="/platform">
          <span className="t">Platform dashboard →</span>
          <span className="d">Your API key, the immutable decision log, and one-click audit export.</span>
        </a>
      </div>

      <div className="card" style={{ marginTop: 18 }}>
        <h2>Integrate in ~10 lines</h2>
        <pre style={{ marginBottom: 0 }}>{`import { requireKYA } from '@passport/verify';

app.post('/api/refill',
  requireKYA({ action: 'account.refill', amount: (c) => c.get('amountMinor') }),
  handler,           // only runs for verified agents; fails closed
);`}</pre>
        <p className="hint">
          Anonymous or over-cap traffic gets a <span className="kbd">403 KYA required</span> block page with an
          onboarding link — rejected traffic becomes leads.
        </p>
      </div>
    </div>
  );
}
