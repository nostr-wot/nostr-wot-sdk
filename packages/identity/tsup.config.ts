import { defineConfig } from 'tsup';

const modules = {
  "accounts/index": "src/accounts/index.ts",
  "vault/index": "src/vault/index.ts",
  "permissions/index": "src/permissions/index.ts",
  "signing/index": "src/signing/index.ts",
  "bunker/index": "src/bunker/index.ts",
};

export default defineConfig({
  "entry": { ...modules, index: "src/index.ts" },
  "format": [
    "esm"
  ],
  "dts": {"compilerOptions": {"rootDir": "../.."}},
  "tsconfig": "tsconfig.build.json",
  "clean": true,
  "sourcemap": true,
  "target": "es2018",
  "outDir": "dist",
  "treeshake": true,
  "splitting": true,
  "external": [
    // Keep namespace re-exports pointed at their public entrypoints. Inlining them
    // in declarations can give type-only names nonexistent runtime values.
    ...Object.keys(modules).map(name => `./${name}.js`),
    "@scure/bip32",
    "@scure/base",
    "@noble/ciphers",
    "@noble/curves",
    "@nostr-wot/pq",
    "@scure/bip39",
    "nostr-tools",
    "@noble/hashes",
    "nostr-wot-sdk",
    "react-dom",
    "react"
  ]
});
