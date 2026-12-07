# Redline

Image review and approval for design studios. NestJS API, Next.js frontend, MongoDB Atlas for application records and GridFS image files, and a separate worker for thumbnails and approval emails. PostgreSQL, Redis and R2 are no longer runtime dependencies.

## Run locally

Requires Node.js 22+ and a MongoDB replica set (Atlas supports transactions). Configure `api/.env` from `api/.env.example` and `web/.env.local` from `web/.env.example`. Keep credentials out of Git.

```powershell
npm ci
npm run db:deploy
npm run build
npm run dev:local
```

Open http://localhost:3100. Health: http://localhost:3002/health. The launcher starts API, web and a separate worker; stop with Ctrl+C. It reads the existing Atlas connection from `api/.env` and uses the separate `redline` database. Use `npm run dev:api`, `npm run worker:dev`, and `npm run dev:web -- -p 3100` in separate terminals for watch mode.

## Deploy

Use the same MongoDB database for the API and worker. Atlas network access must permit the deployment host. Keep the database name in the connection URL; a replica set is required for transactions.

Set these on the host:

- `DATABASE_URL`: MongoDB connection URL with `/redline` database.
- `JWT_SECRET`: random secret of at least 32 characters, identical on API and worker. Keep it stable; rotating it invalidates login and image tickets.
- `WEB_ORIGIN`: public HTTPS frontend origin, without a trailing slash.
- `API_PUBLIC_URL`: public HTTPS API origin, without a trailing slash. Signed image links use it.
- `NEXT_PUBLIC_API_URL`: the same API origin, supplied when building the frontend. Changing it requires rebuilding.
- Optional `RESEND_API_KEY` and `EMAIL_FROM`: verified Resend sender for approval emails.

Native deployment: run `npm ci`, `npm run db:deploy`, and `npm run build`. Run `npm run start -w api`, `npm run worker`, and `npm run start -w web -- -p 3100` as three supervised processes. Configure the platform port or reverse proxy for each HTTP service. The worker runs continuously and needs no public port.

Docker deployment: put runtime values in ignored `api/.env`, and set `API_PUBLIC_URL` in the shell or root `.env` for Compose build interpolation. Then:

```powershell
docker compose build
docker compose run --rm api npm run db:deploy
docker compose up -d
```

Compose binds API port 3002 and web port 3100 to localhost for an HTTPS reverse proxy. Allow request bodies of at least 20 MiB and an upload timeout suitable for your users. API CORS allows the exact `WEB_ORIGIN`. The Docker build excludes environment files and local backups. Containers store files in Atlas, so no upload volume is required. Docker is not installed on the current development machine; container execution has not been verified here.

## Product workflow

Create an account, project and asset, then upload an image. Supported static JPEG, PNG, WebP and AVIF files are limited to 20 MiB and 40 megapixels. The browser obtains a five-minute signed PUT ticket and uploads to the API, which stores bytes in GridFS. Creating a version verifies upload ownership, content type, length and hash, saves PROCESSING, and returns promptly. The separate worker polls MongoDB, atomically leases jobs, creates an immutable original plus a WebP thumbnail up to 1600 pixels, records dimensions/format, and marks READY. The page polls every two seconds. Invalid images become FAILED; abandoned temporary uploads expire through worker cleanup after one day.

Click the image to create percentage-positioned pins, reply, resolve or reopen threads. Optimistic pins roll back on failed saves. Versions have separate feedback. Compare two ready versions with the draggable or keyboard-operated image divider and resolution counts. Private image read tickets expire after an hour; reloading refreshes them.

Owners can add registered teammates as Editors or Viewers. Editors upload and review; Viewers read only. Owners manage membership and client links. Permission checks apply to every request, including a version commit after access removal. Previously issued image tickets remain valid until expiry.

Share with client creates a private bearer link valid for seven days. Clients enter a name, switch versions, add pins/replies and approve without registering. Names are self-reported. Approval locks that version against all further feedback; new versions remain available. Transactions and shared revision writes serialize approval, feedback, version numbering and team changes, with retries for MongoDB write conflicts.

Project Activity shows names, asset/version/pin targets, timestamps and asset filtering, refreshing every five seconds. Approval creates a durable, unique-per-version email outbox entry in the same transaction. The worker sends with a stable Resend idempotency key and retries temporary failures up to eight times. Without email settings, entries stay pending. SENT means provider acceptance, not inbox delivery. Inspect using `npm run notifications`; retry failed entries using `npm run notifications -- retry <id>`. A manual retry outside Resend's 24-hour idempotency window can duplicate an ambiguously accepted email.

## Existing data and backups

The previous local PostgreSQL records and image objects were copied into the Atlas `redline` database. The ignored `.local-storage/mongodb-migration` directory contains the source backup. `scripts/import-mongodb.mjs` imports that specific backup idempotently; do not treat it as a general migration command or rerun it against a different database casually. Keep backups private. The retired PostgreSQL migrations remain historical only; MongoDB uses `prisma db push` through `npm run db:deploy` to create indexes.

## Verification

With production builds and the local app running:

```powershell
npm run test:team
npm run test:block5
npm run test:block6
npm run test:block7
```

These exercise actual uploads, GridFS reads and worker processing, version switching/comparison, team permissions, client approval locking and activity. They create and clean up their own account fixtures. The older Block 2/3/4 and notification scripts predate the MongoDB migration and are not MongoDB regression checks.

## Demo artifacts

The existing narrated MP4 tours and scripts remain in the project root. `npm run demo:redline -- --api-key-file <private-file>` records the complete product tour with Sarvam narration. Keep email delivery disabled while recording fictitious accounts. Those videos were recorded before the MongoDB migration and do not demonstrate deployment.
