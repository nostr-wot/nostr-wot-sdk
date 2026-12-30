import type { Event, Filter } from "nostr-tools";
import { getPool, DEFAULT_TIMEOUT_MS } from "../pool";

/** Snapshot the pool before discovery. A synchronous EOSE must also close its subscription. */
function collect(
  pool: ReturnType<typeof getPool>, relays: string[], filter: Filter, timeoutMs: number,
  onEvent: (event: Event) => void, first = false,
): Promise<void> {
  return new Promise((resolve, reject) => {
    let sub: { close(): void } | undefined;
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { sub?.close(); } finally { resolve(); }
    };
    const timer = setTimeout(finish, timeoutMs);
    try {
      sub = pool.subscribeMany(relays, filter, {
        onevent(event) {
          if (settled) return;
          onEvent(event);
          if (first) finish();
        },
        oneose: finish,
      });
      if (settled) sub.close();
    } catch (error) {
      clearTimeout(timer);
      reject(error);
    }
  });
}

export async function fastSingle(
  relays: string[], filter: Filter, timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<Event | null> {
  let result: Event | null = null;
  await collect(getPool(), relays, filter, timeoutMs, event => { result = event; }, true);
  return result;
}

export async function fastNewest(
  relays: string[], filter: Filter, timeoutMs = DEFAULT_TIMEOUT_MS, pool = getPool(),
): Promise<Event | null> {
  let newest: Event | null = null;
  await collect(pool, relays, filter, timeoutMs, event => {
    if (!newest || event.created_at > newest.created_at) newest = event;
  });
  return newest;
}

export async function fastCollect(
  relays: string[], filter: Filter,
  options: { timeoutMs?: number; onEvent?: (e: Event) => void } = {}, pool = getPool(),
): Promise<Event[]> {
  const seen = new Map<string, Event>();
  await collect(pool, relays, filter, options.timeoutMs ?? DEFAULT_TIMEOUT_MS, event => {
    if (seen.has(event.id)) return;
    seen.set(event.id, event);
    options.onEvent?.(event);
  });
  return [...seen.values()];
}
