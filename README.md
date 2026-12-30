# Nostr WoT SDK

Build Nostr applications in TypeScript with Web of Trust, public profiles, notes, follows and relay subscriptions. Start with a local graph in Node.js 24. This example needs no credentials or network access after installation.

## Measure Nostr follow distance in TypeScript

Alice follows Bob, who follows Carol. Find the two-hop path on a local graph. Change maxHops to 1 to see an unreached result.

```sh
npm install nostr-wot-sdk@4.0.0
```

Save as `quickstart.mts`.

```ts
import { createClient } from 'nostr-wot-sdk';
import { demoGraph } from 'nostr-wot-sdk/testing';

const { source, alice, carol } = demoGraph();
const client = createClient({ trust: source });
try {
  const result = await client.trust.distance({ from: alice, to: carol, maxHops: 2 });
  console.log(result.status === 'found' ? `${result.hops} hops` : result.status);
} finally {
  client.close();
}
```

Run `node quickstart.mts` in the same directory.

Expected result

```text
2 hops
```

## Build an application

- [Measure Nostr follow distance in TypeScript](https://nostrwot.com/sdk/quickstart.md)
- [Read a Nostr profile by npub](https://nostrwot.com/sdk/profile.md)
- [Render trust distance with React](https://nostrwot.com/sdk/react.md)
- [Check several authors in input order](https://nostrwot.com/sdk/batch.md)
- [Handle an unavailable trust graph](https://nostrwot.com/sdk/outage.md)
- [Subscribe to a profile and cancel](https://nostrwot.com/sdk/watch.md)
- [Prepare an unsigned Nostr note](https://nostrwot.com/sdk/prepare.md)
- [Handle a declined signing request](https://nostrwot.com/sdk/signer.md)

Use one client per application or request scope. Supply relay URLs explicitly for public reads. Use a local graph to keep trust queries on the device or configure a remote Oracle that can see the requested keys. Close the client when finished. An application that injects a signer or transport remains responsible for its lifetime.

Use `nostr-wot-sdk/react` in React clients. Install `@nostr-wot/dm` for messaging, `@nostr-wot/wallet` for payments, `@nostr-wot/auth` for HTTP sessions and `@nostr-wot/ui` for login controls. Signer hosts use `@nostr-wot/identity` for account and approval management. Advanced post-quantum support lives in `@nostr-wot/pq`.

## CLI and read-only MCP server

Run `npx -y nostr-wot-sdk@4.0.0 demo --json` for a two-hop result. Search the installed recipes with `npx nostr-wot docs search profile --json`. Launch the stdio MCP server with `npx nostr-wot mcp --demo`. [Configure the four tools](https://github.com/nostr-wot/nostr-wot-sdk/blob/main/docs/agents.md#read-only-mcp-server).

## Resources

- [Documentation](https://nostrwot.com/docs/sdk)
- [Interactive feed example](https://github.com/nostr-wot/nostr-wot-sdk/tree/main/examples/trust-feed)
- [Machine-readable tasks](https://nostrwot.com/sdk/sdk.json)
- [Agent guide](https://nostrwot.com/sdk/llms.txt)
- [Migration guide](https://github.com/nostr-wot/nostr-wot-sdk/blob/main/docs/package-migration.md)
- [Package guide](https://github.com/nostr-wot/nostr-wot-sdk/blob/main/docs/package-guide.md)
- [Agent integration](https://github.com/nostr-wot/nostr-wot-sdk/blob/main/docs/agents.md)

## Run the feed example from source

Use Node.js 24 and npm in a checkout of this repository. Build the packages before running examples or checking snippets.

```sh
npm ci
npm run build
npm run example:build
```

Open `examples/trust-feed/dist/index.html` in a browser. Switch between one and two hops, then simulate a graph outage. The example runs offline and keeps posts visible when distance is unavailable.

## Contribute

Edit the runnable files under [examples/recipes](examples/recipes) and the metadata in [scripts/sdk-docs.mjs](scripts/sdk-docs.mjs). Regenerate both READMEs, the Markdown guides and the machine-readable catalog with `node scripts/sdk-docs.mjs`. Run `node scripts/sdk-docs.mjs --check` to check for stale output and run the recipes against packed packages.

See [contributing](CONTRIBUTING.md) and the [changelog](CHANGELOG.md).

Licensed under [GPL-3.0-only](https://github.com/nostr-wot/nostr-wot-sdk/blob/main/LICENSE). See the [notice](https://github.com/nostr-wot/nostr-wot-sdk/blob/main/NOTICE).
