import { chmodSync, copyFileSync, cpSync, readFileSync, writeFileSync } from 'node:fs';

// Keep Node built-ins and MCP code out of the library and browser module graph.
cpSync('src/cli', 'dist/cli', {recursive:true});
copyFileSync('../../docs/generated/sdk.json', 'dist/cli/sdk.json');
chmodSync('dist/cli/index.mjs', 0o755);
for (const ext of ['js', 'cjs']) {
  const path = 'dist/react/index.' + ext;
  writeFileSync(path, "'use client';\n" + readFileSync(path, 'utf8'));
}
