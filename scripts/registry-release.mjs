// Public metadata is the source of truth on retries. Never trust local Changesets
// tags alone: a runner can disappear after any individual publish.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {resolve} from 'node:path';
import {workspaces} from './build-packages.mjs';

const registry = 'https://registry.npmjs.org';
const packages = workspaces().filter(pkg => !pkg.private);
const git = (...args) => execFileSync('git',args,{encoding:'utf8'}).trim();
const escaped = name => name.replace('/', '%2f');

async function request(url, options, label, fetcher = fetch) {
  // The identity endpoint can contain sensitive query parameters. Never print
  // the URL, a token, a response body or an exception carrying a request object.
  try {
    const res = await fetcher(url,{...options,redirect:'error',signal:AbortSignal.timeout(20000)});
    if (res.ok) return await res.json();
    throw new Error('HTTP ' + res.status);
  } catch (error) {
    const reason = /^HTTP \d+$/.test(error.message) ? error.message : 'request failed';
    throw new Error(label + ': ' + reason);
  }
}

async function metadata(name) {
  const data = await request(registry + '/' + escaped(name),{headers:{'cache-control':'no-cache'}},name);
  assert(data.name === name && data.versions && data['dist-tags'], 'Invalid npm metadata for '+name);
  return data;
}

// Exercise the same package-specific exchange as npm publish. Nothing is
// persisted. npm obtains its own short-lived credential at publication time.
export async function checkPublisher(name, env = process.env, fetcher = fetch) {
  assert(env.ACTIONS_ID_TOKEN_REQUEST_URL && env.ACTIONS_ID_TOKEN_REQUEST_TOKEN,
    'GitHub Actions id-token: write is required');
  const endpoint = new URL(env.ACTIONS_ID_TOKEN_REQUEST_URL);
  assert.equal(endpoint.protocol,'https:');
  endpoint.searchParams.set('audience','npm:registry.npmjs.org');
  const identity = await request(endpoint, {
    headers:{Authorization:'Bearer '+env.ACTIONS_ID_TOKEN_REQUEST_TOKEN}
  },'GitHub identity for '+name,fetcher);
  assert(typeof identity.value === 'string' && identity.value.length, 'No GitHub identity for '+name);
  const result = await request(registry+'/-/npm/v1/oidc/token/exchange/package/'+escaped(name), {
    method:'POST',headers:{Authorization:'Bearer '+identity.value}
  },name+' trusted publisher (check release.yml and publishing access)',fetcher);
  assert(typeof result.token === 'string' && result.token.length, 'No npm publisher token for '+name);
}

export async function checkPending(list, lookup=metadata, check=checkPublisher) {
  const failed = [];
  const pending = [];
  for (const {name,version} of list) {
    try {
      const data = await lookup(name);
      if (Object.hasOwn(data.versions,version)) {
        assert.equal(data['dist-tags'].latest,version,name+' is already published but is not latest');
        continue;
      }
      await check(name);
      pending.push(name+'@'+version);
    } catch (error) { failed.push(name+': '+error.message); }
  }
  if (failed.length) throw new Error('Release stopped before the first upload.\n'+failed.join('\n'));
  return pending;
}

export function publishedCommit({name,version},data) {
  const pkg = data.versions[version];
  assert(pkg?.name === name && pkg.version === version && data['dist-tags'].latest === version,
    'Waiting for '+name+'@'+version+' on latest');
  assert(/^[0-9a-f]{40}$/.test(pkg.gitHead), 'Missing source commit for '+name);
  return pkg.gitHead;
}

export function tagRef(pkg,sha,existing) {
  const tag = pkg.name+'@'+pkg.version;
  if (existing) {
    assert.equal(existing,sha,tag+' points at a different commit. Refusing to move a tag.');
    return null;
  }
  return sha+':refs/tags/'+tag;
}

function publishTags(releases) {
  const refs = [];
  for (const {pkg,sha} of releases) {
    git('merge-base','--is-ancestor',sha,'HEAD');
    const source = JSON.parse(git('show',sha+':'+pkg.dir+'/package.json'));
    assert(source.name===pkg.name && source.version===pkg.version,'Unexpected source for '+pkg.name);
    const tag = 'refs/tags/'+pkg.name+'@'+pkg.version;
    const exists = git('tag','--list',tag.slice(10));
    const ref = tagRef(pkg,sha,exists ? git('rev-parse',tag+'^{commit}') : undefined);
    if (ref) refs.push(ref);
  }
  if (refs.length) git('push','--atomic','origin',...refs);
}

// npm can advertise a version before the tarball reaches its CDN. A cached
// 404 can outlive the metadata delay by another five minutes. Probe the exact
// install URLs without a cache buster so we see the same responses as npm.
export async function waitForTarballs(releases, fetcher = fetch, pause = delay) {
  const pending = new Map(releases.map(({pkg, tarball}) => {
    const label = pkg.name + '@' + pkg.version;
    const url = new URL(tarball);
    assert(url.origin === registry && !url.username && !url.password, 'Invalid npm download for ' + label);
    return [label, url];
  }));
  for (let attempt = 0; ; attempt++) {
    await Promise.all([...pending].map(async ([label, url]) => {
      try {
        const response = await fetcher(url, {
          method: 'HEAD', redirect: 'error', signal: AbortSignal.timeout(15000)
        });
        if (response.ok) pending.delete(label);
      } catch {
        // A transient CDN error must not trigger another publication.
      }
    }));
    if (!pending.size) return;
    const names = [...pending.keys()].join(', ');
    if (attempt >= 16) throw new Error('npm download still unavailable for ' + names);
    console.log('Waiting for npm downloads: ' + names);
    await pause(30000);
  }
}

async function verify(pushTags) {
  let releases;
  for (let attempt=1; ; attempt++) {
    try {
      releases = await Promise.all(packages.map(async pkg => {
        const data = await metadata(pkg.name);
        const sha = publishedCommit(pkg, data);
        return {pkg, sha, tarball: data.versions[pkg.version].dist.tarball};
      }));
      break;
    } catch (error) {
      if (attempt>=21) throw error;
      console.log(error.message);
      await delay(20000);
    }
  }
  await waitForTarballs(releases);
  // A successful HEAD is only a readiness hint. The clean installs must pass.
  for (let attempt=1; ; attempt++) {
    try {
      execFileSync(process.execPath,['scripts/test-public-contracts.mjs','--registry'],{stdio:'inherit',timeout:180000});
      break;
    } catch (error) {
      if (attempt>=3) throw error;
      await delay(30000);
    }
  }
  if (pushTags) publishTags(releases);
}

if (process.argv[1] && resolve(process.argv[1])===import.meta.filename) {
  if (process.argv[2]==='preflight') {
    const pending = await checkPending(packages);
    console.log('Publishers ready for '+(pending.join(', ')||'no pending uploads'));
  } else if (process.argv[2]==='verify') {
    await verify(process.argv.includes('--push-tags'));
  } else throw new Error('Expected preflight or verify');
}
