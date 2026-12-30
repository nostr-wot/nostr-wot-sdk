// A first install needs neither React nor the signer, wallet, login or messaging stack.
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import {workspaces} from './build-packages.mjs';

const cwd = mkdtempSync(join(tmpdir(),'nostr-wot-minimal-'));
try {
  const dependencies = {};
  for (const {name,dir} of workspaces().filter(pkg => ['nostr-wot-sdk','@nostr-wot/wot'].includes(pkg.name))) {
    const [{filename}] = JSON.parse(execFileSync('npm',['pack','--json','--pack-destination',cwd],{cwd:dir,encoding:'utf8'}));
    dependencies[name] = 'file:' + join(cwd,filename);
  }
  writeFileSync(join(cwd,'package.json'),JSON.stringify({private:true,type:'module',dependencies}));
  execFileSync('npm',['install','--ignore-scripts','--strict-peer-deps','--omit=optional','--no-audit','--no-fund'],{cwd,stdio:'inherit'});
  for (const name of ['react','react-dom','@modelcontextprotocol/sdk','@nostr-wot/pq','@nostr-wot/identity','@nostr-wot/ui','@nostr-wot/dm','@nostr-wot/wallet','@nostr-wot/auth']) {
    assert(!existsSync(join(cwd,'node_modules',name)),name);
  }
  const demo = execFileSync(join(cwd,'node_modules/.bin/nostr-wot'),['demo','--json'],{cwd,encoding:'utf8'});
  assert.equal(JSON.parse(demo).hops,2);
  writeFileSync(join(cwd,'consumer.mts'),`
    import {createClient} from 'nostr-wot-sdk';
    import {demoGraph} from 'nostr-wot-sdk/testing';
    import 'nostr-wot-sdk/data';
    import 'nostr-wot-sdk/data/cache';
    import 'nostr-wot-sdk/relay';
    import 'nostr-wot-sdk/relay/hub';
    import 'nostr-wot-sdk/storage';
    import 'nostr-wot-sdk/signers';
    import 'nostr-wot-sdk/blossom';
    createClient({trust:demoGraph().source}).close();
  `);
  execFileSync(process.execPath,['consumer.mts'],{cwd,stdio:'inherit'});
  execFileSync(process.execPath,[join(import.meta.dirname,'../node_modules/typescript/bin/tsc'),
    '--noEmit','--strict','--skipLibCheck','false','--module','NodeNext','--target','ES2022','consumer.mts'],{cwd,stdio:'inherit'});
  console.log('The installed CLI and non-React SDK modules run and typecheck without optional features.');
} finally {
  rmSync(cwd,{recursive:true,force:true});
}
