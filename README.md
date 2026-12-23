# Sunday Trip Journal

A private family travel journal. An administrator invites each family member; there is no public sign-up, no public profile directory, and no anonymous access to any story or photo. Family members sign in with a username and a 4–12 digit PIN, share trip entries with private photographs, comment and reply, react with emoji, browse a family photo gallery, vote in polls and follow the trip timeline. Family viewers can read, comment, react and vote, but cannot publish entries, manage albums or manage accounts.

The repository is an npm-workspaces monorepo with a NestJS REST API, PostgreSQL, private image storage, and a React single-page frontend.

## Contents

- [What is included](#what-is-included)
- [Architecture](#architecture)
- [Folder structure](#folder-structure)
- [Data model](#data-model)
- [API reference](#api-reference)
- [Security model](#security-model)
- [Tests and verification](#tests-and-verification)
- [Local setup](#local-setup)
- [Environment variables](#environment-variables)
- [Deployment](#deployment)
- [Optional browser checks](#optional-browser-checks)

## What is included

| Capability | Details |
| --- | --- |
| Invite-only accounts | Administrators create, edit, disable, reactivate, reset PINs, and revoke sessions. No public registration route exists. |
| My account (administrators) | An administrator can edit their own full name, username, relationship, profile photograph and PIN from My account. Role, active state and deletion are not editable there, and other roles keep a read-only account page. |
| Roles | `ADMIN`, `TRAVELER`, `FAMILY_VIEWER`. The API enforces every permission, not just the UI. |
| Sign-in | Username + 4–12 digit PIN. Argon2id hashing, short-lived access tokens kept in memory, rotating refresh tokens in an HTTP-only cookie, reuse detection, per-account lockouts, and rate limits. |
| Journal entries | Title, story, one of six subjects (`travel`, `food`, `activities`, `funny`, `places`, `memories`), up to six private photos (JPEG/PNG/WebP, 8 MB each, validated by file signature), newest first. Author comes from the session. |
| Editing | Authors can edit or remove their own entries; administrators can edit or remove any entry. |
| Reactions | ❤️ 😂 😍 👍 🎉 🥰. One reaction per person per entry; add, switch, or remove. |
| Reading experience | Cursor-paginated feed, infinite scroll, subject/storyteller/date filters, photo lightbox, Explore page with totals and storytellers, account page, responsive mobile layout. |
| Comments | Threaded comments and replies on every entry. All signed-in roles can comment, reply and like comments; authors edit their own comments and admins moderate any comment. Soft thread limit of one flat reply level; deleting a comment removes its replies. |
| Notifications | Each member gets private notifications for comments on their entries, replies to their comments and reactions to their entries. No self-notifications. Unread badge in the navigation, mark one or all as read. |
| Announcements | Admins publish short family announcements; every active member except the author gets a notification. |
| Family gallery | All photos attached to entries with uploader, date-range and album filters, a lightbox, editable captions, and private albums with cover photos. Writers create and manage albums; uploaders, entry authors and admins edit captions. |
| Family polls | Admins create questions with 2–10 options and an optional closing time. Every role votes once; results show live percentages. |
| Trip timeline | Admins add activities with title, description, location and date/time; everyone reads them in chronological order with date filters. |
| Private media | Photos are served through short-lived signed URLs only. The browser never receives Supabase credentials. Pending uploads are attached when an entry is saved. |

## Architecture

```
Browser (React + Vite SPA)
   │  HTTPS JSON + multipart, access token in Authorization header (memory only)
   ▼
NestJS API (/api, global bearer-auth guard, role guards, validation, throttling, audit log)
   │                              │
   ▼                              ▼
PostgreSQL (Supabase-ready)     Private object storage
users, refresh_tokens, posts,   Supabase Storage bucket `journal-media` (production)
post_images, reactions,         or local disk driver with HMAC-signed URLs (offline dev/tests)
audit_logs
```

Key design choices:

- **The browser only talks to the API.** The frontend calls relative `/api` in development (Vite proxy) or `VITE_API_BASE_URL` in production. CORS allows only configured origins and sends credentials.
- **Tokens.** Login returns a JWT access token (default 10 minutes) that the SPA keeps in memory. The refresh token is stored only in an HTTP-only cookie scoped to `/api/auth`, defaulting to `SameSite=Lax` and `Secure` in production. Only a SHA-256 hash of each refresh token is stored. Each refresh rotates the token; presenting an already-rotated token revokes the token family. Disabling an account, resetting a PIN, or changing a role bumps the account's `session_version` and revokes sessions immediately.
- **PINs.** PINs are hashed with Argon2id. Failed sign-ins are generic; lockouts escalate at 5 failures (1 minute), 7 failures (5 minutes), and 10+ failures (15 minutes). Login is limited to 10 requests per minute per IP; refresh to 60 per minute. A global per-IP limit (`GLOBAL_RATE_LIMIT`, default 300/minute) covers the rest of the API. Audit logs record security-relevant actions without PINs, tokens, or secrets.
- **Storage drivers.** `STORAGE_DRIVER=supabase` is the default and uses the private `journal-media` bucket with signed URLs. `STORAGE_DRIVER=local` is for offline development and tests: files are written under `LOCAL_STORAGE_DIR` and served by `GET /api/uploads/local/:id?expires=…&signature=…` using an HMAC signature tied to `JWT_ACCESS_SECRET`.
- **Database access.** The API talks directly to PostgreSQL through `pg` with parameterised SQL; there is no ORM. A small custom migration runner applies ordered SQL files from `apps/api/src/database/migrations` and records them in `schema_migrations`. The initial migration also enables RLS and revokes access from Supabase's `anon`/`authenticated` roles, and attempts to create the private storage bucket when hosted on Supabase.
- **Frontend.** React 19, Vite, TypeScript, Tailwind CSS v4, TanStack Query, React Router, React Hook Form + Zod, Radix primitives styled in a shadcn-style component set, Sonner toasts, bundled Inter/Fraunces variable fonts. Routes are lazy-loaded; global state is limited to auth and server cache. Image uploads are compressed in the browser, sent by XHR with progress, retry and remove controls, and cleanup of failed/pending uploads.

### Role permissions

| Action | ADMIN | TRAVELER | FAMILY_VIEWER |
| --- | --- | --- | --- |
| Read entries, photos, filters, stats, gallery, polls, timeline, announcements | Yes | Yes | Yes |
| Add / change / remove own reaction | Yes | Yes | Yes |
| Comment, reply, edit own comment, like comments | Yes | Yes | Yes |
| Delete any comment | Yes | No | No |
| Vote once in family polls | Yes | Yes | Yes |
| Upload images and create entries | Yes | Yes | No |
| Edit / delete own entry | Yes | Yes | No |
| Edit / delete any entry and edit any photo caption | Yes | No | No |
| Create, edit / delete own or any album; add photos to albums | Yes | Yes (own albums) | No |
| Edit captions for photos they uploaded or entries they wrote | Yes | Yes | No |
| Create / edit / delete polls, timeline activities and announcements | Yes | No | No |
| Manage family accounts and sessions | Yes | No | No |

Attempting to edit another traveler's entry in the UI shows a friendly explanation and a link back to the journal; the API also rejects it with `403`.

## Folder structure

```
.
├── apps
│   ├── api                      NestJS API (@stj/api)
│   │   ├── demo-assets/         Seed photos (WebP)
│   │   ├── src
│   │   │   ├── account/         Self-account profile, PIN change and avatar endpoints (administrators)
│   │   │   ├── admin/           Admin account management controller/DTOs
│   │   │   ├── announcements/   Family announcements (admins write, all read)
│   │   │   ├── audit/           Audit log writer
│   │   │   ├── auth/            Login, refresh rotation, logout, /me
│   │   │   ├── comments/        Comment threads, replies, comment likes
│   │   │   ├── common/          Guards, decorators, domain constants, throttler, exception filter, logger
│   │   │   ├── config/          Zod environment validation
│   │   │   ├── database/        pg service, migration runner, admin/demo seed CLIs, migrations/
│   │   │   ├── gallery/         Gallery photos, captions, albums
│   │   │   ├── health/          GET /api/health (checks database)
│   │   │   ├── notifications/   Per-member notifications and unread counts
│   │   │   ├── polls/           Family polls and one-vote-per-member voting
│   │   │   ├── posts/           Feed, filters, stats, CRUD, cursor encoding
│   │   │   ├── reactions/       PUT/DELETE reaction, aggregated reaction state
│   │   │   ├── timeline/        Chronological trip activities
│   │   │   ├── uploads/         Image validation, pending uploads, storage drivers, signed URLs
│   │   │   ├── users/           PIN hashing, account queries and management rules
│   │   │   ├── app.module.ts
│   │   │   ├── bootstrap.ts     Helmet, CORS, cookies, validation, Swagger
│   │   │   └── main.ts
│   │   └── test/                Jest + Supertest end-to-end API specs against a real Postgres test DB
│   └── web                      React SPA (@stj/web)
│       ├── public/images/       Login hero image
│       └── src
│           ├── auth/            AuthProvider, session bootstrap, single-flight refresh
│           ├── components/      brand, layout (sidebar/mobile nav), feed, comments, family dialogs, ui primitives
│           ├── hooks/           Reaction mutation hook with optimistic updates
│           ├── lib/             API client, query client, journal metadata, image compression, upload helpers
│           ├── pages/           Login, Journal, Explore, Post editor, Gallery, Polls, Timeline, Notifications, Family, Account, Not found
│           └── test/            Vitest + Testing Library + MSW mock backend and app flow tests
├── scripts
│   ├── optimize-images.mjs      Regenerates optimized WebP demo/hero images with sharp
│   ├── visual-check.mjs         Optional headless Chrome screenshot sweep
│   └── e2e-browser-check.mjs    Optional headless Chrome flow against the real API
├── docker-compose.yml           Local Postgres (`db`, port 5432) and test Postgres (`db-test`, port 5433)
└── package.json                 Workspace scripts
```

## Data model

Migrations: `apps/api/src/database/migrations/001_initial_schema.sql`, `002_family_features.sql` and `003_user_profiles.sql`. All primary keys are UUIDs; timestamps are `timestamptz`.

| Table | Purpose and key fields |
| --- | --- |
| `users` | Family accounts: `full_name`, unique lowercase `username` (3–24 chars), `relationship`, `role` check, optional `avatar_id`, Argon2id `pin_hash`, `is_active`, failed-attempt/lockout fields, `last_login_at`, `session_version`, timestamps. |
| `user_avatars` | One private profile photograph per member: `user_id` (unique), `storage_path` (unique), `mime_type` (JPEG/PNG/WebP), `size_bytes` (≤ 8 MB), `created_at`. Files live in the same private bucket as journal photos under `avatars/<userId>/`. |
| `refresh_tokens` | Hashed refresh tokens with `family_id`, `session_version`, `expires_at`, `revoked_at`, `replaced_by_id`, optional truncated `user_agent`. Rotation and reuse detection rely on the `family_id` chain. |
| `posts` | `author_id` (restrict on user delete), `title` (2–120), `content` (1–5000), `category` check, `created_at`, `updated_at`. Indexed for feed, category, and author ordering `(created_at DESC, id DESC)`. |
| `post_images` | Photos attached to entries: `post_id` (nullable while pending, cascade on post delete), `uploaded_by`, unique `storage_path`, `mime_type`, `size_bytes`, `display_order`. |
| `reactions` | One row per `(user_id, post_id)`, `emoji` check (the six allowed emojis), timestamps. Unique constraint enforces one reaction per person per entry; changing a reaction updates the row. |
| `comments` | Threaded comments: `post_id` and `author_id` cascade on delete, optional `parent_id` constrained to the same entry, `body` (1–3000 chars), timestamps. Replies to a reply are flattened to the root comment by the API. Deleting a comment cascades to its replies. |
| `comment_likes` | One like per `(comment_id, user_id)`. |
| `announcements` | Family announcements: `author_id`, `title` (2–120), `body` (1–2000), `created_at`. |
| `notifications` | Per-member notices: `user_id`, nullable `actor_id`, `type` (`COMMENT_ON_POST`, `REPLY_TO_COMMENT`, `REACTION_ON_POST`, `ANNOUNCEMENT`), optional `post_id`/`comment_id`/`announcement_id`, `created_at`, `read_at`. A check constraint blocks self-notifications. |
| `gallery_albums`, `gallery_album_photos` | Private albums with a case-insensitive unique name, description, creator, timestamps; membership links photos to albums and cascades when either is removed. `post_images.caption` (≤300 chars) stores photo captions. |
| `polls`, `poll_options`, `poll_votes` | Poll question, description, optional `expires_at`, creator; 2–10 options per poll (unique labels per poll); votes enforce one vote per `(poll_id, user_id)` with a composite foreign key keeping an option on its own poll. |
| `trip_events` | Timeline activities: `title`, `description`, `location`, `starts_at`, creator, timestamps. |
| `audit_logs` | Security/administration events with actor, target, action, metadata without secrets, request ID, IP, user agent, timestamp. |

Database triggers maintain `updated_at` on `users`, `posts`, `comments`, `gallery_albums`, `polls` and `trip_events`. Deleting a user is restricted while they own entries or uploads; accounts are disabled instead. Deleting an entry cascades to images, reactions, comments and notifications; storage objects for those images are removed by the API. Migration `002` also enables RLS and revokes `anon`/`authenticated` access on the new tables.

## API reference

Base URL: `http://localhost:3001/api` in development. All routes except the public ones below require `Authorization: Bearer <accessToken>`. Interactive OpenAPI documentation is served at **`/api/docs`** outside production (enable explicitly with `SWAGGER_ENABLED=true`). Request bodies are validated strictly; unknown fields are rejected. Error responses are JSON with a message (and field-level details where applicable).

### Auth

| Method & path | Access | Description |
| --- | --- | --- |
| `POST /auth/login` | Public, 10/min/IP | Body `{ username, pin }`. Returns `{ accessToken, user }` and sets the `stj_refresh` HTTP-only cookie. |
| `POST /auth/refresh` | Public (cookie), 60/min/IP | Rotates the refresh cookie and returns a new `{ accessToken, user }`. Reuse of a rotated token revokes the family. |
| `POST /auth/logout` | Public (cookie) | Revokes the current refresh token and clears the cookie. |
| `GET /auth/me` | Authenticated | Returns `{ user }` for the current access token. |

`user` fields: `id`, `fullName`, `username`, `relationship`, `role`, `createdAt`, `avatarUrl` (signed URL or `null`).

### Account (all require `ADMIN`)

These routes always act on the signed-in administrator's own account. No user id is accepted.

| Method & path | Access | Description |
| --- | --- | --- |
| `GET /account` | `ADMIN` | Own account details with `role`, `isActive`, `createdAt`, `lastLoginAt`, `activeSessions` and `avatarUrl`. |
| `PATCH /account` | `ADMIN` | Update own `{ fullName?, username?, relationship? }`. Unknown fields, including `role`, `isActive`, `id` and `userId`, are rejected with `400`. Duplicate usernames return `409`. |
| `PUT /account/pin` | `ADMIN` | Body `{ currentPin, newPin }`. Confirms the current PIN, stores the new Argon2id hash, signs out every other session and returns a fresh `{ accessToken, user }` plus refresh cookie for this device. |
| `POST /account/avatar` | `ADMIN` | `multipart/form-data` field `file`. Validates JPEG/PNG/WebP magic bytes and max 8 MB, stores the file privately and returns the updated account. |
| `DELETE /account/avatar` | `ADMIN` | Removes the profile photograph and returns the updated account. |
| `GET /avatars/local/:id` | Public with signature | **Local driver only.** Serves a profile photograph when `expires` and `signature` are valid. |

### Posts

| Method & path | Access | Description |
| --- | --- | --- |
| `GET /posts` | Any signed-in role | Feed newest first. Query: `category`, `authorId`, `from`/`to` (ISO 8601 instants), `cursor`, `limit` (1–20, default 8). Returns `{ items, nextCursor }`. |
| `GET /posts/filters` | Any signed-in role | `{ authors }` who have published entries, with post counts, for filtering. |
| `GET /posts/stats` | Any signed-in role | Totals (`totalPosts`, `totalPhotos`, `storytellers`), per-subject counts, and storytellers for Explore. |
| `GET /posts/:id` | Any signed-in role | One entry with author, photos (signed URLs), and reaction state. |
| `POST /posts` | `ADMIN`, `TRAVELER` | Body `{ title, content, category, imageIds? }`. `imageIds` are pending upload IDs in display order (max 6). Author is taken from the session. |
| `PATCH /posts/:id` | Author or `ADMIN` | Partial `{ title?, content?, category?, imageIds? }`. `imageIds`, when present, is the complete ordered list (existing IDs kept, pending IDs attached, omitted existing photos removed). |
| `DELETE /posts/:id` | Author or `ADMIN` | Removes the entry, its reactions and photos, and stored files. Returns `204`. |

Post fields: `id`, `title`, `content`, `category`, `createdAt`, `updatedAt`, author `{ id, fullName, relationship, role, avatarUrl }`, `images: [{ id, url, caption }]`, `reactions: { summary: [{ emoji, count }], mine }`, and `commentCount`.

### Comments

| Method & path | Access | Description |
| --- | --- | --- |
| `GET /posts/:postId/comments` | Any signed-in role | Oldest-first top-level comments with replies and the viewer's like state. Query: `limit` (1–50, default 20), `cursor`. Returns `{ items, nextCursor }`. |
| `POST /posts/:postId/comments` | Any signed-in role | Body `{ body, parentId? }`. Replying to a reply attaches to its root comment. Parent must belong to the same entry. |
| `PATCH /comments/:id` | Comment author | Body `{ body }`. Admins cannot edit other members' comments. |
| `DELETE /comments/:id` | Author or `ADMIN` | Removes the comment and its replies. Returns `{ postId, commentCount }`. |
| `PUT /comments/:id/like` | Any signed-in role | Adds the viewer's like (repeat is idempotent). Returns `{ likeCount, likedByMe }`. |
| `DELETE /comments/:id/like` | Any signed-in role | Removes the viewer's like. Returns `{ likeCount, likedByMe }`. |

### Notifications

| Method & path | Access | Description |
| --- | --- | --- |
| `GET /notifications` | Signed-in member | Own notifications, newest first, with `unreadCount`. Query: `limit` (1–50, default 20), `cursor`. |
| `GET /notifications/unread-count` | Signed-in member | `{ unreadCount }`. |
| `PATCH /notifications/:id/read` | Owner | Marks one notice read. Returns `{ unreadCount }`; other members' notices return `404`. |
| `POST /notifications/read-all` | Signed-in member | Marks all own notices read. Returns `{ unreadCount: 0 }`. |

### Announcements

| Method & path | Access | Description |
| --- | --- | --- |
| `GET /announcements` | Any signed-in role | Newest first. Query: `limit` (1–30, default 10), `cursor`. |
| `POST /announcements` | `ADMIN` | Body `{ title, body }`. Notifies every active member except the author. |
| `DELETE /announcements/:id` | `ADMIN` | Removes the announcement and its notifications. Returns `204`. |

### Gallery

| Method & path | Access | Description |
| --- | --- | --- |
| `GET /gallery/photos` | Any signed-in role | Photos attached to entries, newest first. Query: `uploaderId`, `albumId`, `from`, `to`, `limit` (1–24, default 12), `cursor`. Returns `{ items, nextCursor }`. |
| `GET /gallery/uploaders` | Any signed-in role | `{ uploaders }` with photo counts. |
| `GET /gallery/albums` | Any signed-in role | `{ albums }` with photo counts and cover photos. |
| `POST /gallery/albums` | `ADMIN`, `TRAVELER` | Body `{ name, description? }`. Duplicate names return `409`. |
| `PATCH /gallery/albums/:id` | Creator or `ADMIN` | Update `name` and/or `description`. |
| `DELETE /gallery/albums/:id` | Creator or `ADMIN` | Deletes the album; photos stay in the journal. Returns `204`. |
| `PUT /gallery/albums/:id/photos/:imageId` | Creator or `ADMIN` | Adds an attached photo to the album (idempotent). Returns `204`. |
| `DELETE /gallery/albums/:id/photos/:imageId` | Creator or `ADMIN` | Removes a photo from the album. Returns `204`. |
| `PATCH /gallery/photos/:imageId` | Uploader, entry author or `ADMIN` | Body `{ caption }` (≤300 chars; empty clears). |

### Polls

| Method & path | Access | Description |
| --- | --- | --- |
| `GET /polls` | Any signed-in role | Newest first with live results and the viewer's vote. Query: `limit` (1–20, default 10), `cursor`. |
| `GET /polls/:id` | Any signed-in role | One poll. |
| `POST /polls` | `ADMIN` | Body `{ question, description?, options (2–10), expiresAt? }`. `expiresAt` must be in the future. |
| `PATCH /polls/:id` | `ADMIN` | Update `question`, `description` and/or `expiresAt` (`null` keeps it open). |
| `DELETE /polls/:id` | `ADMIN` | Deletes the poll and its votes. Returns `204`. |
| `POST /polls/:id/vote` | Any signed-in role | Body `{ optionId }`. One vote per member; repeat votes return `409`, closed polls `400`. Returns the updated poll. |

### Timeline

| Method & path | Access | Description |
| --- | --- | --- |
| `GET /timeline` | Any signed-in role | Chronological (oldest first). Query: `from`, `to` (ISO 8601), `limit` (1–50, default 20), `cursor`. |
| `POST /timeline` | `ADMIN` | Body `{ title, description, location, startsAt }`. |
| `PATCH /timeline/:id` | `ADMIN` | Update any of `title`, `description`, `location`, `startsAt`. |
| `DELETE /timeline/:id` | `ADMIN` | Returns `204`. |

### Reactions

| Method & path | Access | Description |
| --- | --- | --- |
| `PUT /posts/:postId/reaction` | Any signed-in role | Body `{ emoji }` from ❤️ 😂 😍 👍 🎉 🥰. Adds or replaces your reaction. Returns the new reaction state. |
| `DELETE /posts/:postId/reaction` | Any signed-in role | Removes your reaction. Returns the new reaction state. |

### Uploads

| Method & path | Access | Description |
| --- | --- | --- |
| `POST /uploads/images` | `ADMIN`, `TRAVELER` | `multipart/form-data` with field `file`. Validates magic bytes for JPEG, PNG or WebP and max 8 MB. Stores the object privately and creates a pending `post_images` row. Returns `{ id, url }`. |
| `DELETE /uploads/images/:id` | Uploader | Deletes your own pending upload that is not attached to an entry yet. Returns `204`. |
| `GET /uploads/local/:id` | Public with signature | **Local driver only.** Serves the photo when `expires` and `signature` are valid; otherwise `404`. |

### Admin (all require `ADMIN`)

| Method & path | Description |
| --- | --- |
| `GET /admin/users` | List accounts with `role`, `isActive`, `activeSessions`, `lastLoginAt`, timestamps. |
| `POST /admin/users` | Create account: `{ fullName, username, relationship, role, pin }`. PIN is stored hashed and never returned. |
| `PATCH /admin/users/:id` | Update `{ fullName?, username?, relationship?, role? }`. Role changes revoke the account's sessions. |
| `POST /admin/users/:id/reset-pin` | Body `{ pin }`. Sets a new PIN and revokes all sessions for the account. |
| `POST /admin/users/:id/disable` | Disable the account and invalidate all of its sessions immediately. Self-disable is rejected. |
| `POST /admin/users/:id/reactivate` | Re-enable a disabled account. |
| `POST /admin/users/:id/revoke-sessions` | Sign the account out on all devices and bump its session version. |

### Health

| Method & path | Access | Description |
| --- | --- | --- |
| `GET /health` | Public | `{ status, database, timestamp }`. Returns `503` when the database check fails. |

## Security model

- Admin-managed accounts only; login returns the same generic message for unknown usernames and wrong PINs (dummy hash verification avoids timing differences).
- Argon2id PIN hashes; PIN is never logged or returned by the API after creation/handoff. The admin UI displays a newly set PIN once for private handoff.
- Short-lived access JWT; refresh cookie HTTP-only, path-restricted, rotated on every refresh, hashed in the database, with reuse detection that revokes the session family.
- Server-side role and ownership checks on every write route; family viewers cannot create posts or uploads even if they call the API directly.
- Global auth guard with explicit `@Public()` routes; strict DTO validation with whitelist and rejection of unknown fields.
- Helmet security headers, CORS allow-list with credentials, per-IP throttling and login lockouts, request IDs and JSON structured logs.
- Image type checking by file signature (not just the client MIME type or extension) and size limits; private storage and signed URLs with short TTLs.
- Audit log records logins, failures, lockouts, account changes, session revocations, and journal writes without storing secrets. Login and refresh cookies are cleared on failure.
- Request bodies are size-limited by the API's JSON parser; photo uploads are limited to 8 MB and one file per request.

## Tests and verification

### Commands

```bash
npm run test:api     # starts Docker db-test (:5433), runs 47 Jest/Supertest tests
npm run test:web     # runs 10 Vitest/Testing Library tests
npm test             # both suites
npm run typecheck -w @stj/api
npm run typecheck -w @stj/web
npm run build        # compile API + production build of the SPA
```

The API suite runs against a real PostgreSQL 16 database in Docker (`apps/api/test/helpers.ts` applies migrations and truncates tables between tests) with `STORAGE_DRIVER=local`. The web suite uses Vitest + jsdom + Testing Library with an in-process MSW backend that models the same API contract, including auth roles and ownership, uploads via XHR, and admin actions.

### Last observed results (local verification)

| Check | Result |
| --- | --- |
| API tests (`npm run test:api`) | **47 passed / 47** across `auth.e2e-spec.ts`, `accounts.e2e-spec.ts`, `account.e2e-spec.ts`, `journal.e2e-spec.ts`, `features.e2e-spec.ts` |
| Web tests (`npm run test:web`) | **10 passed / 10** (`app.test.tsx`) |
| API typecheck and build | Passed |
| Web typecheck and production build | Passed |
| Browser flow against real API (`scripts/e2e-browser-check.mjs`, headless Chrome) | Passed: sign in as traveler → publish entry with two photos → photos load via signed local URL → react → edit title → open/close photo lightbox → delete with confirmation → admin family page lists accounts. No console errors or failed API calls. |
| Visual sweep (`scripts/visual-check.mjs`, headless Chrome, desktop 1440 px and mobile 390 px) | Screenshots reviewed for login, journal feed, Explore, editor, Account, Family page, Add member dialog, mobile feed and mobile filters. No horizontal overflow or page errors. |

What each suite covers:

- **API — auth:** login success/failure, generic errors, lockout escalation, rate limiting, refresh rotation, refresh-token reuse revocation, logout, disabled accounts, session revocation after PIN reset/role change, `/me`, audit records without secrets.
- **API — accounts:** admin-only access to account management, creating accounts, username/PIN validation, duplicate usernames, PIN reset and handoff behavior, disabling/reactivating accounts, self-protection rules, session counts.
- **API — self-account:** admin edits own profile and username; privileged fields (`role`, `isActive`, `is_active`, `id`, `userId`) are rejected and leave the role/status unchanged; no self-delete route; non-admins get `403`; PIN change checks the current PIN, rehashes with Argon2id, keeps this device signed in and signs out other sessions; avatar upload validates bytes, serves through a signed URL, replaces and removes the old file.
- **API — journal:** role permissions (viewer cannot create/edit/delete/upload, demoted traveler loses write access), author is taken from session, author/admin edit and delete rules, filters, cursor pagination, stats, reactions one-per-user and change/remove, upload validation (type/size/real bytes), attaching pending uploads, private signed URL access, cleanup on delete.
- **API — family features:** comments, replies, ownership and moderation rules, comment likes; notification creation, privacy, read state and announcements; gallery filters, albums, captions and ownership; poll creation, validation, one vote per member, expiry and pagination; timeline ordering, admin-only management and filters; disabled accounts blocked from every new action.
- **Web:** login screen and error state; role-based navigation for traveler, viewer, and admin; reaction add/change/remove with optimistic updates; publish entry with client-side compression and upload; edit own entry with prefilled form; blocked editing of another traveler's entry; admin create account + one-time PIN handoff + disable confirmation; admin edits own profile and photo, changes own PIN with confirmation, and has no role/status controls; travelers see a read-only account page. The comments, gallery, polls, timeline and notifications pages were added and pass typecheck and production build, but have no dedicated web tests yet and were not reviewed in a browser.

### What was not verified

- **Live Supabase integration** (database and Storage bucket with signed URLs) was not exercised because no Supabase project credentials were available. All automated and manual verification used PostgreSQL in Docker and the local storage driver. The Supabase code path compiles and follows the documented REST API, but should be smoke-tested after you connect a real project.
- **Real deployment** (hosting, HTTPS, proxy headers, cookie behavior across domains) was not performed. See the deployment notes below for the required settings.
- **Other browsers/devices.** Visual checks ran in headless Chrome (desktop and mobile viewport emulation), not on physical phones, Safari, or Firefox.
- **Load/performance testing.** No load or soak tests were run.

## Local setup

Prerequisites: Node.js 22 or newer (verified on Node 24.18), npm, and Docker Desktop (or another PostgreSQL 16 instance). `sharp` is used only by the image optimization script and browser-check dependency `playwright-core` is optional for the app itself.

```bash
npm install

# Environment files
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env
```

For local, offline-friendly development set at least these values in `apps/api/.env`:

```dotenv
NODE_ENV=development
PORT=3001
DATABASE_URL=postgresql://stj:stj_local_password@localhost:5432/stj
DATABASE_SSL=false
CORS_ORIGINS=http://localhost:5173
JWT_ACCESS_SECRET=<output of: openssl rand -base64 48>
STORAGE_DRIVER=local
LOCAL_STORAGE_DIR=./var/uploads
PUBLIC_API_URL=http://localhost:3001/api
ADMIN_FULL_NAME=Sunday Admin
ADMIN_USERNAME=admin
ADMIN_RELATIONSHIP=Trip organizer
ADMIN_PIN=<choose a local admin PIN, 4-12 digits>
```

`apps/web/.env` can stay as `VITE_API_BASE_URL=/api`; the Vite dev server proxies `/api` to `http://localhost:3001` (override with `VITE_API_PROXY_TARGET`).

Start the database, migrate, create the first administrator (or load demo data), then run both apps:

```bash
npm run db:up
npm run db:migrate
npm run seed:admin        # first administrator from ADMIN_* variables; safe to rerun, refuses if users exist
npm run dev               # API on http://localhost:3001, web on http://localhost:5173
```

Open http://localhost:5173 and sign in. Swagger UI is at http://localhost:3001/api/docs.

### Demo data

For a populated local journal with photos instead of an empty database:

```bash
npm run seed:demo
```

This refuses to run when `NODE_ENV=production` and requires an empty journal. To replace existing local development data with the demo set, run `DEMO_RESET=true npm run seed:demo` (it truncates users, tokens, posts, images, reactions, and audit logs — local development only). The demo seed includes these accounts:

| Role | Name | Username | PIN |
| --- | --- | --- | --- |
| Admin | Sunday Admin | `admin` | `246810` |
| Traveler | Maya Sunday | `maya` | `135790` |
| Traveler | Liam Sunday | `liam` | `778899` |
| Family viewer | Grandma Ruth | `grandma` | `482913` |
| Family viewer | Grandpa Joe | `grandpa` | `564738` |

These PINs are demo values for local use only. Never reuse them for a real journal.

### Test database

`npm run db:test:up` starts PostgreSQL 16 on port 5433 (`stj_test` database, tmpfs storage) used by the API tests. `npm run test:api` starts it automatically. The API test env is in `apps/api/test/setup-env.ts`.

## Environment variables

### API (`apps/api/.env`)

| Variable | Default / example | Notes |
| --- | --- | --- |
| `NODE_ENV` | `development` | `production` enables secure cookies by default and disables Swagger unless overridden. |
| `PORT` | `3001` | API listen port. |
| `DATABASE_URL` | local Postgres URL | For Supabase use the session pooler or direct connection string. |
| `DATABASE_SSL` | `false` | Set `true` for Supabase or other TLS-required databases. |
| `DATABASE_POOL_MAX` | `10` | Connections kept per API process. Use `3`–`5` on serverless hosts such as Vercel. |
| `JWT_ACCESS_SECRET` | — | Required, at least 32 characters. Also keys local upload URL signatures. Rotating it signs everyone out and invalidates outstanding local photo links. |
| `JWT_ACCESS_TTL_SECONDS` | `600` | 60–86400. |
| `REFRESH_TOKEN_TTL_DAYS` | `14` | 1–90. |
| `CORS_ORIGINS` | `http://localhost:5173` | Comma-separated browser origins allowed to call the API with credentials. |
| `COOKIE_SECURE` | auto | `true`/`false`; defaults to `true` in production. |
| `COOKIE_SAMESITE` | `lax` | `lax`, `strict`, or `none`. `none` requires a secure cookie. |
| `TRUST_PROXY` | `false` | Number of trusted proxy hops (or `true` = 1) so rate limits see the real client IP behind a proxy/load balancer. |
| `GLOBAL_RATE_LIMIT` | `300` | Requests per minute per IP across the API, outside stricter login/refresh limits. |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn`, `error`, `silent`. |
| `STORAGE_DRIVER` | `supabase` | `supabase` for production; `local` for offline development and tests. |
| `SUPABASE_URL` | — | Required with the Supabase driver. |
| `SUPABASE_SERVICE_ROLE_KEY` | — | Required with the Supabase driver. Server-side only — never expose it to the browser. |
| `STORAGE_BUCKET` | `journal-media` | Private bucket name. |
| `MEDIA_SIGNED_URL_TTL_SECONDS` | `3600` | Lifetime of signed photo URLs (60–86400). |
| `LOCAL_STORAGE_DIR` | `./var/uploads` | Local driver directory, relative to `apps/api` when started there. |
| `PUBLIC_API_URL` | `http://localhost:3001/api` | Base URL embedded in signed local photo URLs. Use the public HTTPS API URL in a deployed local-driver setup. |
| `SWAGGER_ENABLED` | auto (`false` in production) | Set `true` to publish Swagger in production, or `false` to hide it elsewhere. |
| `ADMIN_FULL_NAME`, `ADMIN_USERNAME`, `ADMIN_RELATIONSHIP`, `ADMIN_PIN` | example values | Used only by `seed:admin`. |

Validation runs at boot; missing or inconsistent values stop startup with a clear list of problems.

### Web (`apps/web/.env`)

| Variable | Default | Notes |
| --- | --- | --- |
| `VITE_API_BASE_URL` | `/api` | Base URL of the API as seen by the browser. Build-time. |
| `VITE_API_PROXY_TARGET` | `http://localhost:3001` | Development proxy target only. |

## Deployment

Recommended production shape: Supabase for PostgreSQL and private Storage, the NestJS API on any Node host (Render, Railway, Fly.io, a VPS, or a container), and the built SPA on a static host/CDN (Vercel, Netlify, Cloudflare Pages, or the same server).

### 1. Database and storage (Supabase)

1. Create a Supabase project. Retrieve the Postgres connection string (session pooler or direct; include SSL requirements) and the project URL and **service role** key. Keep the service role key on the API server only.
2. Set the API environment for production:

   ```dotenv
   NODE_ENV=production
   DATABASE_URL=postgresql://...            # Supabase Postgres URL
   DATABASE_SSL=true
   STORAGE_DRIVER=supabase
   SUPABASE_URL=https://<project>.supabase.co
   SUPABASE_SERVICE_ROLE_KEY=<server-only key>
   STORAGE_BUCKET=journal-media
   JWT_ACCESS_SECRET=<strong random secret, 48+ bytes>
   CORS_ORIGINS=https://journal.example.com
   TRUST_PROXY=1
   ```

3. Run the migration and create the first administrator:

   ```bash
   npm run migrate:prod -w @stj/api
   npm run seed:admin:prod -w @stj/api
   ```

   The initial migration enables RLS and revokes `anon`/`authenticated` table access, and creates the private `journal-media` bucket when Supabase's `storage` schema is present. If your database role cannot write to `storage.buckets`, create the bucket manually as **private** with that name before uploading. If you set a different `STORAGE_BUCKET`, create that bucket manually as private; the migration always prepares the default name `journal-media`.

### 2. API service

On Vercel, use the separate project settings described in [Vercel: two projects](#vercel-two-projects-from-this-repository).
On a long-lived Node host, build from the repository root (`npm ci && npm run build`) and run `npm run start -w @stj/api` (the compiled entry is `apps/api/dist/main.js`). Serve it over HTTPS behind one reverse proxy/load balancer and set `TRUST_PROXY` so client IPs are correct. Set the health check to `GET /api/health`. Keep `NODE_ENV=production`; do not run the demo seed. Swagger stays off unless you set `SWAGGER_ENABLED=true`.

Authentication cookies cross-site rules matter:

- Prefer putting the web app and API on the **same site** (for example `https://journal.example.com` and `https://api.journal.example.com`). Then the default `COOKIE_SAMESITE=lax`, `COOKIE_SECURE=true` refresh cookie works with credentialed API requests, and `CORS_ORIGINS` lists the web origin.
- If the web app and API are on completely different sites, set `COOKIE_SAMESITE=none` with `COOKIE_SECURE=true` (the config validator enforces the pairing) and make sure the browser allows third-party cookies for your domain. Same-site subdomains are simpler and more reliable.

### 3. Web app

Set `VITE_API_BASE_URL` to the public API base (for example `https://api.example.com/api`) at build time. Then run `npm run build -w @stj/web` and publish `apps/web/dist` as a static SPA with a rewrite of unknown paths to `/index.html` (client-side routes such as `/journal/:id/edit` need this). If the SPA and API share an origin through a reverse proxy, `VITE_API_BASE_URL=/api` works and CORS is not needed.

### Vercel: two projects from this repository

Each app is its own Vercel project. Both projects use the single lockfile at the repository root. The install commands in the app `vercel.json` files install only that app, so npm never runs a second install from the workspace root.

Backend project (NestJS API):

| Setting | Value |
| --- | --- |
| Root Directory | `apps/api` |
| Framework Preset | `NestJS` (declared in `apps/api/vercel.json`) |
| Install Command | `npm ci --workspace=@stj/api` |
| Build Command | leave the default; Vercel builds `src/main.ts` as one function |
| Output Directory | leave the default |
| Node.js Version | `22.x` (from `engines` in the root `package.json`) |

Backend environment variables: all of [API (`apps/api/.env`)](#api-appsapienv) with `NODE_ENV=production`, `DATABASE_SSL=true`, `TRUST_PROXY=1`, `DATABASE_POOL_MAX=3`, `CORS_ORIGINS` set to the exact web origin, and `STORAGE_DRIVER=supabase`. Keep `SUPABASE_SERVICE_ROLE_KEY` here only. Swagger stays off unless you set `SWAGGER_ENABLED=true`.

Frontend project (React + Vite):

| Setting | Value |
| --- | --- |
| Root Directory | `apps/web` |
| Framework Preset | `Vite` |
| Install Command | `npm ci --workspace=@stj/web` |
| Build Command | `npm run build --workspace=@stj/web` |
| Output Directory | `dist` |

Frontend environment variable: `VITE_API_BASE_URL=https://<backend-project>.vercel.app/api` (build-time, no trailing slash). Client-side routes fall back to `index.html` through the rewrite in `apps/web/vercel.json`.

Vercel notes:

- The app `vercel.json` files set these values. If an earlier attempt left an Install Command or Output Directory in the project dashboard, clear it so the two settings do not disagree.
- Run `npm run migrate:prod -w @stj/api` and `npm run seed:admin:prod -w @stj/api` from your machine against the Supabase database, with `apps/api/.env` pointing at production. Never run the demo seed against a real journal.
- Two `*.vercel.app` hosts are different sites, so the refresh cookie needs `COOKIE_SAMESITE=none`. The config validator also requires a secure cookie, which production gives you by default. For a simpler setup, put both apps under one site with custom domains (for example `journal.example.com` and `api.journal.example.com`) and keep `COOKIE_SAMESITE=lax`.
- Vercel Functions accept request bodies up to 4.5 MB. The API allows photos up to 8 MB, so larger uploads fail on Vercel and work on a long-lived host. Keep photos under 4.5 MB, or raise the limit only if you move uploads off the function.

### Production checklist

- [ ] Replace all example secrets; generate `JWT_ACCESS_SECRET` with a CSPRNG.
- [ ] Create the admin with a private PIN and share it out-of-band; never run demo credentials in production.
- [ ] Confirm the Supabase storage bucket is private and only the API holds the service role key.
- [ ] Set `CORS_ORIGINS` to exact web origin(s); no wildcard is possible with credentials.
- [ ] Set `TRUST_PROXY` correctly so login rate limits and audit IPs are accurate.
- [ ] Use HTTPS end to end (`COOKIE_SECURE=true` is automatic in production).
- [ ] Enable database backups/PITR in Supabase and monitor `/api/health`.
- [ ] Keep `STORAGE_DRIVER=supabase`; the local driver writes to disk and is intended for development/tests only.
- [ ] Set up log collection for the JSON API logs and audit_logs table review.

## Optional browser checks

Two development scripts use the system Chrome through `playwright-core` (installed as a root devDependency). With `npm run dev` running and the demo data seeded:

```bash
node scripts/visual-check.mjs       # writes screenshots to var/screenshots/ and checks overflow/errors at desktop + mobile sizes
node scripts/e2e-browser-check.mjs  # real API flow: login, publish with 2 photos, react, edit, lightbox, delete, admin page
```

Set `CHROME_PATH` if Chrome is installed elsewhere. The visual script expects the demo entries; the e2e script signs in as `maya` and cleans up the entry it creates. Both are optional and not part of `npm test`.
