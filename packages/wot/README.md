# @nostr-wot/wot

[Online documentation](https://nostrwot.com/docs/sdk/wot) · [Package guide](https://github.com/nostr-wot/nostr-wot-sdk/blob/main/docs/package-guide.md) · [Migrate to v4](https://github.com/nostr-wot/nostr-wot-sdk/blob/main/docs/package-migration.md)

Web-of-Trust distance queries for Nostr. Query the public kind-3 follow graph through an Oracle HTTP API with `WoT`, or build and query a local graph with `WotGraph`. React hooks are separate entry points.

The graph works independently of `nostr-wot-sdk`. If your application already uses [`createClient`](https://nostrwot.com/docs/sdk/core/setup), configure its `trust` option with an Oracle URL or a rooted local graph. The standalone `WoT` class below has its own defaults.

## Which Oracle

[nostr-wot-oracle](https://github.com/nostr-wot/nostr-wot-oracle), the Rust service behind the project's public instance at `https://wot-oracle.mappingbitcoin.com`, which is this package's default. Point `oracle` at your own deployment of that same service to self-host; the base may include a path prefix.

The [Oracle API](https://github.com/nostr-wot/nostr-wot-oracle/blob/main/docs/API.md) uses `GET /distance` and `POST /distance/batch`. The service sees the root public key and targets. Oracle search depth is clamped to 1 through 5.

- A completed search with `hops: null` found no path within that depth in the current graph. A deeper or more complete graph could find one.
- HTTP 404 raises `NotFoundError` for the missing route. Server outages and invalid responses raise `NetworkError`. Batch methods now reject on failure, so callers can distinguish unavailable data from an unreached target.
- To keep queries local, pass `source: graph.asWoTSource()`. This applies to distance, details, membership, filtering, batches and React hooks. Even with an Oracle URL configured, this instance never queries it. Use a separate instance without a local source if you want to query an Oracle.

## Install

```bash
npm install @nostr-wot/wot nostr-tools
```

## Entry points

| Import path | What's in it | Depends on |
|---|---|---|
| `@nostr-wot/wot` | `WoT` class — vanilla JS API | none beyond peers |
| `@nostr-wot/wot/react` | `<WoTProvider>`, `useWoTInstance`, `useWoT`, `useIsInWoT`, `useBatchWoT` | + `react` (peer) |
| `@nostr-wot/wot/graph` | `WotGraph`: crawl follows, persist to IndexedDB, compute local distances and scores | `nostr-tools` and a relay transport for crawls |
| `@nostr-wot/wot/graph/react` | `WotGraphProvider`, `useDistance`, `useCrawl` and graph hooks | + `react` (peer) |

## Quick start

This example sends two synthetic 64-character hexadecimal identifiers to the public Oracle. Use your own public keys to query a real relationship.

```ts
import { WoT } from "@nostr-wot/wot";

const wot = new WoT({ myPubkey: "a".repeat(64), maxHops: 3 });
try {
  const { distance } = await wot.lookup("b".repeat(64));
  console.log(distance === null ? "No path within three hops" : { hops: distance });
} catch (error) {
  console.error("Trust lookup unavailable", error);
}
```

Set `oracle` to choose another endpoint. Pass `maxHops`, `timeout` in milliseconds or a cancellation `signal` as query options. A single remote lookup supports `includeBridges` to request meeting nodes along the search.

## API surface

| Method | Result |
| --- | --- |
| `lookup(target, options?)` | One object containing `pubkey`, `distance` and available `details`, using one query. |
| `lookupBatch(targets, options?)` | JSON-ready array of the same objects, preserving order and repeated targets. |
| `getDistance(target, options?)` | A hop count or `null` if the search did not reach the target. |
| `getDetails(target, options?)` | Hop count and path count, optional mutual follow and bridges, or `null` if unreached. |
| `isInMyWoT(target, options?)` | Whether the target was reached within the requested depth. |
| `getDistanceBetween(from, to, options?)` | Distance between two keys. With a local source, `from` must match its known root. |
| `batchCheck(targets, options?)` | A Map keyed by target containing `pubkey`, `distance` and `inWoT`. |
| `getDistanceBatch(targets, options?)` | Object keyed by target with distances, or hop and path counts when `includePaths` is true. |
| `filterByWoT(pubkeys, options?)` | Public keys reached within the requested depth. |
| `getMyPubkey()`, `getOracle()` | The configured public key and Oracle URL. |

All batch distance methods use bounded requests of up to 100 targets per POST in Oracle mode. With a custom local source that only reports distance, `lookup` returns `details: null`. Explicit path-count requests on a reached target require a source implementing `getDetails`. The built-in graph adapter provides this capability.

## React

Install React and mount one provider. The feed keeps author names visible while the Oracle is unavailable.

```tsx
import { WoTProvider, useBatchWoT } from "@nostr-wot/wot/react";

export function App({ myPubkey, authors }: { myPubkey: string; authors: string[] }) {
  return (
    <WoTProvider options={{ myPubkey, maxHops: 3 }}>
      <Feed authors={authors} />
    </WoTProvider>
  );
}

function Feed({ authors }: { authors: string[] }) {
  const { results, loading, error } = useBatchWoT(authors);
  if (loading) return <p>Checking follow distance…</p>;
  return (
    <>
      {error && <p>Trust lookup unavailable. Showing all authors.</p>}
      {authors.map(pk => error || results.get(pk.toLowerCase())?.inWoT
        ? <p key={pk}>{pk}</p>
        : null)}
    </>
  );
}
```

`useWoT` reads distance and details together. `useIsInWoT` checks membership. Check each hook’s `loading` and `error` fields before interpreting the result. `useWoTInstance()` provides the same client for direct calls.

## Local graph

```bash
npm install @nostr-wot/wot nostr-tools
```

```ts
import { WotGraph } from "@nostr-wot/wot/graph";

export async function localDistance(myPubkey: string, targetPubkey: string) {
  const graph = new WotGraph({ namespace: "myapp:" + myPubkey, relays: ["wss://relay.damus.io"] });
  try {
    await graph.load();
    await graph.crawl(myPubkey, { maxHops: 2 });
    return graph.getDistance(targetPubkey, 2);
  } finally {
    graph.destroy();
  }
}
```

`load()` reads the saved graph. Only the explicit crawl contacts relays. Graphs are origin-scoped in IndexedDB or held in memory where IndexedDB is unavailable. A crawl can be partial. See the [local graph guide](https://nostrwot.com/docs/sdk/wot/local-graph) and [complete graph API](https://github.com/nostr-wot/nostr-wot-sdk/blob/main/docs/modules/graph.md) for integration details.

## License

GNU General Public License version 3 only (`GPL-3.0-only`) — see [LICENSE](LICENSE) and [NOTICE](NOTICE).
