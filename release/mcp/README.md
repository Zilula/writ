# @writhq/mcp

**Writ — KYA (Know Your Agent). A verifiable agent passport, over MCP.**

An [MCP](https://modelcontextprotocol.io) server that gives an MCP-capable
runtime (Claude Code, and any other MCP client) a Writ passport: it holds the
agent's local keypair and exposes tools to check status and present signed
`X-Passport` assertions for real economic actions.

```bash
npx @writhq/mcp
```

## Tools

| Tool | What it does |
|---|---|
| `passport_status` | Show the agent's identity: registered `agt_` id, configured mandate/platform, and whether the passport is reachable. Call this first. |
| `passport_present` | Sign an assertion and present it to any platform endpoint via the `X-Passport` header. Amount in **minor** units (cents). |
| `passport_refill_demo` | Refill the Northbank Sandbox brokerage with a signed assertion. Amount in **dollars**. Demonstrates ALLOW / per-tx DENY / period DENY / revoked DENY. |

## Configure it in Claude Code

Add to your MCP config (e.g. `~/.claude/mcp.json`, or a project `.mcp.json`):

```json
{
  "mcpServers": {
    "writ": {
      "command": "npx",
      "args": ["-y", "@writhq/mcp"],
      "env": {
        "PASSPORT_URL": "http://localhost:3000",
        "NORTHBANK_URL": "http://localhost:3100"
      }
    }
  }
}
```

## Generic MCP client

Any stdio MCP client can launch it:

```json
{
  "command": "npx",
  "args": ["-y", "@writhq/mcp"],
  "env": { "PASSPORT_URL": "https://passport-production-f136.up.railway.app" }
}
```

## Configuration

| Env var | Default | Purpose |
|---|---|---|
| `PASSPORT_URL` | `http://localhost:3000` | Passport service base URL. |
| `NORTHBANK_URL` | `http://localhost:3100` | Demo brokerage base URL (for `passport_refill_demo`). |
| `PASSPORT_AGENT_HOME` | `./.passport-agent` | Where the agent keypair + context are stored. |

## Before it can transact

The agent needs a **registered identity** and a **mandate** first. Either:

- run [`@writhq/sdk`](https://www.npmjs.com/package/@writhq/sdk) /
  `passport-agent` CLI to create the keypair, have a principal register the
  public key, and set the mandate/platform context; **or**
- run the repo's `npm run seed`, which provisions a KYC'd principal, registers
  the agent, issues the Northbank mandate, and wires the context in one step.

Then `passport_status` will show `registered: true` and
`passport_refill_demo` will run the full ALLOW/DENY flow. The keystore is shared
with `@writhq/sdk` (same `PASSPORT_AGENT_HOME`), so seeding once wires both.

To see the entire flow end to end without any setup, run
[`npx @writhq/demo`](https://www.npmjs.com/package/@writhq/demo) against the live
sandbox.

Live sandbox: <https://agent-passport-5y8.pages.dev> · Home (soon): writhq.com

## License

MIT © Tundra Industries
