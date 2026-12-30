import { describe, expect, it, vi } from 'vitest';
import { finalizeEvent, generateSecretKey, getPublicKey, nip19, type EventTemplate } from 'nostr-tools';
import { createClient, type ClientTransport } from '../../src';
import { demoGraph } from '../../src/testing';

function fake(name: string) {
  const release = vi.fn(), dispose = vi.fn();
  const query = vi.fn<ClientTransport['query']>(async spec => ({
    events: [{ id: name, sig: '', created_at: 1, pubkey: spec.filters[0].authors![0], kind: 0, tags: [], content: JSON.stringify({name}) }],
    fromCache: false, complete: true, perRelay: {},
  }));
  const subscribe = vi.fn<ClientTransport['subscribe']>(() => ({ shared: false, keys: [], release, setPriority() {} }));
  const publish = vi.fn<ClientTransport['publish']>(async () => []);
  const transport = {query, subscribe, publish, dispose};
  const client = createClient({transport, relays: ['wss://' + name + '.example']});
  return {client, release, ...transport};
}
describe('application clients', () => {
  it('answers the first example with no services or private keys', async () => {
    const {source, alice, carol} = demoGraph();
    const client = createClient({trust: source});
    const from = nip19.npubEncode(alice);
    expect(await client.trust.distance({from, to:carol})).toMatchObject({status:'found',hops:2,paths:1});
    expect(await client.trust.distance({from, to:carol, maxHops:1})).toMatchObject({status:'unreached'});
    await expect(client.profiles.get(alice)).rejects.toMatchObject({code:'RELAYS_REQUIRED'});
    client.close();
    await expect(client.trust.distance({from, to:carol})).rejects.toMatchObject({code:'CLIENT_CLOSED'});
  });
  it('keeps relay policy and subscription lifetime independent', async () => {
    const key = 'a'.repeat(64);
    const a = fake('one'), b = fake('two');
    const profiles = await Promise.all([a.client.profiles.get(nip19.npubEncode(key)),b.client.profiles.get(key)]);
    expect(profiles.map(p => p?.name)).toEqual(['one','two']);
    expect(a.query.mock.calls[0][0]).toMatchObject({relays:['wss://one.example/'],filters:[{authors:[key]}]});
    const stop = a.client.profiles.watch(key,vi.fn());
    const controller = new AbortController();
    b.client.notes.watch({author:key,signal:controller.signal}, vi.fn());
    a.client.close();
    a.client.close();
    stop();
    expect(a.release).toHaveBeenCalledTimes(1);
    expect(a.dispose).not.toHaveBeenCalled();
    expect(b.release).not.toHaveBeenCalled();
    controller.abort();
    expect(b.release).toHaveBeenCalledOnce();
    await expect(b.client.notes.list({author:key, limit:0})).rejects.toMatchObject({code:'INVALID_LIMIT'});
    await expect(b.client.profiles.get('bad')).rejects.toMatchObject({code:'INVALID_PUBLIC_KEY'});
    b.client.close();
  });
  it('signs without publishing and rejects private or substituted events', async () => {
    const {client, publish} = fake('one');
    const key = generateSecretKey();
    const signer = {getPublicKey: async () => getPublicKey(key), signEvent: async (t: EventTemplate) => finalizeEvent(t,key)};
    const template = client.notes.prepare('hello');
    await expect(client.events.sign(template)).rejects.toMatchObject({code:'SIGNER_REQUIRED'});
    const signed = await client.events.sign(template,signer);
    expect(publish).not.toHaveBeenCalled();
    await client.events.publish(signed);
    await expect(client.events.publish({...signed,content:'changed'})).rejects.toMatchObject({code:'INVALID_EVENT'});
    await expect(client.events.publish({...signed,kind:1059})).rejects.toMatchObject({code:'PRIVATE_EVENT'});
    await expect(client.events.sign(template,{...signer, signEvent: async () => finalizeEvent({...template,content:'other'},key)})).rejects.toMatchObject({code:'SIGNATURE_MISMATCH'});
    expect(publish).toHaveBeenCalledOnce();
    client.close();
  });
});

it('scopes wallet event subscriptions to one client and snapshots their filters', () => {
  const wallet = fake('wallet');
  const filter = {kinds:[9735], '#p':['a'.repeat(64)]};
  const stop = wallet.client.events.watch(filter, vi.fn());
  filter.kinds[0] = 0;
  expect(wallet.subscribe.mock.calls[0][0]).toMatchObject({relays:['wss://wallet.example/'], filters:[{kinds:[9735]}]});
  wallet.client.close();
  stop();
  expect(wallet.release).toHaveBeenCalledOnce();
});

it('treats null kind-0 JSON as an empty profile', async () => {
  const account = fake('one');
  const pubkey = 'a'.repeat(64);
  account.query.mockResolvedValueOnce({
    events: [{ id:'id', pubkey, kind:0, created_at:1, content:'null', sig:'', tags:[] }],
    fromCache:false, complete:true, perRelay:{},
  });
  expect(await account.client.profiles.get(pubkey)).toMatchObject({pubkey,name:null});
  account.client.close();
});
