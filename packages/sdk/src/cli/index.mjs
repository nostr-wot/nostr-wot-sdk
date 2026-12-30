#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { demoGraph } from 'nostr-wot-sdk/testing';
import { ClientError } from 'nostr-wot-sdk';
import { operations, version } from './tools.mjs';

const help = `Nostr WoT SDK ${version} · Node 24
  nostr-wot demo [--json]
  nostr-wot docs search "follow distance" [--json]
  nostr-wot trust distance --from KEY --to KEY [--max-hops 2] --oracle https://HOST
  nostr-wot trust batch --from KEY --targets KEY,KEY --oracle https://HOST
  nostr-wot profiles get --pubkey KEY --relay wss://HOST
  nostr-wot mcp [--demo | --oracle https://HOST --relay wss://HOST]

Queries accept --json and --demo. Demo fixtures are offline. Real queries
disclose public keys to the selected host. No key material is required.`;

function usage() {
  throw new ClientError('USAGE', 'Invalid command or options. Run nostr-wot --help.');
}

async function main() {
  const flag = { type: 'boolean' }, text = { type: 'string' };
  let parsed;
  try {
    parsed = parseArgs({allowPositionals:true, options:{
      help:{...flag, short:'h'}, version:flag, json:flag, demo:flag, oracle:text, relay:text,
      from:text, to:text, targets:text, 'max-hops':text, pubkey:text,
    }});
  } catch { usage(); }
  const { values, positionals: words } = parsed;
  if (values.help || !process.argv.slice(2).length) return console.log(help);
  if (values.version) return console.log(version);
  const {oracle, relay, demo, json, 'max-hops':depth, ...args} = values;
  const example = words.length === 1 && words[0] === 'demo';
  const api = operations({oracle, relay, demo: example || demo});
  if (words[0] === 'mcp') {
    if (words.length !== 1 || depth !== undefined || Object.keys(args).length) usage();
    const { serve } = await import('./mcp.mjs');
    return serve(api);
  }
  if (example) {
    if (Object.keys(args).length) usage();
    const {alice, carol} = demoGraph();
    args.from = alice;
    args.to = carol;
  } else if (words.length < 2 || (words.length > 2 && words[0] !== 'docs')) usage();
  const name = example ? 'trust.distance' : words.slice(0,2).join('.');
  if (name === 'docs.search') args.query = words.slice(2).join(' ');
  if (args.targets !== undefined) args.targets = args.targets.split(',');
  if (depth !== undefined) args.maxHops = Number(depth);
  const result = await api.run(name, args);
  if (!json && example) console.log(result.status === 'found' ? result.hops + ' hops' : result.status);
  else console.log(JSON.stringify(result, null, json ? 0 : 2));
}

main().catch(cause => {
  const error = cause instanceof ClientError ? { code:cause.code, message:cause.message } :
    { code:'COMMAND_FAILED', message:'Command failed.' };
  console.error(process.argv.includes('--json') ? JSON.stringify({ error }) : error.code + ' · ' + error.message);
  process.exitCode = 1;
});
