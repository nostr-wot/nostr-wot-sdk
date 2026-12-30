import { afterEach, describe, expect, it, vi } from 'vitest';
import { nip19 } from 'nostr-tools';
import { createTrust, type TrustSource } from '../../src/client/trust';

const from = 'a'.repeat(64);
const to = 'b'.repeat(64);
const other = 'c'.repeat(64);
const oracle = 'https://example.test/api';
const lifetime = new AbortController().signal;

function source() {
  return {
    getRoot: () => from,
    getDistance: (key: string): number | null => key === to ? 2 : null,
    isInMyWoT: (key: string) => key === to,
    filterByWoT: (keys: string[]) => keys.filter(key => key === to),
  };
}

function distance(key: string) {
  return { from, to: key, hops: key === to ? 2 : null, path_count: key === to ? 3 : 0, mutual_follow: false };
}

function post(_url: string, init: RequestInit) {
  const { targets } = JSON.parse(String(init.body)) as { targets: string[] };
  return Response.json({ from, results: targets.map(distance) });
}

afterEach(() => vi.unstubAllGlobals());

describe('trust source selection', () => {
  it('requires an explicit trust source and rejects ambiguous or invalid configuration', async () => {
    const http = vi.fn();
    vi.stubGlobal('fetch', http);
    const trust = createTrust(undefined, lifetime);
    await expect(trust.distance({ from, to })).rejects.toMatchObject({ code: 'TRUST_NOT_CONFIGURED' });
    for (const options of [
      { oracle, local: source(), root: from }, { oracle: undefined }, { oracle: 'wss://example.test' },
      { oracle, timeout: 0 }, { local: null, root: from }, { oracle: oracle + '?key=1' },
    ]) {
      expect(() => createTrust(options as TrustSource, lifetime)).toThrow(expect.objectContaining({ code: 'INVALID_TRUST_SOURCE' }));
    }
    expect(http).not.toHaveBeenCalled();
  });

  it('snapshots local configuration, enforces its root and never contacts an Oracle', async () => {
    const http = vi.fn();
    vi.stubGlobal('fetch', http);
    const local = source();
    const config = { root: String(nip19.npubEncode(from)), local };
    const trust = createTrust(config, lifetime);
    config.root = other;
    config.local = source();
    config.local.getDistance = () => 4;
    await expect(trust.distance({ from, to: nip19.npubEncode(to) })).resolves.toEqual({
      target: to, status: 'found', hops: 2, source: 'local', maxHops: 3,
    });
    await expect(trust.distance({ from, to, maxHops: 1 })).resolves.toEqual({
      target: to, status: 'unreached', source: 'local', maxHops: 1,
    });
    await expect(trust.batch({ from: other, targets: [to] })).rejects.toMatchObject({ code: 'TRUST_ROOT_MISMATCH' });
    local.getRoot = () => other;
    await expect(trust.distance({ from, to })).rejects.toMatchObject({ code: 'TRUST_ROOT_MISMATCH' });
    expect(http).not.toHaveBeenCalled();
  });

  it('isolates a failing local read from the rest of the batch', async () => {
    const local = source();
    local.getDistance = key => {
      if (key === other) throw new Error('private diagnostic');
      return 2;
    };
    const trust = createTrust({ local, root: from }, lifetime);
    const rows = await trust.batch({ from, targets: [to, other, to] });
    expect(rows.map(row => row.status)).toEqual(['found', 'unavailable', 'found']);
    expect(rows[1]).toEqual({ status: 'unavailable', target: other, maxHops: 3, source: 'local',
      error: { code: 'LOCAL_UNAVAILABLE', retryable: false } });
  });

  it('stops if the graph root changes mid-batch', async () => {
    const local = source();
    local.getDistance = () => {
      local.getRoot = () => other;
      return 1;
    };
    const trust = createTrust({ local, root: from }, lifetime);
    await expect(trust.batch({ from, targets: [to, other] })).rejects.toMatchObject({ code: 'TRUST_ROOT_MISMATCH' });
  });

  it('validates a whole batch before sending any data', async () => {
    const http = vi.fn();
    vi.stubGlobal('fetch', http);
    const trust = createTrust({ oracle }, lifetime);
    for (const maxHops of [0, -1, 1.5, 6, Infinity]) {
      await expect(trust.distance({ from, to, maxHops })).rejects.toMatchObject({ code: 'INVALID_MAX_HOPS' });
    }
    for (const targets of [[], Array(10001).fill(to)]) {
      await expect(trust.batch({ from, targets })).rejects.toMatchObject({ code: 'INVALID_TARGETS' });
    }
    await expect(trust.batch({ from, targets: [...Array(100).fill(to), 'bad key'] })).rejects.toThrow();
    expect(http).not.toHaveBeenCalled();
  });
});

