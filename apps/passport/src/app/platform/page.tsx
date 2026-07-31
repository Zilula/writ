'use client';

import { useCallback, useEffect, useState } from 'react';

const KEY_STORE = 'passport.platformKey';

function money(minor: number): string {
  return `$${(minor / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

interface Verification {
  id: string; created_at: string; agent: string | null; mandate: string | null; principal: string | null;
  action: string; amount: number; currency: string; decision: string; reason: string;
  countersig: string | null;
}

export default function PlatformDashboard() {
  const [apiKey, setApiKey] = useState('');
  const [platform, setPlatform] = useState<string | null>(null);
  const [rows, setRows] = useState<Verification[]>([]);
  const [err, setErr] = useState('');
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const saved = localStorage.getItem(KEY_STORE);
    if (saved) setApiKey(saved);
  }, []);

  const load = useCallback(async (key: string) => {
    setErr('');
    const res = await fetch('/v1/verifications?limit=300', { headers: { authorization: `Bearer ${key}` } });
    if (!res.ok) { setErr('unknown API key — check the seeded Northbank key'); setLoaded(true); return; }
    const b = await res.json();
    setPlatform(b.platform);
    setRows(b.verifications);
    setLoaded(true);
    localStorage.setItem(KEY_STORE, key);
  }, []);

  const allow = rows.filter((r) => r.decision === 'allow').length;
  const deny = rows.length - allow;
  const cosigned = rows.filter((r) => r.countersig).length;

  function exportJson() {
    const blob = new Blob([JSON.stringify({ platform, verifications: rows }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `${platform ?? 'platform'}-audit-export.json`; a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div>
      <h1>Platform dashboard</h1>
      <p className="sub">Your API key, the immutable decision log, and a one-click audit export.</p>

      <div className="card">
        <h2>API key</h2>
        <p className="hint">Paste your platform key (Bearer for <span className="kbd">POST /v1/verify</span>). Northbank&apos;s seeded dev key is <span className="kbd">plt_sk_northbank_dev</span>.</p>
        <div className="row">
          <div style={{ flex: 1 }}><input value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="plt_sk_…" /></div>
          <button onClick={() => load(apiKey)} disabled={!apiKey}>Load decision log →</button>
        </div>
        {err && <p className="err">{err}</p>}
        {platform && <p className="ok-msg">Authenticated as <span className="mono">{platform}</span></p>}
      </div>

      {platform && (
        <>
          <div className="card">
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <div className="stat">
                <div className="item"><div className="k">Total</div><div className="v">{rows.length}</div></div>
                <div className="item"><div className="k">Allow</div><div className="v" style={{ color: 'var(--allow)' }}>{allow}</div></div>
                <div className="item"><div className="k">Deny</div><div className="v" style={{ color: 'var(--deny)' }}>{deny}</div></div>
                <div className="item"><div className="k">Co-signed</div><div className="v">{cosigned}</div></div>
              </div>
              <button className="ghost" onClick={exportJson} disabled={rows.length === 0}>Export audit JSON ↓</button>
            </div>
          </div>

          <div className="card">
            <h2>Decision log</h2>
            {rows.length === 0 ? <p className="muted">No decisions yet. Run <span className="kbd">npm run demo</span>.</p> : (
              <div className="tablewrap"><table>
                <thead><tr><th>When</th><th>Verification</th><th>Agent</th><th>Action</th><th className="num">Amount</th><th>Decision</th><th>Reason</th><th>Co-signed</th></tr></thead>
                <tbody>{rows.map((v) => (
                  <tr key={v.id}>
                    <td className="mono">{new Date(v.created_at).toLocaleTimeString()}</td>
                    <td className="mono">{v.id.slice(0, 12)}…</td>
                    <td className="mono">{v.agent ?? '—'}</td>
                    <td>{v.action}</td>
                    <td className="num">{money(v.amount)}</td>
                    <td><span className={`pill ${v.decision}`}>{v.decision}</span></td>
                    <td className="mono">{v.reason}</td>
                    <td>{v.countersig ? '✓ both' : '—'}</td>
                  </tr>
                ))}</tbody>
              </table></div>
            )}
          </div>
        </>
      )}

      {!platform && loaded && !err && <p className="muted">Enter a key to view the log.</p>}
    </div>
  );
}
