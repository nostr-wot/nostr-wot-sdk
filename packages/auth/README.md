# @nostr-wot/auth

[Online documentation](https://nostrwot.com/docs/sdk/auth) · [Package guide](https://github.com/nostr-wot/nostr-wot-sdk/blob/main/docs/package-guide.md) · [Migrate to v4](https://github.com/nostr-wot/nostr-wot-sdk/blob/main/docs/package-migration.md)

Verify control of a Nostr public key on an HTTP server. Issue a challenge, validate a signed kind 27235 event and return a JWT through four Web API route handlers.

| Entry | What's in it |
|---|---|
| `@nostr-wot/auth` | `createAuthService`, `createHandlers` (Web standard), low-level challenge/verify/JWT primitives |
| `@nostr-wot/auth/next` | `createNextHandlers` — Next.js App Router shim |
| `@nostr-wot/auth/client` | `loginWithSigner`, `fetchMe`, `logout` — drives the full flow on the client |

## Why

A browser session tells the UI which signer is active. A server can verify a signed challenge before allowing account access. The default service keeps no challenge database. If each challenge must be usable only once, add a shared consume-once store as described below.

## Install

```bash
npm install @nostr-wot/auth nostr-wot-sdk nostr-tools
```

## Quick start (Next.js App Router)

### 1. Create the service

Use a server-only secret and replace the example host on both sides. The signed `u` tag must match `expectedVerifyUrl` exactly, including protocol, path and any trailing slash.

```ts
// lib/auth.ts
import { createAuthService } from "@nostr-wot/auth";
import { createNextHandlers } from "@nostr-wot/auth/next";

export const auth = createAuthService({
  secret: process.env.NOSTR_AUTH_SECRET!,    // 32+ random bytes; HMAC + JWT
  challengeTtlSec: 300,                       // 5 min
  jwtTtlSec: 60 * 60 * 24 * 7,               // 1 week
  jwtIssuer: "https://myapp.com",
  expectedVerifyUrl: "https://myapp.com/api/auth/verify",
});

export const handlers = createNextHandlers(auth, {
  cookie: true,                  // also set/clear the JWT as an HttpOnly cookie
  cookieName: "myapp_auth",      // default "nw_auth"
  cookieAttrs: { sameSite: "Lax", secure: true },
});
```

### 2. Mount the routes

```ts
// app/api/auth/challenge/route.ts
import { handlers } from "@/lib/auth";
export const POST = handlers.challenge;
```

```ts
// app/api/auth/verify/route.ts
import { handlers } from "@/lib/auth";
export const POST = handlers.verify;
```

```ts
// app/api/auth/me/route.ts
import { handlers } from "@/lib/auth";
export const GET = handlers.me;
```

```ts
// app/api/auth/logout/route.ts
import { handlers } from "@/lib/auth";
export const POST = handlers.logout;
```

That's it. Four files. `<5min` of work.

### 3. Drive the flow from the client

```ts
import { loginWithSigner, fetchMe, logout } from "@nostr-wot/auth/client";
import { Nip07Signer } from "nostr-wot-sdk/signers";

const baseUrl = "https://myapp.com/api/auth";
const { pubkey } = await loginWithSigner({ baseUrl, signer: new Nip07Signer() });
const me = await fetchMe<{ pubkey: string }>({ baseUrl });
if (me?.pubkey !== pubkey) throw new Error("Server session unavailable");

// At sign-out
await logout({ baseUrl });
```

## How it works

1. **Challenge** — server generates a random 16-byte nonce, packs it with a unix timestamp, HMAC-SHA256s the whole thing with `secret`. Returns `<base64url(payload)>.<base64url(hmac)>`. **No state.**
2. **Verify** — client signs a kind-27235 (NIP-98) event with `["challenge", "<the-string>"]`, `["u", "<verify-url>"]`, `["method", "POST"]`. Server verifies the signature with `nostr-tools`, recomputes the HMAC, checks the timestamp against the TTL, validates `u`/`method` if configured, then issues a JWT.
3. **JWT** — HS256-signed via [`jose`](https://github.com/panva/jose), claims include `pubkey` (subject) + anything `onVerify` returns. Optionally set as an `HttpOnly` cookie.
4. **`/me`** — reads the JWT off `Authorization: Bearer …` or the cookie, returns the payload.
5. **`/logout`** — clears the cookie. A JWT already issued can still be valid until expiration.

The kind-27235 standard is **NIP-98** (HTTP Auth). This package extends it with a `challenge` tag for replay-resistance.

## Security notes

- **Secret rotation.** When you change `secret`, all existing JWTs and pending challenges become invalid. Plan for it.
- **Challenge TTL.** Default 5 minutes. Long enough for users to fumble through a hardware key prompt; short enough that a leaked challenge expires fast.
- **Skew tolerance.** `created_at` on the signed event is checked within ±60s by default — tunable via `skewSec`. Tighten in lockstep with your server's clock guarantees.
- **`expectedVerifyUrl`.** Strongly recommended in production. Without it, a client could reuse a verify event signed for a *different* origin (e.g. an attacker's site).
- **Cookie flags.** Defaults: `HttpOnly`, `SameSite=Lax`, `Path=/`. `Secure` toggles on automatically when `SameSite=None`. For cross-subdomain flows, set `cookieAttrs.domain`.
- **Replay protection.** The stateless verifier can accept the same signed event more than once while it remains valid. For single use, atomically claim the verified challenge in a shared store inside `onVerify` before any side effects or token issuance. Keep it claimed through expiration and throw on duplicate claims or store failures.

## Custom claims via `onVerify`

```ts
createAuthService({
  secret: process.env.NOSTR_AUTH_SECRET!,
  expectedVerifyUrl: "https://myapp.com/api/auth/verify",
  async onVerify({ pubkey }) {
    const user = await db.users.findUnique({ where: { pubkey } });
    if (!user || user.banned) throw new Error("forbidden");
    return {
      uid: user.id,
      role: user.role,
      tier: user.tier,
    };
  },
});
```

The returned object is merged into the JWT payload. Throwing aborts the login (returns 401 with `error: "hook_rejected"`).

## Reading the JWT in server code

For RSC or server actions:

```tsx
// app/dashboard/page.tsx (server component)
import { handlers } from "@/lib/auth";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

export default async function Dashboard() {
  const headerList = await headers();
  const req = new Request("https://myapp.com/dashboard", { headers: new Headers(headerList) });
  const payload = await handlers.readJwt(req);
  if (!payload) redirect("/login");
  return <h1>Welcome {payload.pubkey}</h1>;
}
```

For middleware:

```ts
// middleware.ts
import { handlers } from "@/lib/auth";
import { NextResponse } from "next/server";

export async function middleware(req: Request) {
  const payload = await handlers.readJwt(req);
  if (!payload) return NextResponse.redirect(new URL("/login", req.url));
}
```

## Other frameworks

`createHandlers` returns Web-standard `(req: Request) => Promise<Response>` functions. Mount in:

- **Hono** — `app.post("/auth/challenge", (c) => handlers.challenge(c.req.raw))`
- **Bun.serve** — `if (url.pathname === "/auth/challenge") return handlers.challenge(req)`
- **Cloudflare Workers** — same as above
- **Deno** — `Deno.serve(handlers.challenge)`

## Lower-level primitives

For when you need to plug into a custom flow:

```ts
import {
  issueChallenge,
  verifyChallenge,
  verifyAuthEvent,
  signAuthJwt,
  verifyAuthJwt,
} from "@nostr-wot/auth";

const { challenge, expiresAt } = await issueChallenge(secret, 300);
const result = await verifyChallenge(challenge, secret, 300);
// → { ok, reason?, issuedAt? }

const verifyResult = await verifyAuthEvent(signedEvent, {
  secret,
  challengeTtlSec: 300,
  expectedUrl: "https://myapp.com/api/auth/verify",
  expectedMethod: "POST",
});

if (!verifyResult.ok) throw new Error("Authentication failed");
const jwt = await signAuthJwt({ pubkey: verifyResult.pubkey }, { secret });
const payload = await verifyAuthJwt(jwt, { secret });
```

## License

GNU General Public License version 3 only (`GPL-3.0-only`) — see [LICENSE](LICENSE) and [NOTICE](NOTICE).
