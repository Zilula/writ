import { formatMinor } from '@passport/core';

/** Minimal, self-contained Northbank Sandbox UI (no external assets). */
export function page(balanceMinor: number): string {
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Northbank Sandbox</title>
<style>
  :root{--bg:#0b0e13;--panel:#141821;--border:#242b38;--ink:#e9edf4;--muted:#8b95a7;--green:#3fb950;--accent:#6ea8fe}
  *{box-sizing:border-box}
  body{margin:0;background:var(--bg);color:var(--ink);font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,sans-serif}
  .bar{display:flex;align-items:center;gap:10px;padding:16px 28px;border-bottom:1px solid var(--border)}
  .bar .logo{width:22px;height:22px;border-radius:6px;background:linear-gradient(135deg,#2f6fed,#7db1ff)}
  .bar b{font-weight:650;letter-spacing:.2px}
  .bar .tag{font-size:11px;color:var(--muted);border:1px solid var(--border);padding:2px 8px;border-radius:20px}
  .wrap{max-width:640px;margin:48px auto;padding:0 24px}
  .card{background:var(--panel);border:1px solid var(--border);border-radius:14px;padding:28px}
  .lbl{color:var(--muted);font-size:12px;text-transform:uppercase;letter-spacing:.6px}
  .bal{font-size:52px;font-weight:700;font-variant-numeric:tabular-nums;font-family:ui-monospace,Menlo,monospace;margin:6px 0 2px}
  .acct{color:var(--muted);font-family:ui-monospace,Menlo,monospace;font-size:13px}
  .note{margin-top:22px;color:var(--muted);font-size:13px;line-height:1.6}
  .kbd{font-family:ui-monospace,Menlo,monospace;background:#0b0e13;border:1px solid var(--border);border-radius:5px;padding:1px 6px;font-size:12px;color:var(--ink)}
  .dot{display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--green);margin-right:6px;vertical-align:middle}
</style></head>
<body>
  <div class="bar"><span class="logo"></span><b>Northbank</b><span class="tag">Sandbox brokerage</span></div>
  <div class="wrap">
    <div class="card">
      <div class="lbl">Trading account balance</div>
      <div class="bal" id="bal">${formatMinor(balanceMinor)}</div>
      <div class="acct">acct ••••4021 · USD · <span class="dot"></span>gated by Onbehalf (KYA)</div>
      <div class="note">
        This account&apos;s <span class="kbd">POST /api/refill</span> is protected by the real
        <span class="kbd">requireKYA()</span> middleware. Anonymous or over-cap agent traffic is blocked
        with a <span class="kbd">403 KYA required</span>. Verified agents refill and get a co-signed receipt.
        Drive it from Claude Code via the <span class="kbd">passport_refill_demo</span> MCP tool, the
        <span class="kbd">passport-agent refill</span> CLI, or <span class="kbd">npm run demo</span>.
      </div>
    </div>
  </div>
  <script>
    async function tick(){
      try{const r=await fetch('/api/account');const j=await r.json();document.getElementById('bal').textContent=j.balance;}catch(e){}
    }
    setInterval(tick,1500);
  </script>
</body></html>`;
}
