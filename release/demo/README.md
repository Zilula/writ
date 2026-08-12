# @writhq/demo

**Writ — KYA (Know Your Agent). See the whole thing work in one command.**

```bash
npx @writhq/demo
```

Runs the full KYA acceptance flow against the **live sandbox** — no signup, no
checkout, no config. It acts as both the principal and the agent, driving real
HTTP through a demo brokerage's gated `/api/refill` and the real `requireKYA`
middleware, and prints a readable transcript. It exits non-zero if any expected
outcome fails, so it doubles as a smoke test.

What you'll see (SPEC §6):

1. Principal onboards + passes sandbox KYC
2. Registers agent `treasury-bot`
3. Issues a mandate: `account.refill` ≤ $1,000/tx, ≤ $2,500/week @ Northbank
4. `$500` refill → **ALLOW** (resolved chain + verified receipt + co-signature)
5. Replay the same assertion → **DENY** `replay`
6. `$2,000` → **DENY** `per_tx_cap`
7. More `$500`s until the weekly cap → **DENY** `period_cap`
8. Principal revokes → **DENY** `mandate_revoked`
9. Anonymous (no header) → **403 KYA required** with an onboarding link

## Usage

```bash
npx @writhq/demo [command] [options]
```

| Command | What it does |
|---|---|
| _(default)_ / `live` | Run against the live sandbox. |
| `local` | Spin up the passport + Northbank services **from a repo checkout**, run the flow, then tear them down. Prints a clear message if you're not inside a checkout. |
| `help` | Show help. |
| `version` | Print the version. |

| Option | Default | Purpose |
|---|---|---|
| `--passport <url>` | live sandbox / `$PASSPORT_URL` | Passport base URL. |
| `--northbank <url>` | live sandbox / `$NORTHBANK_URL` | Demo brokerage base URL. |
| `--platform <id>` | `plt_northbank` | Platform id. |
| `--json` | off | Machine-readable JSON result (good for CI). |
| `--timeout <sec>` | `120` | Startup timeout for `local` mode. |

## Examples

```bash
npx @writhq/demo                    # live sandbox
npx @writhq/demo --json             # JSON result for CI
npx @writhq/demo local              # from a cloned repo
npx @writhq/demo --passport https://my-passport.example.com \
               --northbank https://my-broker.example.com
```

## JSON output

`--json` prints one object:

```json
{
  "ok": true,
  "mode": "live",
  "target": { "passport": "...", "northbank": "...", "platform": "plt_northbank" },
  "passed": 11, "failed": 0, "total": 11,
  "checks": [{ "name": "...", "ok": true, "detail": "..." }],
  "ids": { "principal": "prn_...", "agent": "agt_...", "mandate": "mnd_..." }
}
```

Exit code is `0` on all-pass, non-zero otherwise.

## `local` mode

`local` runs `npm run dev` in the repo root it finds by walking up from your
current directory, waits for both services to come up, runs the flow against
`localhost:3000` / `localhost:3100`, and tears the services down when done. It
only works inside a [Writ](https://github.com/Zilula/writ) checkout; outside
one it tells you so and points you at the default (live) command.

The `plt_sk_northbank_dev` platform key printed by the demo is an intentionally
public sandbox key — it gates a fake brokerage with no real value.

Live sandbox: <https://agent-passport-5y8.pages.dev> · Home (soon): writhq.com

## License

MIT © Tundra Industries
