import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { workspaces, buildOrder } from '../scripts/build-packages.mjs';
const read = path => JSON.parse(readFileSync(path,'utf8'));
const packages = workspaces();
const byName = new Map(packages.map(pkg => [pkg.name, pkg]));

test('each retired workspace has a published destination and an advanced guide', () => {
  assert.equal(packages.length,8);
  for (const [old, move] of Object.entries(read('scripts/package-moves.json'))) {
    assert(!byName.has('@nostr-wot/' + old));
    assert(byName.get(move.package).exports['./' + move.subpath], old);
    assert(existsSync('docs/modules/' + old + '.md'),old);
  }
});

test('dependencies, optional capabilities and peer ranges are acyclic', () => {
  const sorted = buildOrder(packages).map(pkg => pkg.name);
  assert(sorted.indexOf('@nostr-wot/wot') < sorted.indexOf('nostr-wot-sdk'));
  for (const name of ['@nostr-wot/dm','@nostr-wot/identity','@nostr-wot/wallet','@nostr-wot/ui']) {
    assert(sorted.indexOf(name) > sorted.indexOf('nostr-wot-sdk'));
  }
  const a = {name:'a', version:'1.0.0',dependencies:{b:'*'}};
  const b = {name:'b', version:'1.0.0',peerDependencies:{a:'*'}, peerDependenciesMeta:{a:{optional:true}}};
  assert.throws(() => buildOrder([a,b]), /a -> b -> a/);
  assert.throws(() => buildOrder([{...a,dependencies:{b:'^2'}},{...b,peerDependencies:{}}]), /requires b/);
});

test('all workspace source aliases resolve to published entrypoints', () => {
  const {paths} = read('tsconfig.workspace.json').compilerOptions;
  const expected = packages.flatMap(pkg => Object.keys(pkg.exports).filter(path => !/\.(css|json)$/.test(path)).map(path => pkg.name + path.slice(1)));
  assert.deepEqual(Object.keys(paths).sort(),expected.sort());
  for (const [name,[file]] of Object.entries(paths)) assert(existsSync(file),name);
});
