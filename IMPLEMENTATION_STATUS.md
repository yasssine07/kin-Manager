# Implementation status

KinéManager is a single-clinic application foundation built with Next.js, NestJS, Prisma and PostgreSQL. The selected SaaS model is one isolated deployment and database per clinic; provisioning, upgrades, monitoring and restore automation are still required before operating this as a managed SaaS.

## Implemented

- Patient records, assignments, clinical assessments, patient photos, private document uploads, and before/after image/video progress records.
- Therapist profiles, work schedules, account management, and therapist photos.
- Appointment scheduling, check-in, schedule validation, patient/therapist overlap protection in PostgreSQL, treatment plans and treatment sessions.
- Payments, invoices, expenses, insurance companies and claims, dashboard metrics, financial CSV export.
- JWT-backed revocable sessions delivered in HttpOnly SameSite cookies, route permissions, login throttling, audit events, request validation, security headers, and production secret checks.
- Relational Prisma schema, committed migrations, Docker Compose configuration and non-root API/web containers.
- PostgreSQL check constraints now protect positive amounts, reimbursement bounds, pain score bounds, positive prescribed session counts, and valid appointment time/duration ranges.
- New media uploads are AES-256-GCM encrypted at rest; production startup requires a 32-byte encryption key. Legacy files can be migrated with the API workspace media-encryption command.
- API liveness and database readiness endpoints are wired to Docker health checks; the web container waits for API readiness.
- REST collections with paging support now return a bounded page plus `hasMore`; page sizes are validated and capped at 100, with stable ID tie-breakers. Patient, user/audit and physiotherapist screens expose previous/next controls; legacy callers retain array responses under finite result caps.

## Verification performed

- API/web production builds and TypeScript checks pass.
- Prisma schema validation passes and the local database is synchronized at 9 applied migrations.
- 37 API unit tests cover appointment intervals, PostgreSQL rate limiting, JWT/CSRF/RBAC behavior, production-origin validation, health readiness, media encryption, financial/treatment validation, upload signatures, duplicate check-ins, user permission data, transactional permission updates, bounded audit reads and pagination.
- Local HTTP smoke checks verified authenticated read routes, cookie login/logout, unauthorized rejection, invalid expense rejection and API/web security headers including private no-store caching.
- See `AUDIT_TEST_REPORT_2026-12-21.md` for detailed results and limitations.

## Remaining before real clinical production use

- Keep each clinic on its own deployment and database. Do not place multiple independent clinics in one instance. Automate per-clinic provisioning, upgrades, monitoring and encrypted restore testing for SaaS operations.
- Add integration and end-to-end tests against disposable PostgreSQL, including role-denial, upload/download, concurrency and migration-from-empty scenarios.
- Move media to private object storage, add quotas, retention, orphan cleanup and encrypted backup/restore procedures. Uploads check content signatures and encrypt new media, but this is not malware scanning or full media decoding; existing plaintext uploads must be migrated.
- Deploy behind HTTPS with trusted proxy settings and operational secret management. Login throttling is stored in PostgreSQL and shared by API instances in one clinic deployment.
- Replace remaining `any` request bodies with DTOs and complete validation for all endpoints. User-specific permission overrides can now be edited in the Users screen, and administrators can review a bounded audit page.
- Add monitoring, alerting, dependency scanning and security review. The npm registry was unavailable during the latest audit, so dependency advisories were not verified.
