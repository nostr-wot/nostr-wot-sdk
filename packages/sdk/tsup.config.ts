import { defineConfig } from 'tsup';
export default defineConfig({
  esbuildOptions(options) { options.jsx = "automatic"; },
  "entry": {
    "index": "src/index.ts",
    "testing/index": "src/testing/index.ts",
    "react/index": "src/react/index.ts",
    "relay/index": "src/relay/index.ts",
    "data/index": "src/data/index.ts",
    "data/cache/index": "src/data/cache/index.ts",
    "signers/index": "src/signers/index.ts",
    "blossom/index": "src/blossom/index.ts",
    "relay/hub/index": "src/relay/hub/index.ts",
    "storage/index": "src/storage/index.ts"
  },
  "format": [
    "esm",
    "cjs"
  ],
  // Bundle runtime and declaration imports from the same workspace source.
  "noExternal": [/^@nostr-wot\/wot($|\/)/],
  "dts": {"resolve": [/^@nostr-wot\/wot($|\/)/], "compilerOptions": {"rootDir": "../.."}},
  "tsconfig": "tsconfig.build.json",
  "clean": true,
  "sourcemap": true,
  "target": "es2018",
  "outDir": "dist",
  "treeshake": true,
  "splitting": true,
  "external": [
    "nostr-tools",
    "@noble/hashes",
    "react-dom",
    "react"
  ]
});
