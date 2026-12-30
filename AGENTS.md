# nostr-wot-sdk

## Upstream SHAs are not durable references

Comments, tests, changesets and docs here explain a guard by pointing at the code it was
ported from, most often in the browser extension. **Do not point at a commit SHA.** The
extension's `main` has been squashed and force-rewritten: every extension SHA this repo
once quoted is unreachable from it, `5659678` is fully dangling, and those objects survive
only in one local clone on one local ref. When they are garbage collected the pointer is
gone for good, and what is left is a comment that explains nothing. The code itself is
still there under different commits, which is why the file is the thing to name.

Commit subject lines are no more durable than the SHAs. A rewrite squashes many changes
into one release commit, so "Harden authentication boundaries" is no longer findable with
`git log --grep` either. Do not lean on it as the anchor.

Anchor on what survives a rewrite:

- the upstream **file path and symbol**, plus the behaviour, for example "the extension's
  `src/domain/signing/authentication.ts` keys a grant on protocol, exact signed URL and
  method" rather than "see `6db46fa`";
- for a shape the upstream has since **replaced**, say so and name what carries the
  current one, so a reader who opens that file is not confused by what they find.
  `requiresDestination` is the live example: it no longer exists, and
  `AuthenticationRequest.crossOrigin` is what expresses the same thing now;
- for a shape the extension spells inline where this repo gives it a name, say that too.
  `AUTHENTICATION_SIGN_KINDS` and `ENDPOINT_GRANT_VERSION` have no upstream counterpart
  as constants.

A SHA may stay where it adds provenance a path cannot, such as recovering code the
upstream has since deleted, but only beside the repository and the files, and marked as
possibly unresolvable, so the sentence still reads when the SHA does not resolve.

Verify a re-anchored citation against the extension's current `main` at
`../nostr-wot-extension` before you write it, and read that clone only: the browser loads
it unpacked, so writing it breaks someone's session.

`grep -rIn '<<<<<<<\|>>>>>>>' packages/` before every commit. A `git add -A` after a
partial conflict resolution has already committed markers in this workspace once.

## npm publishing

Use the Release workflow on main. Each public workspace must trust GitHub Actions in `nostr-wot/nostr-wot-sdk`, workflow `release.yml`, with direct publish permission and no environment. Publication uses short-lived credentials. Never place a registry token in the repository or a user's npm configuration.

- For normal releases add a changeset. The workflow versions packages, refreshes recipes and exports, builds, and tests the staged distribution. `scripts/release-preflight.mjs` checks the actual built files before upload. Do not add package lifecycle hooks that rebuild them on publish.
- Before committing versions or uploading, `scripts/registry-release.mjs preflight` checks each pending package with npm's OIDC exchange. If a publisher is missing or expired, correct that package's connection in npm. Do not remove a valid publisher. Initial package registration needs a separate bootstrap.
- npm uploads are independent. If an upload fails or metadata is slow, inspect the registry and dispatch Release on current main. Changesets skips existing versions. Do not bump versions to retry an unchanged upload.
- The verification step waits for the latest tags and their download URLs, then runs clean installs with an empty cache. It checks the SDK demo and all public entry points, then pushes missing tags from the registry's recorded source commits. Reproduce read-only checks with `npm ci` and `node scripts/registry-release.mjs verify` on the release commit.