describe('trust results', () => {
  it('uses the configured Oracle and returns the effective depth and path count', async () => {
    const http = vi.fn(async (_url: string, _init: RequestInit) => Response.json(distance(to)));
    vi.stubGlobal('fetch', http);
    const config = { oracle };
    const trust = createTrust(config, lifetime);
    config.oracle = 'https://changed.test';
    await expect(trust.distance({ from: nip19.npubEncode(from), to: to.toUpperCase(), maxHops: 2 })).resolves.toEqual({
      status: 'found', target: to, hops: 2, paths: 3, source: 'oracle', maxHops: 2,
    });
    expect(http.mock.calls[0][0]).toBe(oracle + '/distance?from=' + from + '&to=' + to + '&max_hops=2');
  });

  it('serializes ordered duplicate targets with one bounded POST per group and retains completed groups', async () => {
    const http = vi.fn(post).mockImplementationOnce(post).mockImplementationOnce(() => new Response('', { status: 503 }));
    vi.stubGlobal('fetch', http);
    const targets = [...Array(200).fill(to), other, to];
    const trust = createTrust({ oracle }, lifetime);
    const rows = JSON.parse(JSON.stringify(await trust.batch({ from, targets })));
    expect(rows.map((row: { target: string }) => row.target)).toEqual(targets);
    expect(rows[99].status).toBe('found');
    expect(rows[100]).toEqual({ status: 'unavailable', target: to, maxHops: 3, source: 'oracle',
      error: { code: 'ORACLE_UNAVAILABLE', retryable: true } });
    expect(rows[199].status).toBe('unavailable');
    expect(rows[200]).toEqual({ target: other, status: 'unreached', source: 'oracle', maxHops: 3 });
    expect(rows[201].paths).toBe(3);
    expect(http.mock.calls.map(([, init]) => [init.method, JSON.parse(String(init.body)).targets.length]))
      .toEqual([['POST', 100], ['POST', 100], ['POST', 2]]);
  });

  it('treats malformed replies as unavailable rather than a negative trust decision', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ from, to, results: [] })));
    const trust = createTrust({ oracle }, lifetime);
    await expect(trust.distance({ from, to })).resolves.toMatchObject({ status: 'unavailable' });
    await expect(trust.batch({ from, targets: [to] })).resolves.toMatchObject([{ status: 'unavailable' }]);
  });

  it.each([[503, true], [429, true], [404, false], [403, false]] as const)(
    'marks HTTP %i as unavailable without exposing the queried URL', async (status, retryable) => {
      vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status })));
      const trust = createTrust({ oracle }, lifetime);
      const expected = { status: 'unavailable', target: to, maxHops: 3, source: 'oracle',
        error: { code: 'ORACLE_UNAVAILABLE', retryable } };
      await expect(trust.distance({ from, to })).resolves.toEqual(expected);
      await expect(trust.batch({ from, targets: [to] })).resolves.toEqual([expected]);
    });
});

describe('trust cancellation', () => {
  function hangUntilCancelled() {
    const http = vi.fn((_url: string, init: RequestInit) => new Promise<Response>((_resolve, reject) => {
      const signal = init.signal!;
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    }));
    vi.stubGlobal('fetch', http);
    return http;
  }

  it('stops an outstanding batch and does not dispatch the next group on client close', async () => {
    const http = hangUntilCancelled();
    const owner = new AbortController();
    const trust = createTrust({ oracle }, owner.signal);
    const pending = trust.batch({ from, targets: Array(101).fill(to), signal: new AbortController().signal });
    owner.abort();
    await expect(pending).rejects.toMatchObject({ code: 'CLIENT_CLOSED' });
    await expect(trust.distance({ from, to })).rejects.toMatchObject({ code: 'CLIENT_CLOSED' });
    expect(http).toHaveBeenCalledTimes(1);
  });

  it('distinguishes a caller abort from timeout without closing the client', async () => {
    const http = hangUntilCancelled();
    const controller = new AbortController();
    const trust = createTrust({ oracle, timeout: 5 }, lifetime);
    const pending = trust.distance({ from, to, signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    await expect(trust.distance({ from, to })).resolves.toMatchObject({
      status: 'unavailable', error: { code: 'ORACLE_TIMEOUT', retryable: true },
    });
    expect(http).toHaveBeenCalledTimes(2);
  });
});
