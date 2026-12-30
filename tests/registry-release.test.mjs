import test from 'node:test';
import assert from 'node:assert/strict';
import {checkPending,checkPublisher,publishedCommit,tagRef} from '../scripts/registry-release.mjs';

const pkg = {name:'@nostr-wot/dm',version:'3.0.0'};
const sha = 'a'.repeat(40);
const published = {versions:{'3.0.0':{...pkg,gitHead:sha}},'dist-tags':{latest:pkg.version}};
const pending = {versions:{},'dist-tags':{}};
const env = {ACTIONS_ID_TOKEN_REQUEST_URL:'https://example.invalid/id?api=1',ACTIONS_ID_TOKEN_REQUEST_TOKEN:'test-only'};

test('reject the whole batch and list every publisher that needs attention', async () => {
  const seen = [];
  await assert.rejects(checkPending([pkg,{name:'second'},{name:'third'}],async()=>pending,async name=>{
    seen.push(name);
    if(name!=='second') throw new Error('expired');
  }), /before the first upload[\s\S]*dm: expired[\s\S]*third: expired/);
  assert.deepEqual(seen,[pkg.name,'second','third']);
});

test('retry checks only unpublished versions and never treats lookup errors as an empty registry',async()=>{
  const next = {name:'next',version:'1.0.0'};
  const checked = [];
  assert.deepEqual(await checkPending([pkg,next],async name=>name===pkg.name?published:pending,
    async name=>checked.push(name)), ['next@1.0.0']);
  assert.deepEqual(checked,['next']);
  await assert.rejects(checkPending([pkg],async()=>{throw new Error('offline');}), /offline/);
  await assert.rejects(checkPending([pkg],async()=>({...published,'dist-tags':{latest:'4.0.0'}})),/not latest/);
});

test('exchange targets one npm package and does not log sensitive responses',async()=>{
  const calls = [];
  const exchange = async(url,options)=>{
    calls.push([String(url),options.method,options.redirect]);
    return Response.json(calls.length===1?{value:'test-identity'}:{token:'test-publisher'});
  };
  assert.equal(await checkPublisher(pkg.name,env,exchange),undefined);
  assert.equal(new URL(calls[0][0]).searchParams.get('audience'),'npm:registry.npmjs.org');
  assert.deepEqual(calls[1],['https://registry.npmjs.org/-/npm/v1/oidc/token/exchange/package/@nostr-wot%2fdm','POST','error']);
  await assert.rejects(checkPublisher(pkg.name,env,async()=>Response.json({})), /No GitHub identity/);
  await assert.rejects(checkPublisher(pkg.name,env,async()=>{throw new Error('private-credential');}),
    e=>e.message.endsWith('request failed')&&!e.message.includes('private-credential'));
  await assert.rejects(checkPublisher(pkg.name,env,async url=>url instanceof URL?Response.json({value:'test'}):new Response('',{status:404})), /trusted publisher.*HTTP 404/);
});

test('never move a tag or substitute the current checkout for missing npm provenance',()=>{
  assert.equal(publishedCommit(pkg,published),sha);
  assert.throws(()=>publishedCommit(pkg,pending),/Waiting/);
  assert.throws(()=>publishedCommit(pkg,{...published,versions:{'3.0.0':pkg}}),/Missing source/);
  assert.equal(tagRef(pkg,sha),sha+':refs/tags/@nostr-wot/dm@3.0.0');
  assert.equal(tagRef(pkg,sha,sha),null);
  assert.throws(()=>tagRef(pkg,sha,'b'.repeat(40)),/Refusing/);
});
