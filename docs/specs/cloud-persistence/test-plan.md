# Cloud Persistence Test Plan

## Unit

- Convert TWD/JPY and two-decimal currencies to exact minor units.
- Map every supported ledger kind without turning fund additions or paybacks
  into income.
- Map same-currency and cross-currency transfers with destination amounts.
- Map one refund to multiple original expenses.
- Preserve void state, version, tags, event, source label, and audit metadata.
- Reject unresolved reference IDs instead of silently producing a misleading
  official row.

## Repository Integration

- Creating an account without a ledger record still queues and persists the
  owned account reference.
- Authenticated synchronization upserts the owner profile before dependent
  writes, and profile failure remains retryable.
- Category aliases are deduplicated and linked to the resolved canonical
  category without creating duplicate alias rows.
- Merchant names are normalized and expense-like ledger rows retain their
  owned `merchant_id` reference.
- A successful account/record bundle calls tables in dependency order.
- Replaying the same idempotency key returns the original result and does not
  insert a second parent or fee record.
- Reusing a key with another request hash fails safely.
- A transfer child failure leaves the queue item pending/error and does not
  mark the local parent synced.
- A stale version returns a conflict result without overwriting the remote row.
- Transport failures are retryable; ownership and validation failures are not
  retried indefinitely.

- A record edited several times between syncs reaches the cloud, and one whose
  cloud version came from another device is held back.
- Renaming an account, or signing in on a second device with an account of the
  same name, keeps the cloud account and its id.
- An empty device gets the whole ledger back with its links, and a second
  restore adds nothing.

## Local Fallback

- No Supabase configuration continues to save records locally.
- A missing session never displays a synced state.
- A cloud failure keeps the local record and queue item available.
- A media item uploads available local bytes before its metadata is marked
  synced; a missing byte payload stays pending for explicit re-selection.
- A late upload or metadata result does not recreate a scan the user already
  discarded.
- Existing clean CSV, JSON, and ZIP exports contain ledger fields only and no
  image bytes or base64 payloads.

## Browser Smoke

- Local-only mode can create and review a record without a network request.
- Configured-mode auth/loading/error states remain reachable.
- After email/password sign-in, the browser can create a record, show cloud
  sync readiness, and flush that record through the authenticated Supabase
  client.
- Offline/local-only status is visible when the cloud queue is pending.
- Desktop and mobile layouts do not expose raw Supabase errors or console
  errors.

## Required Commands

```text
npm run test
npm run test:coverage
npm run test:rls
npm run test:remote
npm run test:e2e
npm run build
git diff --check
git status --short
```

`npm run test:rls` runs `supabase/tests/rls.integration.sql` against the local
Supabase database. It creates isolated test identities, verifies owner-only
visibility, rejects cross-owner ledger references, rejects cross-owner media
links, and cleans up its rows in the same transaction.
The runner discovers the sole active `supabase_db_*` container. When multiple
local Supabase projects are running, set `SUPABASE_DB_CONTAINER` to the intended
database container before running the command.

`npm run test:remote` is a manual release-gate command. It requires a temporary
server-only Supabase secret or service-role key in the process environment,
creates an isolated confirmed test user, and uses that user's authenticated
session for all
application writes, verifies the canonical persistence entities and transfer
idempotency replay against the remote project, removes the smoke rows in
dependency order, then deletes the test user. The key is never read from a
committed file and no image bytes are uploaded.
