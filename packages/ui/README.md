# @nostr-wot/ui

[Online documentation](https://nostrwot.com/docs/sdk/ui) · [Package guide](https://github.com/nostr-wot/nostr-wot-sdk/blob/main/docs/package-guide.md) · [Migrate to v4](https://github.com/nostr-wot/nostr-wot-sdk/blob/main/docs/package-migration.md)

Add a React login button, modal or inline widget. By default the UI keeps signer credentials only for the active session. Use a protected storage adapter for remembered logins.

| Component | What it does |
|---|---|
| `<NostrSessionProvider>` | Holds the active signer + pubkey; sets the `data-nui-root` styling scope |
| `<LoginButton>` | Pill button that opens the login modal; renders nothing once signed in |
| `<LoginModal>` | Portal-based modal wrapping the login widget |
| `<GuidedLoginModal>` | Temporary signer, backup, import confirmation, profile setup and signing-only mode |
| `<SignInProgress>` | The login widget's themed status for apps that finish signing in on their own screen. Pass a localized label as children. |
| `<LoginWidget>` | Inline form: NIP-07 / NIP-46 / generate / import |

Use a browser extension or NIP-46 signer to keep private keys outside your app. The optional generate and import flows put keys in the application process. Limit the available methods when you only need external signing.

## Install

```bash
npm install @nostr-wot/ui nostr-wot-sdk nostr-tools react react-dom
```

```ts
// Optional: import the default stylesheet once at app boot.
// Skip this import to ship fully unstyled (useful with shadcn/Tailwind).
import "@nostr-wot/ui/styles.css";
```

## Quick start

Use the v4 SDK provider when your application also needs client queries. Create a stable client in the application and pass it into this component. Its owner calls `client.close()` on teardown.

```tsx
"use client";

import type { NostrClient } from "nostr-wot-sdk";
import { NostrProvider, useSession } from "nostr-wot-sdk/react";
import { LoginButton } from "@nostr-wot/ui";
import "@nostr-wot/ui/styles.css";

export default function App({ client }: { client: NostrClient }) {
  return (
    <NostrProvider client={client}>
      <div data-nui-root="">
        <LoginButton
          modalProps={{ methods: ["nip07", "nip46"] }}
          renderLoggedIn={({ logout }) => <button onClick={logout}>Sign out</button>}
        />
        <Account />
      </div>
    </NostrProvider>
  );
}

function Account() {
  const { pubkey, isLoading, error } = useSession();
  if (isLoading) return <p>Connecting…</p>;
  if (error) return <p>{error.message}</p>;
  return <p>{pubkey ?? "Please sign in"}</p>;
}
```

Choose one session provider per component tree. The SDK provider supplies the application client and session hooks. For standalone login with automatic restoration and theme attributes, use the UI provider below. Nesting session providers creates separate login states.

## Components

### `<NostrSessionProvider>`

The UI shell wraps your tree and holds session state. Restoration is enabled by default, but requires credentials saved through your `signerStorage` adapter. The default `noSignerStorage` cannot restore a login.

```tsx
<NostrSessionProvider
  theme="system"             // "light" | "dark" | "system"
  autoRestore                // attempt silent NIP-46 + remembered-nsec restore
  initialSigner={someSigner} // already-constructed signer
  signerStorage={myStorage}  // optional encrypted-at-rest adapter (see below)
  onChange={({ signer, pubkey }) => { /* mirror to your state */ }}
  onLogout={async () => { /* clear app caches */ }}
>
  <App />
</NostrSessionProvider>
```

Sets `data-nui-root` on its wrapper element so the default stylesheet can scope its CSS variables.

#### Encrypted-at-rest storage (`signerStorage`)

Pairing credentials and private keys are ephemeral by default. To offer remembered logins, supply protected storage through the `SignerStorage` interface. Existing plaintext records remain untouched. Use the legacy adapter explicitly to migrate or clear them.

```ts
import type { SignerStorage } from "@nostr-wot/ui";

export const myEncryptedStorage: SignerStorage = {
  async getItem(key) {
    const blob = localStorage.getItem(key);
    return blob ? await decryptWithWebAuthnKey(blob) : null;
  },
  async setItem(key, value) {
    const blob = await encryptWithWebAuthnKey(value);
    localStorage.setItem(key, blob);
  },
  async removeItem(key) {
    localStorage.removeItem(key);
  },
};
```

```tsx
<NostrSessionProvider signerStorage={myEncryptedStorage}>{...}</NostrSessionProvider>
```

The same instance is consumed by every login method (`Nip46Method`, `GenerateMethod`, `ImportMethod`) and the auto-restore path (`tryRestoreNip46`, `tryRestoreGeneratedOrImported`). Methods may be sync or async — the SDK awaits everything internally.

Two key constants are exported for adapters that want method-aware encryption schemes:

```ts
import { SIGNER_STORAGE_KEY_NIP46, SIGNER_STORAGE_KEY_NSEC } from "@nostr-wot/ui";
```

### `<LoginButton>`

```tsx
<LoginButton
  signInLabel="Sign in"
  renderLoggedIn={({ pubkey, logout }) => (
    <ProfileMenu pubkey={pubkey} onLogout={logout} />
  )}
  modalProps={{
    title: "Welcome to MyApp",
    subtitle: "Pick how you'd like to sign in",
    methods: ["nip07", "nip46", "generate"],   // hide "import"
    hideAdvanced: true,
    // Backend handshake against @nostr-wot/auth — handles challenge,
    // signs with the active signer, persists the JWT cookie.
    authBaseUrl: "https://myapp.com/api/auth",
    // Async hook — awaited; throw to keep the modal open with an error.
    onLogin: async ({ signer, pubkey }) => {
      await loadAccount(pubkey);
    },
    // Override the "Get an extension" CTA. Default points to nostr-wot.com.
    noExtensionCta: <a href="/install">Install our extension</a>,
    // Branding slots — render anywhere around the methods.
    slots: {
      header: <img src="/logo.svg" alt="" height={40} />,
      footer: <p>By signing in you agree to our <a href="/tos">terms</a>.</p>,
    },
  }}
/>
```

### `<LoginModal>`

Use directly when you control the open state from elsewhere:

```tsx
const [open, setOpen] = useState(false);
<LoginModal
  open={open}
  onClose={() => setOpen(false)}
  onSuccess={() => /* logged in */}
/>;
```

### `<LoginWidget>`

The inline form, for embedding in a page (no modal chrome):

```tsx
<LoginWidget
  title="Sign in"
  subtitle="Choose a method"
  methods={["nip07", "nip46", "generate", "import"]}
  hideAdvanced={false}
  // Awaited; throw to keep the widget open with the error inline.
  onLogin={async ({ signer, pubkey }) => {
    await db.users.touch(pubkey);
  }}
  onSuccess={() => router.push("/")}
  // Backend integration — runs challenge → sign → verify against this URL.
  authBaseUrl="https://myapp.com/api/auth"
  // NIP-46 — render a nostrconnect:// QR by default; users can switch
  // to "Paste URI" for the bunker:// flow.
  nip46Mode="qr"
  nip46Relays={["wss://relay.nsec.app", "wss://relay.damus.io"]}
  nip46Metadata={{ name: "MyApp", url: "https://myapp.com" }}
  nip46Perms="sign_event:1,nip44_encrypt,nip44_decrypt"
  // Generate flow — show a profile-setup step + publish kind-0
  profileSetup
  profileRelays={["wss://relay.damus.io", "wss://nos.lol"]}
  // Branding slots
  slots={{
    header: <Logo />,
    footer: <Tos />,
  }}
  // CTA when no NIP-07 extension is detected. Default points to
  // nostr-wot.com/download. Pass `false` to suppress entirely.
  noExtensionCta={<InstallLinks />}
/>
```

#### `onLogin` (awaited) vs `onSuccess` (fire-and-forget)

`onLogin` receives `{ signer, pubkey, method }` where `method` is `"nip07" | "nip46" | "generate" | "import"` — useful for method-specific follow-ups (e.g. show an extension upsell only after `generate`). Awaited *after* the signer is attached but *before* the widget signals success. Throwing keeps the widget open with the error in the inline `nui-error` slot. Depending on the method, this callback can also receive `nsec`, `clientNsec` or `bunkerUri`. Never log or forward the callback object.

`onSuccess` runs after `onLogin` resolves. Use it for navigation, analytics events, or any "we're definitely done" side effects.

Modal closes on success unless `closeOnSuccess={false}`.

#### `authBaseUrl` — built-in `@nostr-wot/auth` integration

Use a trusted absolute base URL matching the server’s `expectedVerifyUrl` without the final `/verify` segment. The widget performs the following steps.

1. `POST {authBaseUrl}/challenge` → server returns a stateless challenge
2. The active signer signs a kind-27235 event with the challenge
3. `POST {authBaseUrl}/verify` with the signed event → server validates + sets the JWT cookie

If the handshake fails, the error appears in the inline `nui-error` slot and the widget stays open. Pair with `@nostr-wot/auth` on the server (the `createNextHandlers` shim mounts cleanly in any App Router app).

`rollbackOnAuthFailure` (default `false`): when `true`, a backend failure also unsets the local signer so the user starts fresh. A retry can require a fresh signature. For a cookie-backed session, invoke the server logout route as well when the user signs out.

#### NIP-46 modes

The `nip46` method has two pairing flows, switchable via tabs in the UI:

- **Scan QR** (`nostrconnect://`) — the SDK generates an ephemeral client key + QR; the user opens their signer app (Amber, Nsec.app, Keychat) and scans it. Default tab. Best UX for desktop ↔ phone.
- **Paste URI** (`bunker://`) — the user copies a `bunker://` URI from their signer app and pastes it. Best when the signer is on the same device.

Auth-URL prompts (`"Approve in your signer app"`) appear automatically as a green banner above the QR/form when the bunker requests user approval mid-flow. The banner links straight to the URL the bunker provided.

#### Guided onboarding and profile edits

Use `GuidedLoginModal` under `NostrSessionProvider` for a dialog that owns a temporary signer. It never adopts that signer into the shared session. It keeps pairing state in memory and releases the signer on cancellation, unmount or successful completion. Use the original `LoginModal` for a persistent session or when the app needs pairing material for its own vault.

```tsx
<GuidedLoginModal
  open={open} onClose={close}
  guide={{ ...labels, setup: controls => <Backup {...controls} /> }}
  confirmImport={({ confirm, back }) => <ImportNotice confirm={confirm} back={back} />}
  profile={{
    required: true,
    isMissing: async key => (await readProfile(key)) === null,
    publish: publishProfile,
    errorMessage: explainProfileError,
    render: controls => <ProfileForm {...controls} />,
  }}
  onComplete={async ({ signer, pubkey, signal }) => authenticate(signer, pubkey, signal)}
/>
```

The host provides localized `guide` slots as for `LoginModal`. Treat `setup` as trusted UI: its controls include the private key. Call `download`, `acknowledge(true)` and `finish` in that order. The dialog enforces both backup checks. The optional import notice must call `confirm` before the imported signer can be used.

`ProfileSetupControls` provides the draft (`name`, `about`, `images`, setters and preparation flags), `publish`, `back`, `busy`, `error`, and `enter` for the final `ready` screen. Render a skip action only when `skip` exists. `required` defaults to false. When true, a generated key needs a nonblank name and a successful publish before entry. Existing accounts only see optional setup when `isMissing` resolves to `true`; a failed lookup bypasses setup. Omit `profile` to proceed directly after backup. The host's `ProfilePublisher` owns relay selection, media uploads, checking for concurrent changes and verifying the signed event. Resolve with the published `{ metadata, ... }` snapshot after relay acceptance, or reject to allow retry.

For editing, mount `useProfileEditor({ pubkey, read, publish, errorMessage, readError, wrongAccount })` in a parent keyed by pubkey. Call `sign()` to enter `stage === 'sign'`. Render the guided dialog with `signing={{ pubkey, onMismatch: editor.mismatch }}`, `onComplete={editor.save}`, `onClose={editor.back}` and `closeOnSuccess={false}`. This excludes generation and checks the signer key before handing it the draft. `editor.switchAccount()` enters `stage === 'switch'`: omit `signing` and supply the application's authentication callback. Dismissing either picker with `editor.back()` preserves the original draft. A mode change starts a fresh picker.

Await all work in `onComplete` and honor the account's abort signal. The dialog calls `onClose` on success unless `closeOnSuccess={false}` is set for a host that replaces it. `useProfileShare(pubkey, npub => profileURL, manualCopy)` provides `npub`, `url`, `copyNpub()`, `share(title)` and `copied`. Share falls back to copying the URL unless the user cancelled.

#### Profile setup

Pass `profileSetup` to extend the "Generate" flow with a second step asking for `name`, `about`, and `picture`. If the user submits nonempty profile data, the UI attempts to publish a public kind 0 event to `profileRelays`. Skipping this step sends no profile. Login can still succeed if a relay declines the event.

## Hooks

The UI re-exports these hooks from `nostr-wot-sdk/react`.

| Hook | Returns |
|---|---|
| `useSession()` | `{ signer, pubkey, isLoading, error, setSigner, logout }` |
| `useSigner()` | The active `NostrSigner` or `null` |
| `usePubkey()` | The active hex pubkey or `null` |
| `useLogin()` | `(signer) => Promise<void>` callback |
| `useLogout()` | `() => Promise<void>` callback |

Import `useKEKSigner` from `nostr-wot-sdk/react` when deriving an encrypted cache key. It returns `null` without a public key and both NIP-44 methods.

## Login methods

| Method | What it does | Persistence |
|---|---|---|
| `nip07` | Connects to `window.nostr` (Nostr WoT, Alby, nos2x, …) | Extension handles its own permissions |
| `nip46` | Pastes a `bunker://` URI; pairs with the remote signer | Pairing credentials are ephemeral unless you configure storage |
| `generate` | Generates a fresh keypair on-device; shows nsec/npub for backup, optional download | Remembering the key requires both a storage adapter and user opt-in |
| `import` | Pastes nsec or 64-char hex private key | Same as `generate` |

`generate` and `import` are collapsed under "Advanced" by default — pass `hideAdvanced` to hide them entirely.

The persistence helpers are exported for advanced flows:

```ts
import {
  clearPersistedNip46,
  clearPersistedNsec,
  readPersistedNip46,
  tryRestoreNip46,
  tryRestoreGeneratedOrImported,
} from "@nostr-wot/ui";
```

## Theming

Option A: CSS variables. The provider sets `data-nui-root` on its wrapper, so all theming attributes scope cleanly.

```css
[data-nui-root] {
  --nui-bg: #fafafa;
  --nui-fg: #18181b;
  --nui-muted: #71717a;
  --nui-border: #e4e4e7;
  --nui-input-bg: #ffffff;

  --nui-primary: #6366f1;
  --nui-primary-fg: #ffffff;
  --nui-primary-hover: #4f46e5;

  /* Radius is split so cards and pill-style buttons can diverge.
     Both fall back to --nui-radius if you only set the legacy var. */
  --nui-radius: 10px;            /* legacy / fallback */
  --nui-card-radius: 10px;       /* modal, inputs, method tiles */
  --nui-btn-radius: 9999px;      /* primary action buttons */

  --nui-shadow: 0 8px 24px rgba(0,0,0,0.12);
  --nui-space: 12px;
  --nui-font: "Inter", system-ui, sans-serif;

  --nui-overlay-bg: rgba(15, 23, 42, 0.6);
  --nui-z-modal: 9999;
}
```

Force a theme:

```tsx
<NostrSessionProvider theme="dark">{...}</NostrSessionProvider>
// or:  theme="light" | "system" | "la-crypta"
```

### Built-in themes

| `theme=` | What you get |
|---|---|
| `"system"` (default) | Light, with dark fallback via `prefers-color-scheme: dark` |
| `"light"` | Forced light palette regardless of system |
| `"dark"` | Forced dark palette |
| `"la-crypta"` | La Crypta palette — near-black background (`#0a0a0a`), lime-green primary (`#b4f953`), 12px card radius + fully pill-shaped buttons (`--nui-btn-radius: 9999px`), Inter font stack |

Each theme is a `[data-nui-root][data-nui-theme="..."]` block in `styles.css` that overrides the variables above. To add your own, target the same selector in your stylesheet and re-define whichever variables you want.

Per-element overrides via the `classes` slot prop on every component:

```tsx
<LoginWidget
  classes={{
    root: "my-card",
    title: "text-xl font-bold",
    method: "rounded-2xl shadow-md",
    input: "border-2 border-blue-500",
  }}
  styles={{
    root: { padding: 24 },
  }}
/>
```

Available slots:

```ts
type LoginWidgetSlot =
  | "root" | "title" | "subtitle"
  | "methods" | "method" | "methodIcon" | "methodText" | "methodLabel" | "methodHint"
  | "divider" | "input" | "inputRow"
  | "primaryButton" | "back" | "error" | "warning" | "keyDisplay";

type ModalSlot = "overlay" | "modal" | "close";
type LoginButtonSlot = "button" | "spinner";
```

`<LoginModal>` accepts both `classes` (forwarded to the widget) and `modalClasses` (the modal chrome itself).

## Skip the default stylesheet

Don't import `@nostr-wot/ui/styles.css`. Components still render — they just have no default styles. Provide your own CSS targeting the `.nui-*` classes, or use the `classes` slots to swap in your design-system classes (Tailwind, shadcn, etc.).

## Cross-package wiring

Install `@nostr-wot/dm` to use the active signer with a direct-message inbox. Pass the discovery relays explicitly.

```tsx
import { useDMSession } from "@nostr-wot/dm/react";

function Inbox({ relays }: { relays: string[] }) {
  const { session } = useDMSession({ relays });
  return <p>{session ? "Inbox connected" : "Waiting for a signer"}</p>;
}
```

The DM hook can read the shared signer or take a `signer` override. Pass a compatible signer explicitly to non-React APIs such as `uploadToBlossom` and `requestZapInvoice`.

## License

GNU General Public License version 3 only (`GPL-3.0-only`) — see [LICENSE](LICENSE) and [NOTICE](NOTICE).

## NIP-46 connection actions

`LoginWidget` and `LoginModal` accept `nip46Connection` (type `Nip46ConnectionOptions`). It configures native signer and clipboard actions with `labels` (`openSigner`, `pasteUri`, `copyUri`, `copied`, `copyFailed`, `fallbackHint`, `regenerate`, `qrCopy`, `signerHint`), `signerHref(uri, userAgent)`, optional `copyUri(uri): Promise<boolean>`, and `copyOnOpen`. `Nip46Method` accepts the same object as `connectionOptions`.

The QR view always renders one signer link. Clipboard actions copy the original Nostr Connect URI even when `signerHref` returns a platform-specific intent, and report failure when the clipboard is absent or rejects. Each new pairing URI resets the copy state. `.nui-qr-actions` styles the clipboard action container; applications may use responsive CSS without changing the SDK-owned DOM.

The QR itself is a copy button. A separate 44 px button in its center cancels the old pairing and generates a new connection URI without copying it. Let `.nui-qr-surface` center both buttons in the same grid cell. Keep the code at its intrinsic size when space permits so its modules occupy whole pixels. The QR uses high error correction and a four-module quiet zone. The signer link is the primary action; QR and clipboard controls share an accessible status message. The mode switcher supports arrow keys, Home and End.
