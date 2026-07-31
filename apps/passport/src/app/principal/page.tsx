'use client';

import { useCallback, useEffect, useState } from 'react';

const SESSION_KEY = 'passport.principal';

function money(minor: number): string {
  return `$${(minor / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
function toMinor(dollars: string): number {
  return Math.round(Number(dollars.replace(/[$,\s]/g, '')) * 100);
}

interface Session { id: string; secret: string; }
interface Dashboard {
  principal: { id: string; name: string; type: string; country: string; kyc: string; accredited: boolean };
  agents: { id: string; name: string; runtime: string; status: string }[];
  mandates: { id: string; agent: string; status: string; expiresAt: string; scopes: Scope[] }[];
  activity: { id: string; createdAt: string; platform: string; agent: string | null; action: string; amount: number; currency: string; decision: string; reason: string; countersigned: boolean }[];
}
interface Scope { action: string; max_amount_per_tx: number; max_amount_per_period: number; period: string; currency: string; platforms: string[] }

export default function PrincipalDashboard() {
  const [session, setSession] = useState<Session | null>(null);
  const [data, setData] = useState<Dashboard | null>(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  useEffect(() => {
    const raw = typeof window !== 'undefined' ? localStorage.getItem(SESSION_KEY) : null;
    if (raw) setSession(JSON.parse(raw));
  }, []);

  const load = useCallback(async (s: Session) => {
    setErr('');
    const res = await fetch(`/v1/principals/${s.id}/dashboard`, { headers: { authorization: `Bearer ${s.secret}` } });
    if (!res.ok) { setErr('session invalid — sign out and start again'); return; }
    setData(await res.json());
  }, []);

  useEffect(() => { if (session) void load(session); }, [session, load]);

  function persist(s: Session | null) {
    if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
    else localStorage.removeItem(SESSION_KEY);
    setSession(s);
    setData(null);
  }

  if (!session) return <CreatePrincipal onCreated={persist} setErr={setErr} err={err} />;
  if (!data) return <div className="card">Loading… {err && <span className="err">{err}</span>}</div>;

  const authed = { authorization: `Bearer ${session.secret}`, 'content-type': 'application/json' };
  const p = data.principal;

  async function runKyc() {
    setMsg(''); setErr('');
    const res = await fetch(`/v1/principals/${session!.id}/kyc`, { method: 'POST', headers: authed, body: JSON.stringify({ sandboxOutcome: 'verified' }) });
    if (res.ok) { setMsg('KYC verified (sandbox).'); void load(session!); } else setErr('KYC failed');
  }
  async function revoke(id: string) {
    if (!confirm(`Revoke ${id}? The next verify denies immediately.`)) return;
    const res = await fetch(`/v1/mandates/${id}/revoke`, { method: 'POST', headers: authed });
    if (res.ok) { setMsg(`Revoked ${id}.`); void load(session!); } else setErr('revoke failed');
  }

  return (
    <div>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div>
          <h1>Principal dashboard</h1>
          <p className="sub" style={{ marginBottom: 8 }}>{p.name} · <span className="mono">{p.id}</span></p>
        </div>
        <button className="ghost" onClick={() => persist(null)}>Sign out</button>
      </div>

      {msg && <p className="ok-msg">{msg}</p>}
      {err && <p className="err">{err}</p>}

      <div className="card">
        <h2>Identity &amp; KYC</h2>
        <div className="stat">
          <div className="item"><div className="k">KYC status</div><div className="v"><span className={`pill ${p.kyc === 'verified' ? 'allow' : 'warn'}`}>{p.kyc}</span></div></div>
          <div className="item"><div className="k">Country</div><div className="v">{p.country}</div></div>
          <div className="item"><div className="k">Type</div><div className="v">{p.type}</div></div>
          <div className="item"><div className="k">Accredited</div><div className="v">{p.accredited ? 'yes' : 'no'}</div></div>
        </div>
        {p.kyc !== 'verified' && <button onClick={runKyc}>Run sandbox KYC →</button>}
      </div>

      <div className="grid two">
        <RegisterAgent session={session} onDone={() => { setMsg('Agent registered.'); void load(session); }} setErr={setErr} />
        <IssueMandate session={session} agents={data.agents} onDone={() => { setMsg('Mandate issued.'); void load(session); }} setErr={setErr} />
      </div>

      <div className="card">
        <h2>Agents</h2>
        {data.agents.length === 0 ? <p className="muted">No agents yet. Register one on the left.</p> : (
          <div className="tablewrap"><table>
            <thead><tr><th>Agent</th><th>Name</th><th>Runtime</th><th>Status</th></tr></thead>
            <tbody>{data.agents.map((a) => (
              <tr key={a.id}><td className="mono">{a.id}</td><td>{a.name}</td><td>{a.runtime}</td><td><span className="pill muted">{a.status}</span></td></tr>
            ))}</tbody>
          </table></div>
        )}
      </div>

      <div className="card">
        <h2>Mandates</h2>
        {data.mandates.length === 0 ? <p className="muted">No mandates yet.</p> : (
          <div className="tablewrap"><table>
            <thead><tr><th>Mandate</th><th>Agent</th><th>Scope</th><th className="num">Per-tx</th><th className="num">Per-period</th><th>Status</th><th></th></tr></thead>
            <tbody>{data.mandates.map((m) => { const s = m.scopes[0]; return (
              <tr key={m.id}>
                <td className="mono">{m.id}</td>
                <td className="mono">{m.agent}</td>
                <td>{s?.action} @ {s?.platforms.join(', ')}</td>
                <td className="num">{s ? money(s.max_amount_per_tx) : '—'}</td>
                <td className="num">{s ? `${money(s.max_amount_per_period)}/${s.period}` : '—'}</td>
                <td><span className={`pill ${m.status === 'active' ? 'allow' : 'deny'}`}>{m.status}</span></td>
                <td>{m.status === 'active' && <button className="danger" style={{ marginTop: 0, padding: '4px 10px' }} onClick={() => revoke(m.id)}>Revoke</button>}</td>
              </tr>
            ); })}</tbody>
          </table></div>
        )}
      </div>

      <div className="card">
        <h2>Activity</h2>
        {data.activity.length === 0 ? <p className="muted">No verifications yet. Run <span className="kbd">npm run demo</span>.</p> : (
          <div className="tablewrap"><table>
            <thead><tr><th>When</th><th>Platform</th><th>Action</th><th className="num">Amount</th><th>Decision</th><th>Reason</th><th>Co-signed</th></tr></thead>
            <tbody>{data.activity.map((v) => (
              <tr key={v.id}>
                <td className="mono">{new Date(v.createdAt).toLocaleTimeString()}</td>
                <td className="mono">{v.platform}</td>
                <td>{v.action}</td>
                <td className="num">{money(v.amount)}</td>
                <td><span className={`pill ${v.decision}`}>{v.decision}</span></td>
                <td className="mono">{v.reason}</td>
                <td>{v.countersigned ? '✓' : '—'}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </div>
    </div>
  );
}

function CreatePrincipal({ onCreated, setErr, err }: { onCreated: (s: Session) => void; setErr: (s: string) => void; err: string }) {
  const [name, setName] = useState('Alice Chen');
  const [country, setCountry] = useState('US');
  const [accredited, setAccredited] = useState(true);
  const [busy, setBusy] = useState(false);
  const [loginId, setLoginId] = useState('');
  const [loginSecret, setLoginSecret] = useState('');

  async function create() {
    setBusy(true); setErr('');
    const res = await fetch('/v1/principals', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, country, accredited, kyc: { sandboxOutcome: 'verified' } }) });
    setBusy(false);
    if (!res.ok) { setErr('could not create principal'); return; }
    const b = await res.json();
    onCreated({ id: b.id, secret: b.secret });
  }

  return (
    <div>
      <h1>Principal onboarding</h1>
      <p className="sub">Create a KYC&apos;d principal — the accountable party behind an agent. Sandbox KYC auto-verifies.</p>
      <div className="grid two">
        <div className="card">
          <h2>New principal</h2>
          <label>Legal name (PII — never disclosed to platforms)</label>
          <input value={name} onChange={(e) => setName(e.target.value)} />
          <div className="row">
            <div style={{ flex: 1 }}><label>Country</label><input value={country} onChange={(e) => setCountry(e.target.value)} maxLength={2} /></div>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '10px 0 4px' }}>
              <input type="checkbox" style={{ width: 'auto' }} checked={accredited} onChange={(e) => setAccredited(e.target.checked)} /> Accredited
            </label>
          </div>
          <button onClick={create} disabled={busy}>{busy ? 'Creating…' : 'Create + run sandbox KYC →'}</button>
          {err && <p className="err">{err}</p>}
        </div>
        <div className="card">
          <h2>Resume a session</h2>
          <p className="hint">Paste a principal id and secret (printed once at creation, or by the demo script).</p>
          <label>Principal id</label>
          <input value={loginId} onChange={(e) => setLoginId(e.target.value)} placeholder="prn_…" />
          <label>Secret</label>
          <input value={loginSecret} onChange={(e) => setLoginSecret(e.target.value)} placeholder="prn_sk_…" />
          <button className="ghost" onClick={() => onCreated({ id: loginId.trim(), secret: loginSecret.trim() })}>Load session</button>
        </div>
      </div>
    </div>
  );
}

function RegisterAgent({ session, onDone, setErr }: { session: Session; onDone: () => void; setErr: (s: string) => void }) {
  const [name, setName] = useState('treasury-bot');
  const [runtime, setRuntime] = useState('claude-code');
  const [jwk, setJwk] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit() {
    setBusy(true); setErr('');
    let parsed: unknown;
    try { parsed = JSON.parse(jwk); } catch { setErr('public_jwk is not valid JSON'); setBusy(false); return; }
    const res = await fetch('/v1/agents', { method: 'POST', headers: { authorization: `Bearer ${session.secret}`, 'content-type': 'application/json' }, body: JSON.stringify({ name, runtime, public_jwk: parsed }) });
    setBusy(false);
    if (res.ok) { setJwk(''); onDone(); } else setErr('agent registration failed');
  }
  return (
    <div className="card">
      <h2>Register agent</h2>
      <p className="hint">The agent runtime prints its public key with <span className="kbd">passport-agent init</span>. Paste it here.</p>
      <div className="row">
        <div style={{ flex: 1 }}><label>Name</label><input value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div style={{ flex: 1 }}><label>Runtime</label><input value={runtime} onChange={(e) => setRuntime(e.target.value)} /></div>
      </div>
      <label>Public JWK</label>
      <textarea value={jwk} onChange={(e) => setJwk(e.target.value)} placeholder='{"kty":"OKP","crv":"Ed25519","x":"…"}' />
      <button onClick={submit} disabled={busy || !jwk}>Register public key →</button>
    </div>
  );
}

function IssueMandate({ session, agents, onDone, setErr }: { session: Session; agents: { id: string; name: string }[]; onDone: () => void; setErr: (s: string) => void }) {
  const [agent, setAgent] = useState('');
  const [action, setAction] = useState('account.refill');
  const [perTx, setPerTx] = useState('1000');
  const [perPeriod, setPerPeriod] = useState('2500');
  const [period, setPeriod] = useState('week');
  const [platform, setPlatform] = useState('plt_northbank');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!agent && agents[0]) setAgent(agents[0].id); }, [agents, agent]);

  async function submit() {
    setBusy(true); setErr('');
    const body = {
      agent,
      scopes: [{ action, max_amount_per_tx: toMinor(perTx), max_amount_per_period: toMinor(perPeriod), period, currency: 'USD', platforms: [platform], purpose: 'trading-capital' }],
      expires_at: new Date(Date.now() + 365 * 24 * 3600 * 1000).toISOString(),
    };
    const res = await fetch('/v1/mandates', { method: 'POST', headers: { authorization: `Bearer ${session.secret}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    setBusy(false);
    if (res.ok) onDone(); else setErr('mandate issuance failed (need a registered agent?)');
  }

  return (
    <div className="card">
      <h2>Issue mandate</h2>
      <label>Agent</label>
      <select value={agent} onChange={(e) => setAgent(e.target.value)}>
        {agents.length === 0 && <option value="">register an agent first</option>}
        {agents.map((a) => <option key={a.id} value={a.id}>{a.name} · {a.id}</option>)}
      </select>
      <div className="row">
        <div style={{ flex: 2 }}><label>Action</label><input value={action} onChange={(e) => setAction(e.target.value)} /></div>
        <div style={{ flex: 2 }}><label>Platform</label><input value={platform} onChange={(e) => setPlatform(e.target.value)} /></div>
      </div>
      <div className="row">
        <div style={{ flex: 1 }}><label>Per-tx ($)</label><input value={perTx} onChange={(e) => setPerTx(e.target.value)} /></div>
        <div style={{ flex: 1 }}><label>Per-period ($)</label><input value={perPeriod} onChange={(e) => setPerPeriod(e.target.value)} /></div>
        <div style={{ flex: 1 }}><label>Period</label>
          <select value={period} onChange={(e) => setPeriod(e.target.value)}><option>day</option><option>week</option><option>month</option></select>
        </div>
      </div>
      <button onClick={submit} disabled={busy || !agent}>Issue signed mandate →</button>
    </div>
  );
}
