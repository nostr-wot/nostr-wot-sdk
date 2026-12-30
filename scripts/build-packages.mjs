import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import semver from 'semver';

const root = resolve(import.meta.dirname, '..');
const read = dir => JSON.parse(readFileSync(join(root,dir,'package.json'), 'utf8'));

export function workspaces() {
  return read('.').workspaces.map(dir => ({dir, ...read(dir)}));
}

// Include optional peers. An installed adapter must never become a requirement of its parent.
export function buildOrder(packages) {
  const byName = new Map(packages.map(pkg => [pkg.name, pkg]));
  const ordered = new Set();
  function visit(pkg, chain = []) {
    if (ordered.has(pkg)) return;
    if (chain.includes(pkg.name)) throw new Error('Package cycle: ' + [...chain, pkg.name].join(' -> '));
    for (const field of ['dependencies', 'optionalDependencies', 'peerDependencies', 'devDependencies']) {
      for (const [name, range] of Object.entries(pkg[field] ?? {})) {
        const dependency = byName.get(name);
        if (!dependency) {
          if (name.startsWith('@nostr-wot/') || name === 'nostr-wot-sdk') throw new Error(pkg.name + ' depends on retired ' + name);
          continue;
        }
        if (!semver.satisfies(dependency.version,range)) throw new Error(pkg.name + ' requires ' + name + '@' + range);
        visit(dependency, [...chain, pkg.name]);
      }
    }
    ordered.add(pkg);
  }
  for (const pkg of packages) visit(pkg);
  return [...ordered];
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  for (const {dir} of buildOrder(workspaces())) {
    execFileSync('npm', ['run', 'build', '--workspace', dir], {cwd:root, stdio:'inherit'});
  }
}
