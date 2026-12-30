// Test the packages consumers actually install. No workspace aliases or inherited
// compiler settings can hide a missing export or a broken declaration here.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const readJson = path => JSON.parse(readFileSync(path, 'utf8'));
const { workspaces } = readJson(join(root, 'package.json'));
const packages = workspaces
  .map(dir => ({ dir: join(root, dir), manifest: readJson(join(root, dir, 'package.json')) }))
  .filter(({ manifest }) => !manifest.private && !manifest.deprecated);
const registry = process.argv.includes('--registry');
const fixture = mkdtempSync(join(tmpdir(), 'nostr-wot-contracts-'));

function pack({ dir, manifest }) {
  const output = execFileSync('npm', ['pack', '--ignore-scripts', '--json', '--pack-destination', fixture], {
    cwd: dir, encoding: 'utf8',
  });
  const [{ filename }] = JSON.parse(output);
  return [manifest.name, 'file:' + join(fixture, filename)];
}

function check(dependencies, version) {
  const consumer = join(fixture, version);
  mkdirSync(consumer);
  writeFileSync(join(consumer, 'package.json'), JSON.stringify({
    name: 'public-contract-consumer',
    private: true,
    type: 'module',
    dependencies: {
      ...dependencies,
      'nostr-tools': version,
      react: '18',
      'react-dom': '18',
      '@types/react': '18',
      '@types/react-dom': '18',
    },
  }));

  const options = { cwd: consumer, stdio: 'inherit' };
  if (registry) {
    // Independent consumer with no workflow credentials or workspace cache.
    options.env = { PATH: process.env.PATH, HOME: consumer, npm_config_cache: join(consumer,'cache'),
      npm_config_registry: 'https://registry.npmjs.org/', npm_config_userconfig: join(consumer,'.npmrc') };
    const bin = join(consumer,'node_modules/.bin/nostr-wot');
    const npm = args => execFileSync('npm',['install','--ignore-scripts','--no-audit','--no-fund','--strict-peer-deps',...args],options);
    const project = join(consumer,'package.json');
    const combined = readJson(project);
    writeFileSync(project,JSON.stringify({private:true,type:'module'}));
    npm(['nostr-wot-sdk@latest']);
    const cli = (...args) => execFileSync(bin,args,{...options,stdio:'pipe',encoding:'utf8'}).trim();
    assert.equal(cli('--version'),packages.find(p=>p.manifest.name==='nostr-wot-sdk').manifest.version);
    assert.equal(JSON.parse(cli('demo','--json')).hops,2);
    writeFileSync(project,JSON.stringify(combined));
  }
  execFileSync('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund', '--strict-peer-deps'], options);
  const installed = name => readJson(join(consumer, 'node_modules', name, 'package.json'));
  const resolved = installed('nostr-tools').version;
  if (version !== 'latest') assert.equal(resolved, version);

  const inventory = {};
  const entries = [];
  const assets = [];
  for (const { manifest } of packages) {
    const { name, exports, main, version: published } = installed(manifest.name);
    assert.equal(published, manifest.version);
    inventory[name] = { version: published, imports: {} };
    // A mismatched internal range can silently install an older registry
    // release under the workspace, leaving our packed dependency untested.
    for (const dep of [...Object.keys(dependencies), 'nostr-tools']) {
      assert(!existsSync(join(consumer, 'node_modules', name, 'node_modules', dep)),
        `${name} resolved a nested ${dep} instead of the consumer version`);
    }
    // Executable-only workspaces have no library imports.
    if (!exports && !main) continue;
    const paths = Object.keys(exports ?? {}).filter(key => key.startsWith('.'));
    for (const key of paths.length ? paths : ['.']) {
      const target = key.endsWith('.css') || key.endsWith('.json') ? assets : entries;
      target.push(name + key.slice(1));
    }
  }
  assert(entries.length > 0, 'No public entrypoints found');
  const imports = entries.map((entry, i) => `import * as api${i} from ${JSON.stringify(entry)};`).join('\n');
  writeFileSync(join(consumer, 'consumer.mjs'), `
    import { accessSync, writeFileSync } from 'node:fs';
    ${imports}
    const inventory = ${JSON.stringify(inventory)};
    for (const entry of ${JSON.stringify(entries)}) {
      const name = entry.startsWith('@') ? entry.split('/').slice(0, 2).join('/') : entry.split('/')[0];
      inventory[name].imports[entry] = Object.keys(await import(entry)).sort();
    }
    writeFileSync('exports.json', JSON.stringify(inventory, null, 2) + '\\n');
    for (const asset of ${JSON.stringify(assets)}) accessSync(new URL(import.meta.resolve(asset)));
  `);
  writeFileSync(join(consumer, 'consumer.mts'), imports);
  console.log(`Checking ${entries.length} ${registry ? 'published' : 'packed'} ESM imports with nostr-tools@${resolved}`);
  execFileSync(process.execPath, ['consumer.mjs'], options);
  copyFileSync(join(root, 'tests/packed-dm.mjs'), join(consumer,'packed-dm.mjs'));
  const jsdom = createRequire(join(root, 'packages/sdk/package.json')).resolve('jsdom');
  execFileSync(process.execPath, ['packed-dm.mjs', pathToFileURL(jsdom).href], options);
  const snapshot = join(root, 'docs/generated/exports.json');
  const found = readFileSync(join(consumer, 'exports.json'), 'utf8');
  if (version !== 'latest' && process.argv.includes('--update')) writeFileSync(snapshot, found);
  assert.equal(found, readFileSync(snapshot, 'utf8'), 'Run npm run docs:exports after changing the public API');
  execFileSync(process.execPath, [join(root, 'node_modules/typescript/bin/tsc'),
    '--strict', '--noEmit', '--skipLibCheck', 'false', '--module', 'NodeNext',
    '--moduleResolution', 'NodeNext', '--target', 'ES2022', '--jsx', 'react-jsx', 'consumer.mts'], options);
}

try {
  if (registry) {
    assert(!process.argv.includes('--update'), 'Public checks cannot rewrite the expected exports');
    check(Object.fromEntries(packages.map(({manifest}) => [manifest.name,'latest'])), 'latest');
  } else {
    const dependencies = Object.fromEntries(packages.map(pack));
    check(dependencies, '2.24.1');
    check(dependencies, 'latest');
  }
} finally {
  rmSync(fixture, { recursive: true, force: true });
}
