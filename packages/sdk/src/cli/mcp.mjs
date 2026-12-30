import { once } from 'node:events';

const versions = ['2025-11-25', '2025-06-18'];
const maxLineBytes = 64 * 1024;
const maxCalls = 8;
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const validId = value => typeof value === 'string' || Number.isSafeInteger(value);

// Cap memory even if a client never sends a newline. After an oversized
// message, discard through the delimiter before accepting another request.
async function* frames(input) {
  const line = Buffer.alloc(maxLineBytes);
  let size = 0;
  for await (const chunk of input) {
    let start = 0;
    while (start < chunk.length) {
      const newline = chunk.indexOf(10, start);
      const end = newline === -1 ? chunk.length : newline;
      if (size + end - start <= maxLineBytes) chunk.copy(line, size, start, end);
      size += end - start;
      if (newline === -1) break;
      if (size) yield size <= maxLineBytes ? line.subarray(0, size) : null;
      size = 0;
      start = end + 1;
    }
  }
}

export async function serve({ tools, run, version }) {
  const { stdin, stdout } = process;
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const active = new Map();
  let phase = 'initial';

  function stop() {
    phase = 'closed';
    for (const controller of active.values()) controller.abort();
    stdin.destroy();
  }

  function send(id, body) {
    if (phase !== 'closed') stdout.write(JSON.stringify({ jsonrpc: '2.0', id, ...body }) + '\n');
  }

  const fail = (id, code, message) => send(id, { error: { code, message } });

  async function invoke(id, { name, arguments: args = {} }) {
    const controller = new AbortController();
    active.set(id, controller);
    try {
      const data = await run(name, args, controller.signal);
      if (!controller.signal.aborted) {
        send(id, { result: { structuredContent: data, content: [{ type: 'text', text: JSON.stringify(data) }] } });
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      // Only the tool boundary supplies sanitized, coded errors.
      const detail = error instanceof Error && typeof error.code === 'string'
        ? { code: error.code, message: error.message }
        : { code: 'INTERNAL_ERROR', message: 'Tool execution failed.' };
      send(id, { result: { isError: true, content: [{ type: 'text', text: JSON.stringify(detail) }] } });
    } finally {
      active.delete(id);
    }
  }

  function dispatch(message) {
    if (!record(message) || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
      return fail(null, -32600, 'Invalid request');
    }
    const { id, method, params = {} } = message;
    if (id === undefined) {
      if (!record(params)) return;
      if (method === 'notifications/initialized' && phase === 'negotiated') phase = 'ready';
      if (method === 'notifications/cancelled') active.get(params.requestId)?.abort();
      return;
    }
    if (!validId(id)) return fail(null, -32600, 'Invalid request ID');
    if (active.has(id)) return fail(id, -32600, 'Duplicate active request ID');
    if (!record(params)) return fail(id, -32602, 'Invalid params');
    if (method === 'ping') return send(id, { result: {} });
    if (method === 'initialize') {
      if (phase !== 'initial') return fail(id, -32600, 'Already initialized');
      const { protocolVersion, capabilities, clientInfo } = params;
      if (!record(capabilities) || !record(clientInfo) || typeof clientInfo.name !== 'string' ||
          typeof clientInfo.version !== 'string' || typeof protocolVersion !== 'string') {
        return fail(id, -32602, 'Invalid initialization parameters');
      }
      phase = 'negotiated';
      return send(id, { result: {
        protocolVersion: versions.includes(protocolVersion) ? protocolVersion : versions[0],
        capabilities: { tools: {} },
        serverInfo: { name: 'nostr-wot-sdk', version },
      } });
    }
    if (phase !== 'ready') return fail(id, -32002, 'Server not initialized');
    if (method === 'tools/list') {
      if (params.cursor !== undefined) return fail(id, -32602, 'Invalid cursor');
      return send(id, { result: { tools } });
    }
    if (method !== 'tools/call') return fail(id, -32601, 'Method not found');
    if (!tools.some(tool => tool.name === params.name)) return fail(id, -32602, 'Unknown tool');
    if (params.task !== undefined || (params.arguments !== undefined && !record(params.arguments))) {
      return fail(id, -32602, 'Invalid tool parameters');
    }
    if (active.size >= maxCalls) return fail(id, -32000, 'Too many concurrent calls');
    // Continue reading so a slow operation cannot block its own cancellation.
    void invoke(id, params);
  }

  stdout.once('error', stop);
  try {
    for await (const frame of frames(stdin)) {
      if (phase === 'closed') break;
      if (!frame) {
        fail(null, -32600, 'Message too large');
      } else {
        let message;
        try { message = JSON.parse(decoder.decode(frame)); }
        catch { fail(null, -32700, 'Parse error'); }
        if (message !== undefined) dispatch(message);
      }
      if (stdout.writableNeedDrain) await once(stdout, 'drain');
    }
  } catch (error) {
    if (phase !== 'closed') throw error;
  } finally {
    stop();
  }
}
