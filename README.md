# KinéManager

Clinic management monorepo with a Next.js App Router frontend, NestJS REST API and PostgreSQL/Prisma persistence.

Each deployment is for one clinic and uses its own PostgreSQL database. Do not share one stack across independent clinics.

## Get started locally

Requirements: Node.js 20+, npm 10+, and Docker Desktop (or PostgreSQL 16).

1. Copy `.env.example` to `.env`. Generate unique values for the database password, bootstrap administrator password (at least 16 characters), JWT secret (at least 32 characters), and `MEDIA_ENCRYPTION_KEY` (64 hex characters, for example `openssl rand -hex 32`). Use URL-safe characters for `POSTGRES_PASSWORD`, and keep it synchronized with `DATABASE_URL`.
2. Start PostgreSQL: `docker compose up -d postgres`.
3. Install dependencies: `npm install`.
4. Generate Prisma client: `npm run db:generate`.
5. Apply the initial migration: `npm run db:migrate` (uses Prisma migrate dev).
6. Create the initial roles and administrator: `npm run db:seed`.
7. Start both apps: `npm run dev`.

Frontend: http://localhost:3000. API: http://localhost:4000/api. Swagger (development only): http://localhost:4000/api/docs.
API health probes: `/api/health/live` (process) and `/api/health/ready` (PostgreSQL readiness).

The seeded administrator email/password are controlled by `BOOTSTRAP_ADMIN_EMAIL` and `BOOTSTRAP_ADMIN_PASSWORD`. Seeding refuses missing or short bootstrap credentials. Never use example credentials in a shared environment.

## Docker deployment

Set unique database, JWT and media-encryption secrets, an HTTPS `WEB_ORIGIN`, a browser-reachable `NEXT_PUBLIC_API_URL`, and bootstrap credentials in `.env`, then run `docker compose up --build -d` behind a TLS reverse proxy. PostgreSQL binds to localhost only; the API container waits for it and applies committed migrations. Seed a new database once with `docker compose exec api npx tsx packages/database/prisma/seed.ts`. API and web containers run as the unprivileged `node` user.

Before using existing uploaded files in production, back up the upload volume and run `npm run build -w @kinemanager/api` followed by `npm run media:encrypt -w @kinemanager/api` with `MEDIA_ENCRYPTION_KEY` set. New uploads are encrypted automatically; legacy files remain readable until this migration command is run.

## Database backups

For a consistent logical backup, run `docker compose exec -T postgres pg_dump -U kinemanager -d kinemanager -Fc > kinemanager-$(Get-Date -Format yyyyMMdd).dump` in PowerShell. Store encrypted copies outside the host and periodically test restore with `pg_restore` into a separate database. The named `postgres_data` volume is persistence, not a backup.

## Modules and access

Roles and permissions are database records. The seed installs Administrator, Receptionist, and Physiotherapist roles; adding therapists has no fixed application limit. The API checks active user accounts and permissions on authenticated requests. Clinical notes and medical history use separate read/write permission keys. Financial writes and insurance claims are audited without copying patient clinical data into logs. Appointment writes check for conflicts in the API and are protected by a PostgreSQL exclusion constraint to prevent concurrent double booking.

## Verification

`npm run build` builds API and frontend. `npm test` runs API unit tests. `npx prisma validate --schema packages/database/prisma/schema.prisma` checks schema syntax. Integration testing requires the PostgreSQL service to be running. Login uses a rate-limited HttpOnly session cookie; API requests from the web app include credentials and the CORS origin must match `WEB_ORIGIN`.
