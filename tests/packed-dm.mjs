// Copied into the consumer install. Unit tests against src cannot catch duplicate bundled stores.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import React, {act} from 'react';
import { createRoot } from 'react-dom/client';
import { demoTransport } from 'nostr-wot-sdk/testing';

const {default: jsdom} = await import(process.argv[2]);
const {window} = new jsdom.JSDOM('<div id="mount"></div>');
globalThis.window = window;
globalThis.document = window.document;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const require = createRequire(import.meta.url);

for (const load of [name => import(name), name => require(name)]) {
  const {useDMSession} = await load('@nostr-wot/dm/react');
  const {clearDMSession} = await load('@nostr-wot/dm/cache');
  const key = 'a'.repeat(64);
  const signer = {getPublicKey: async () => key};
  const transport = demoTransport();
  let session;
  function Inbox() {
    session = useDMSession({signer, transport, relays:['wss://fixture.invalid']}).session;
    return null;
  }
  const root = createRoot(document.getElementById('mount'));
  await act(async () => root.render(React.createElement(Inbox)));
  assert.equal(session?.signal.aborted, false);
  await act(async () => clearDMSession(key));
  assert.equal(session.signal.aborted, true, 'Logout must reach the inbox opened by React');
  await act(async () => root.unmount());
}
window.close();
