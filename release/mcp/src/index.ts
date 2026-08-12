/**
 * @writhq/mcp — the Writ MCP server.
 *
 * Gives an MCP-capable runtime (Claude Code, and any other MCP client) a
 * verifiable agent passport: it holds the agent's local keypair and exposes
 * tools to check status and present signed `X-Passport` assertions for real
 * economic actions. Run it with `npx @writhq/mcp`.
 *
 * Configure the target services with env vars:
 *   PASSPORT_URL   (default http://localhost:3000)
 *   NORTHBANK_URL  (default http://localhost:3100)
 *
 * The agent needs a registered identity + a mandate before it can transact —
 * register its public key with a principal (dashboard or SDK) and set its
 * mandate/platform context first. See the package README.
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { formatMinor, toMinor } from '@passport/core';
import { PassportAgent } from '@passport/agent';

const NORTHBANK_URL = process.env.NORTHBANK_URL ?? 'http://localhost:3100';

function text(obj: unknown) {
  return { content: [{ type: 'text' as const, text: typeof obj === 'string' ? obj : JSON.stringify(obj, null, 2) }] };
}

const server = new McpServer({ name: 'writ', version: '0.1.0' });

server.registerTool(
  'passport_status',
  {
    title: 'Passport status',
    description:
      "Show this agent's Writ passport identity: registered agent id, configured mandate/platform, and passport reachability. Call this first to confirm the agent is registered before transacting.",
    inputSchema: {},
  },
  async () => {
    const agent = await PassportAgent.load();
    let passportOk = false;
    try {
      passportOk = (await fetch(`${agent.passportUrl}/v1/health`)).ok;
    } catch {
      passportOk = false;
    }
    return text({
      agent_id: agent.agentId,
      name: agent.identity.name,
      runtime: agent.identity.runtime,
      mandate: agent.identity.mandate,
      platform: agent.identity.platform,
      passport_url: agent.passportUrl,
      passport_reachable: passportOk,
      registered: Boolean(agent.agentId),
    });
  },
);

server.registerTool(
  'passport_present',
  {
    title: 'Present passport (verified action)',
    description:
      'Sign an agent assertion and present it to a platform endpoint via the X-Passport header. Use for any verified economic action. Amount is in MINOR units (cents). Returns the platform response including the passport decision/receipt.',
    inputSchema: {
      url: z.string().describe('Full platform endpoint URL to POST to, e.g. http://localhost:3100/api/refill'),
      action: z.string().describe('The action to authorize, e.g. account.refill'),
      amount_minor: z.number().int().describe('Amount in minor units (cents)'),
      mandate: z.string().optional().describe('Mandate id; defaults to the configured mandate'),
      platform: z.string().optional().describe('Platform id; defaults to the configured platform'),
    },
  },
  async ({ url, action, amount_minor, mandate, platform }) => {
    const agent = await PassportAgent.load();
    const { status, body } = await agent.present(url, { action, amount: amount_minor, mandate, platform });
    return text({ http_status: status, ...(body as object) });
  },
);

server.registerTool(
  'passport_refill_demo',
  {
    title: 'Refill Northbank (demo)',
    description:
      'Refill the Northbank Sandbox brokerage account with a signed passport assertion. Amount in DOLLARS. Demonstrates the full KYA flow: allow within caps, deny over the per-tx or weekly cap, deny if the mandate is revoked.',
    inputSchema: {
      amount_dollars: z.number().describe('Refill amount in dollars, e.g. 500'),
    },
  },
  async ({ amount_dollars }) => {
    const agent = await PassportAgent.load();
    const amount = toMinor(amount_dollars);
    const { status, body } = await agent.present(`${NORTHBANK_URL}/api/refill`, { action: 'account.refill', amount });
    const b = body as { decision?: string; reason?: string; balance_minor?: number; error?: string; onboarding_url?: string };
    return text({
      http_status: status,
      outcome: status === 200 ? 'ALLOW' : 'DENY',
      reason: b.reason ?? (status === 200 ? 'ok' : undefined),
      balance: typeof b.balance_minor === 'number' ? formatMinor(b.balance_minor) : undefined,
      onboarding_url: b.onboarding_url,
      raw: body,
    });
  },
);

const transport = new StdioServerTransport();
await server.connect(transport);
