# Axolotl

Lab companion PWA: protocols, runs and lab book. Mac for authoring, iPhone for the bench.
Phase 1 spine: app shell, sign-in with password + TOTP, and storage. No lab features yet.

## Storage model: the Mac folder is the master, the phone is a run-time view

- **Mac** (Chrome or Edge, installed as an app): you pick a folder, e.g. in iCloud Drive.
  It is the source of truth. The folder handle is remembered in IndexedDB. On launch
  the app checks it without prompting and shows a banner if the browser dropped
  permission (one click to allow again), or the folder moved or vanished (pick it again).
  A marker file `.labcompanion/folder.json` stops a wrong or empty folder from being
  adopted without asking.
- **iPhone**: no folder. It shows what the Mac publishes (protocols, calendar, to-dos,
  notes, results), cached in IndexedDB so it works offline, writes calendar entries,
  to-dos and notes, and logs runs. Attachments are listed but not carried: the files
  stay on the Mac.
- **Supabase** relays between them. Runs logged on the phone go up when online, and the
  Mac writes them into `lab-book/runs/<id>.json`.

```
<folder>/
  .labcompanion/folder.json   marker with the folder's id
  protocols/<id>.json         protocol versions (locked ones are runnable on the phone)
  projects/<id>.json
  calendar/<id>.json
  todos/<id>.json
  notes/<id>.json
  experiments/<id>.json       including its results and its run settings
  attachments/<id>.json       what a file is and how it is marked up
  attachments/files/<code>-<date>-<n>-<name>.<ext>
                              the images and PDFs themselves: the only files
                              here that are not .json, and the only ones that
                              never leave the Mac
  lab-book/runs/<id>.json     run snapshot + every entry, written by the app
```

If a file was edited on the Mac while the phone changed the same record, the folder wins
and the phone's version is saved beside it as `<id>.conflict-<time>.json`.

## Integrity rules (enforced in Postgres, see `supabase/migrations`)

- Row-level security on every table; every row has one `owner`.
- Every data table also requires an MFA-verified (aal2) session.
- Locked protocol versions cannot change. Run snapshots cannot change. Run entries are
  append-only. Nothing is hard-deleted from the app (soft delete with `deleted_at`).
- Reads go through `public.can_read(owner)`, so labmate sharing can be added later by
  changing that one function.

See **SETUP.md** for step-by-step setup on a Mac (GitHub, Supabase, keys, GitHub Pages hosting, installing).

## Run it

```bash
npm install
npm run dev:demo      # no Supabase needed: in-browser fake server, real TOTP codes
npm test              # 105 tests: auth, TOTP, recovery codes, RLS, folder, cache, sync
npm run build
```

## Connect Supabase

Follow **SETUP.md** Parts 4–6: create the project, run `supabase/migrations/*.sql` in the SQL editor, deploy the `redeem-recovery-code` function, and put the URL and publishable key in `.env.local`.

## Code map

| Path | What |
|---|---|
| `src/auth/authFlow.ts` | Sign-in state machine: signed_out → enrol_mfa / challenge_mfa → ready |
| `src/auth/supabaseBackend.ts` | Supabase Auth adapter |
| `src/auth/memoryBackend.ts` | In-memory auth server (demo mode and tests) |
| `supabase/functions/_shared/recovery.ts` | Recovery codes, shared with the edge function |
| `src/storage/folder/folderStore.ts` | Mac folder: connect, remember, re-grant, reconnect |
| `src/storage/cache.ts` | IndexedDB cache + outbox |
| `src/storage/sync/syncEngine.ts` | Push outbox in order, pull by keyset cursor |
| `src/storage/folderMirror.ts` | Folder ↔ cache, conflict copies, lab-book files |
| `src/storage/storage.ts` | What the app calls; knows Mac (master) vs phone (viewer) |
| `tests/db/` | Migration run in PGlite (real Postgres) with RLS checks |
