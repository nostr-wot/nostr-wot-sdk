// Exercise the built package through its published export map. The root namespace
// must preserve both runtime values and type-only exports from each subpath.
import type { NostrSigner } from 'nostr-wot-sdk/signers';
import * as identity from '@nostr-wot/identity';
import * as accounts from '@nostr-wot/identity/accounts';
import * as vault from '@nostr-wot/identity/vault';
import * as permissions from '@nostr-wot/identity/permissions';
import * as signing from '@nostr-wot/identity/signing';
import * as bunker from '@nostr-wot/identity/bunker';

const surface: typeof identity = { accounts, vault, permissions, signing, bunker };
const account: (input: identity.accounts.Account) => accounts.SafeAccount = surface.accounts.toSafeAccount;
const vaultClass: typeof vault.Vault = surface.vault.Vault;
const permissionClass: typeof permissions.Permissions = surface.permissions.Permissions;
const signerClass: typeof signing.SignerCore = surface.signing.SignerCore;
const localSigner: new (key: Uint8Array, options?: identity.signing.PrivateKeySignerOptions) => NostrSigner =
  surface.signing.PrivateKeySigner;
const serverClass: typeof bunker.BunkerServer = surface.bunker.BunkerServer;
