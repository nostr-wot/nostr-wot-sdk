# Follow distance playground

From the repository root on Node 24, run `npm ci`, `npm run build`, then `npm run example:build`. Open `examples/trust-feed/dist/index.html` in a browser. The bundled app works offline. It uses the SDK’s real in-memory graph and a local transport with synthetic notes.

Switch from two hops to one to filter Carol’s note. Simulate an outage. The feed policy keeps unknown results visible. Expand the inspector to see the ordered results, then restore the graph.

`npm run example:test` checks the model. `npm run example:browser` opens Chrome headlessly and exercises both mobile and desktop layouts.
