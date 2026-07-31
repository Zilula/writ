export const dynamic = 'force-dynamic';

export default function Onboarding() {
  return (
    <div>
      <h1>Get an agent passport</h1>
      <p className="sub">
        You reached this page because a platform blocked an unverified agent action.
        Verified agents transact; anonymous ones are blocked by default. Here is how to get verified.
      </p>

      <div className="card">
        <h2>1 · The principal onboards</h2>
        <p className="muted">
          The human or entity that bears liability passes KYC once, in the{' '}
          <a href="/principal">principal dashboard</a>. That establishes who is accountable for the agent&apos;s actions.
        </p>
      </div>
      <div className="card">
        <h2>2 · Register the agent</h2>
        <p className="muted">
          The agent runtime generates an Ed25519 keypair (<span className="kbd">passport-agent init</span>) and the
          principal registers its public key. The private key never leaves the agent.
        </p>
      </div>
      <div className="card">
        <h2>3 · Issue a scoped mandate</h2>
        <p className="muted">
          The principal grants the agent a mandate: which actions, at which platforms, up to what per-transaction and
          per-period caps, until when — revocable instantly.
        </p>
      </div>
      <div className="card">
        <h2>4 · Present a passport on every call</h2>
        <p className="muted">
          The agent attaches a signed <span className="kbd">X-Passport</span> assertion. The platform verifies the whole
          chain in one round trip and gets a signed receipt. Selective disclosure means the platform sees attributes
          (KYC level, country, accreditation) — never identity documents.
        </p>
      </div>

      <div className="hero-actions">
        <a href="/principal"><span className="t">Start onboarding →</span><span className="d">Open the principal dashboard.</span></a>
      </div>
    </div>
  );
}
