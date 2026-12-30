import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { operations } from '../packages/sdk/dist/cli/tools.mjs';

const command = resolve('packages/sdk/dist/cli/index.mjs');
const alice = 'a'.repeat(64), bob = 'b'.repeat(64), carol = 'c'.repeat(64);
const json = (...args) => JSON.parse(execFileSync(process.execPath, [command,...args,'--json'], {encoding:'utf8'}));

test('the CLI preserves repeated targets and distinguishes a short search from an outage', async () => {
  assert.equal(json('demo').hops, 2);
  assert.equal(json('docs','search','follow distance').matches[0].id, 'quickstart');
  const {results} = json('trust', 'batch', '--demo', '--from', alice, '--targets', [bob,carol,bob].join(','), '--max-hops','1');
  assert.deepEqual(results.map(row => row.status), ['found','unreached','found']);
  assert.equal(json('profiles','get','--demo','--pubkey',bob).profile.name,'Bob');
  const bad = spawnSync(process.execPath,[command,'trust','distance','--demo','--json','--from',alice,'--to','secret'],{encoding:'utf8'});
  assert.equal(bad.status,1);
  assert.equal(JSON.parse(bad.stderr).error.code, 'INVALID_PUBLIC_KEY');
  assert(!bad.stderr.includes('secret'));
  const {run} = operations();
  await assert.rejects(run('trust.distance', {from:alice, to:bob}), {code:'SOURCE_REQUIRED'});
  assert.throws(() => operations({oracle:'https://name:pass@example.com'}), {code:'INVALID_ENDPOINT'});
  assert.throws(() => operations({demo:true,relay:'wss://example.com'}), {code:'INVALID_ARGUMENTS'});
});

test('official MCP client validates all four output schemas and rejects destination overrides', {timeout:15000}, async () => {
  const client = new Client({ name:'sdk-consumer', version:'1.0.0' });
  const transport = new StdioClientTransport({ command:process.execPath, args:[command,'mcp','--demo'] });
  try {
    await client.connect(transport);
    const {tools} = await client.listTools();
    assert.deepEqual(tools.map(t => t.name),['docs.search','trust.distance','trust.batch','profiles.get']);
    for (const tool of tools) assert(tool.annotations.readOnlyHint && tool.outputSchema);
    const call = (name,args) => client.callTool({name,arguments:args});
    const read = async (name,args) => {
      const response = await call(name,args);
      assert(!response.isError, JSON.stringify(response.content));
      assert.deepEqual(response.structuredContent,JSON.parse(response.content[0].text));
      return response.structuredContent;
    };
    assert.equal((await read('docs.search',{query:'outage'})).matches[0].id,'outage');
    assert.deepEqual(await read('trust.distance',{from:alice,to:carol}), json('demo'));
    assert.equal((await read('trust.batch',{from:alice,targets:[carol,bob,carol]})).results.length,3);
    assert.equal((await read('profiles.get',{pubkey:bob})).profile.name,'Bob');
    for (const args of [{from:alice,to:bob,oracle:'https://example.org'}, {from:alice,to:bob,maxHops:6}]) {
      assert.equal((await call('trust.distance',args)).isError,true);
    }
    assert.equal((await call('trust.batch',{from:alice,targets:Array(101).fill(carol)})).isError,true);
    assert.equal((await call('profiles.get',{pubkey:bob,relay:'wss://example.org'})).isError,true);
  } finally { await client.close(); }
});
