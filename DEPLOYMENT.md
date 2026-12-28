# KinéManager production deployment

This repository is an npm workspaces monorepo. The Next.js frontend is `apps/web`, the NestJS API is `apps/api`, and the Prisma schema and committed migrations are under `packages/database/prisma`. Deploy the frontend and API as separate services. Use a separate PostgreSQL database and private object-storage bucket for each clinic.

This repository is linked to the Neon project `solitary-dust-77205260` on its `production` branch. Neon CLI keeps local credentials in the ignored root `.env`; do not copy them into `.env.example`. Run Prisma commands from the repository root so Prisma loads that root environment file. Neon supplies `DATABASE_URL` (pooled) and `DATABASE_URL_UNPOOLED`; `DIRECT_URL` must match the unpooled URL for Prisma migrations.

## Free demo mode

The Render Blueprint uses the Free web-service plan to support zero-cost demos. Render Free services sleep after 15 minutes without traffic, can take about a minute to wake, have no SSH shell or persistent disk, and are not intended for production. Neon Free has monthly compute, storage, and egress quotas. Use synthetic data only in this mode; do not store real patient records or medical images. For a clinic deployment, choose hosting and storage plans that meet the clinic's privacy, availability, backup, and compliance requirements.

## Production topology

- Vercel serves `apps/web`.
- Render runs the NestJS API using the root workspace install.
- A managed PostgreSQL provider owns the database and backups.
- An S3-compatible private bucket stores encrypted documents, patient photos, progress media, and therapist photos. Render's filesystem is never used for production uploads.
- GitHub Actions builds both applications and deploys Vercel on pushes to `main`. Render's GitHub integration deploys the API from the same branch after the GitHub check succeeds (configure the Render auto-deploy check accordingly).

Production browser API calls use a same-origin Vercel rewrite to Render, keeping the session cookie first-party. Set the API's `WEB_ORIGIN` to the exact frontend origin. The Render Blueprint uses `COOKIE_SAME_SITE=none` and `COOKIE_SECURE=true`; custom domains under the same registrable domain are also supported.

## Environment variables

Set secrets in Vercel/Render/provider secret stores, never in GitHub files or committed `.env` files. Root, API, and web `.env.example` files contain placeholders only.

| Variable | Where | Production value |
| --- | --- | --- |
| `NEXT_PUBLIC_API_URL` | Local development | Direct API base URL, normally `http://localhost:4000/api`; production frontend requests use same-origin `/api` |
| `API_REWRITE_ORIGIN` | Vercel | Render API origin without `/api`, e.g. `https://kin-manager-api.onrender.com` |
| `WEB_ORIGIN` | Render | Exact Vercel/custom frontend origin, e.g. `https://app.example.com`, without a path or trailing slash |
| `DATABASE_URL` | Render runtime | Neon pooled URL for the API; retain Neon TLS parameters |
| `DIRECT_URL` | Render migration command | Neon unpooled URL for Prisma migrations. Locally, set it to Neon `DATABASE_URL_UNPOOLED` |
| `JWT_SECRET` | Render | Random, unique secret of at least 32 characters; Render can generate one |
| `MEDIA_ENCRYPTION_KEY` | Render | 64 hex characters from a cryptographically secure generator (`openssl rand -hex 32`); back it up separately because losing it makes stored media unreadable |
| `AWS_ENDPOINT_URL_S3`, `AWS_REGION` | Render | Neon Object Storage endpoint and region from the Neon CLI environment pull |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | Render | Neon Object Storage credential from the Neon CLI environment pull; keep private |
| `S3_BUCKET` | Render | Optional for Neon (the configured private bucket is `uploads`); set it for other S3-compatible providers |
| `S3_REGION`, `S3_ENDPOINT` | Render | Optional generic S3 settings; Neon values can use the `AWS_*` variables above |
| `S3_FORCE_PATH_STYLE` | Render | `true` only if required by the S3-compatible provider; otherwise `false` |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | Render | Narrowly scoped credentials for this bucket, or omit both when the provider role supplies credentials |
| `COOKIE_SAME_SITE` | Render | `none` for separate Vercel/Render domains; `lax` for same-site custom domains |
| `COOKIE_SECURE` | Render | `true` whenever `COOKIE_SAME_SITE=none` |
| `TRUST_PROXY` | Render | `true` so Nest/Express honors Render's forwarded HTTPS/client IP headers |
| `NODE_ENV` | Render | `production` |
| `BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_PASSWORD` | One-time seed only | Unique clinic administrator identity and a generated long password. Remove after seeding; no default account is created. |

Generate independent values for every clinic. Do not use real patient data for build, smoke, or deployment checks. The API fails at startup if production encryption or object-storage configuration is missing.

## Database and Prisma migrations

1. Provision an external PostgreSQL database with TLS, a strong unique credential, restricted network access, and automated backups/PITR. Create a separate database per clinic.
2. Copy the provider's direct URL to `DIRECT_URL`. If it offers a session/transaction pooler, put its runtime URL in `DATABASE_URL`; otherwise use the direct URL for both. Prisma reads `DATABASE_URL` at runtime and `DIRECT_URL` for migration operations.
3. Review the committed SQL under `packages/database/prisma/migrations` before release. Do not use `prisma db push` or run `prisma migrate dev` in production. Render's pre-deploy step runs `npm run db:deploy`, which applies committed pending migrations only.
4. Before a release, create/verify a restorable backup and review each new migration for locking, data-loss, and compatibility risks. This repository contains no automatic destructive migration step; operators must still inspect any future migration SQL.
5. Apply schema changes locally with `npm run db:migrate`, commit both schema and migration, then let Render run `prisma migrate deploy` during pre-deploy. Keep application changes compatible with the currently deployed schema during rolling deploys.

