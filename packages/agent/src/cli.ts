#!/usr/bin/env -S npx tsx
import { Command } from 'commander';
import { formatMinor, toMinor } from '@passport/core';
import { PassportAgent } from './index.js';

const program = new Command();
program.name('passport-agent').description('Onbehalf — agent SDK CLI').version('0.1.0');

function passportUrl(opts: { passport?: string }): string {
  return opts.passport ?? process.env.PASSPORT_URL ?? 'http://localhost:3000';
}

program
  .command('init')
  .description('Create (or show) the local agent keypair and print its public key for registration')
  .option('--name <name>', 'agent name', 'treasury-bot')
  .option('--runtime <runtime>', 'runtime label', 'claude-code')
  .action(async (opts) => {
    const agent = await PassportAgent.load({ name: opts.name, runtime: opts.runtime });
    console.log('agent id     :', agent.agentId ?? '(not registered yet)');
    console.log('name         :', agent.identity.name);
    console.log('runtime      :', agent.identity.runtime);
    console.log('public jwk   :', JSON.stringify(agent.publicJwk));
  });

program
  .command('register')
  .description('Register this agent under a principal (principal secret required)')
  .requiredOption('--principal-secret <secret>', 'principal API secret')
  .option('--passport <url>', 'passport base url')
  .option('--name <name>', 'agent name', 'treasury-bot')
  .option('--runtime <runtime>', 'runtime label', 'claude-code')
  .action(async (opts) => {
    const agent = await PassportAgent.load({ passportUrl: passportUrl(opts), name: opts.name, runtime: opts.runtime });
    const res = await fetch(`${passportUrl(opts)}/v1/agents`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${opts.principalSecret}` },
      body: JSON.stringify({ name: opts.name, runtime: opts.runtime, public_jwk: agent.publicJwk }),
    });
    const body = (await res.json()) as { id?: string; error?: string };
    if (!res.ok || !body.id) {
      console.error('registration failed:', body.error ?? res.status);
      process.exit(1);
    }
    agent.setAgentId(body.id);
    console.log('registered as', body.id);
  });

program
  .command('use')
  .description('Set the mandate + platform this agent presents against')
  .requiredOption('--mandate <id>', 'mandate id (mnd_...)')
  .requiredOption('--platform <id>', 'platform id (plt_...)')
  .action(async (opts) => {
    const agent = await PassportAgent.load();
    agent.setContext({ mandate: opts.mandate, platform: opts.platform });
    console.log('context set: mandate', opts.mandate, 'platform', opts.platform);
  });

program
  .command('status')
  .description('Show the local agent identity and configured context')
  .action(async () => {
    const agent = await PassportAgent.load();
    console.log(JSON.stringify({ agentId: agent.agentId, name: agent.identity.name, runtime: agent.identity.runtime, mandate: agent.identity.mandate, platform: agent.identity.platform, passportUrl: agent.passportUrl }, null, 2));
  });

program
  .command('refill')
  .description('Refill the Northbank demo account (presents a signed assertion)')
  .requiredOption('--amount <dollars>', 'amount in dollars, e.g. 500')
  .option('--url <url>', 'northbank base url', process.env.NORTHBANK_URL ?? 'http://localhost:3100')
  .action(async (opts) => {
    const agent = await PassportAgent.load();
    const amount = toMinor(opts.amount);
    const { status, body } = await agent.present(`${opts.url}/api/refill`, { action: 'account.refill', amount });
    console.log('HTTP', status);
    console.log(JSON.stringify(body, null, 2));
    if (status === 200) {
      const b = body as { balance_minor?: number };
      if (typeof b.balance_minor === 'number') console.log('new balance:', formatMinor(b.balance_minor));
    }
  });

program.parseAsync(process.argv);