Financial values use TND with three decimal places. The committed precision migration widens existing PostgreSQL numeric columns; it does not apply an exchange rate or change any stored amount. Deploy that migration before enabling the updated financial forms. User profile photos use the existing encrypted private object-storage service; the profile migration adds only nullable storage metadata to `User`.

## Backups and restore drill

Enable managed-provider automated backups and point-in-time recovery, and set a retention period that meets clinic requirements. Back up the object bucket too: database backups alone do not contain media. Preserve the `MEDIA_ENCRYPTION_KEY` in a separate encrypted secrets vault and test recovery access to it.

For an additional logical backup, use a secure operator workstation and the provider's direct URL:

```sh
pg_dump --format=custom --no-owner --no-acl "$DIRECT_URL" --file="kinemanager-$(date -u +%Y%m%dT%H%M%SZ).dump"
```

Encrypt the dump before transferring it to a separate account/region. Never put database URLs or dumps in the repository. Periodically restore the dump into a newly created isolated database (never over production), then run `pg_restore --list backup.dump` and verify the schema/application against synthetic data. For an actual recovery, pause writes, restore the database to a new instance, restore the matching object-bucket version/backup and encryption key, point Render at the recovered services, verify health, and only then resume users. Record the recovery point and any media/database timestamp mismatch.

## Private medical media

The linked Neon project declares a private `uploads` bucket in `neon.ts`. Neon Object Storage exposes an S3-compatible API; the API accepts Neon’s `AWS_ENDPOINT_URL_S3`, `AWS_REGION`, and scoped access credentials, and uses path-style requests. The application encrypts each file with `MEDIA_ENCRYPTION_KEY` before upload. Object keys are never sent to clients as URLs. Reads pass through Nest routes that check the authenticated session and patient/clinical/insurance permissions; responses are private and non-cacheable. Keep signed public URLs disabled.

Production startup refuses to run without a configured object-storage bucket and region; for Neon these come from the endpoint settings and the bucket defaults to `uploads`. It never falls back to Render disk. Local development can use `apps/api/uploads`. Existing local upload folders are not migrated by deployment: before launch, move any authorized existing files to the bucket using a separately reviewed, encrypted transfer and update their corresponding database keys safely. Do not use the deployment build or migration as a patient-file transfer tool.

## Deploy in order

1. **GitHub:** initialize/push this repository to a private GitHub repository. Add branch protection for `main` and require the `build` job. Configure Vercel and Render to use this repository. GitHub Actions deploy needs `VERCEL_TOKEN`, `VERCEL_ORG_ID`, and `VERCEL_PROJECT_ID` repository secrets.
2. **PostgreSQL:** create the production database, TLS URLs, restricted access, automated backup/PITR, and test a backup/restore in a separate database. Keep `DIRECT_URL` out of Vercel.
3. **Object storage:** create the private, versioned bucket, access policy, and credentials/role. Generate and securely escrow `MEDIA_ENCRYPTION_KEY`.
4. **Render API:** create a Blueprint service from `render.yaml`. Set `DATABASE_URL`, `DIRECT_URL`, `WEB_ORIGIN`, the media key, and bucket settings in Render. Add a custom API domain and TLS. Leave the health path as `/api/health/ready`. The live probe is `/api/health/live`; ready returns success only when PostgreSQL responds. Render's pre-deploy migration runs before each deploy.
5. **Initialize the administrator:** after the first successful migration, set `BOOTSTRAP_ADMIN_EMAIL` and a unique generated `BOOTSTRAP_ADMIN_PASSWORD` in Render temporarily and run `npm run db:seed` from a Render shell/one-off job. Verify login, then remove both variables and store credentials in the clinic's approved password manager. Never use sample credentials.
6. **Vercel:** import the GitHub repository, set Root Directory to `apps/web`, enable access to files outside the root directory for the workspace build, and use the included `apps/web/vercel.json`. Set `API_REWRITE_ORIGIN` to the Render API origin, configure the frontend domain, and deploy. The production browser calls `/api/*` on Vercel, which rewrites server-side to Render.
7. **Connect and verify:** set Render `WEB_ORIGIN` to the exact Vercel/custom origin and keep `COOKIE_SECURE=true`. The browser uses Vercel's same-origin `/api` route. Redeploy Render. Check `/api/health/live`, `/api/health/ready`, login/logout, and an upload/download with synthetic files and a non-production test account. Confirm an object appears in the private bucket and no file is written to the Render service filesystem.
8. **Release workflow:** merge only after GitHub build succeeds. Vercel is deployed by the workflow; configure Render auto-deploy to wait for the required GitHub check. Check both provider deployment logs and health after each release. Never seed or migrate against patient data in a test environment.

## Local production build checks

With dependencies installed and no patient data required:

```sh
npm ci
npm run db:generate
npm run build
npm run lint
```

These commands generate Prisma client and build/type-check the apps. They do not connect to a production database or execute migrations. Do not run the seed command against production except for the explicit one-time bootstrap above.

## Logging and operational checks

Nest logs and runtime errors go to stdout/stderr for Render's log drain. Keep provider log retention/access restricted. Do not log request bodies, cookies, authorization headers, medical data, or object credentials. The health endpoints return only process status or database readiness, and protected media routes disable caching. Alert on failed deploys, readiness failures, database capacity, and object-storage errors.
