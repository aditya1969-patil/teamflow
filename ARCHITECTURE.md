# TeamFlow — Architecture

TeamFlow is a multi-tenant team project management SaaS: npm-workspaces monorepo (`apps/web`, `apps/api`, `packages/shared`), TypeScript full-stack, Node 24, React 19 + Vite SPA, Express 5 layered API, MongoDB/Mongoose, Socket.io real-time, in-process background jobs.

This document records **why** each major choice was made — options considered, why the chosen option suits TeamFlow, and the trade-off / when the alternative wins. Interviewers probe decisions, not just code; this file is the reasoning you can defend.

---

## System diagram

```mermaid
flowchart LR
    subgraph Client["Browser"]
        WEB["React 19 SPA (Vite)<br/>Redux Toolkit + RTK Query<br/>Tailwind CSS 4 + shadcn/Radix, dnd-kit, Recharts 3"]
    end

    subgraph API["API — Express 5 (Node 24)"]
        REST["REST routes → controllers<br/>→ services → models"]
        SOCK["Socket.io server<br/>(rooms per workspace/project)"]
        JOBS["In-process jobs<br/>email · reminders · notifications"]
    end

    subgraph Data["Data & services"]
        MONGO[("MongoDB<br/>shared DB, workspaceId on every doc")]
        MAIL["EmailJS<br/>(fallback: console)"]
        FILES["Cloudinary<br/>(fallback: local disk)"]
    end

    WEB -- "HTTPS REST (Bearer access token)" --> REST
    WEB -- "WebSocket (Socket.io)" --> SOCK
    REST --> MONGO
    SOCK --> MONGO
    REST -- "enqueue" --> JOBS
    JOBS --> MAIL
    REST --> FILES
```

ASCII fallback (same picture, for terminals):

```text
Browser (React SPA)
   │  REST + Bearer token          │  Socket.io (rooms)
   ▼                               ▼
┌──────────────────────────────────────────────┐
│  Express 5 API: routes → controllers →       │
│  services → models · Socket.io · jobs        │
└───────┬──────────────┬──────────────┬────────┘
        ▼              ▼
     MongoDB        EmailJS / Cloudinary
   (workspaceId   (fallbacks: console
    on every doc)  mail / local disk)
```

---

## Decision matrix

Every major choice, with the alternatives honestly weighed. "When alternative wins" is the part interviewers respect most — it shows the choice was deliberate, not default.

| # | Decision | Options considered | Chosen | Why suitable for TeamFlow | Trade-off / when alternative wins |
|---|---|---|---|---|---|
| 1 | Package manager / workspaces | npm workspaces, Yarn (classic/Berry), pnpm | **npm workspaces** | **Zero extra tooling**: npm ships with Node, so a fresh Windows/macOS/Linux clone needs no Corepack or global package-manager install — the single biggest source of first-run friction in practice. **Universal familiarity**: every MERN job/team already knows `npm install`, `npm ci`, and `package-lock.json`; CI (setup-node cache) supports it natively. **Workspace linking** resolves `@teamflow/shared` to the local package, and root scripts enforce build order (shared builds before api/web). | pnpm is technically stricter: its non-flat `node_modules` prevents phantom dependencies that npm hoisting can hide, and its content-addressable store saves disk/time on large monorepos. Mitigations here: explicit dependencies in every `package.json`, committed lockfile + `npm ci` in CI, and TypeScript project references catching undeclared imports at typecheck time. For a 3-package portfolio monorepo, npm's setup reliability outweighs pnpm's strictness; revisit pnpm if the repo grows to many packages/teams. |
| 2 | Language | JavaScript, TypeScript | **TypeScript everywhere** (web, api, shared) | One type system across the stack; `@teamflow/shared` exports Zod schemas + inferred types consumed by both sides, so an API contract change breaks the build instead of breaking at runtime. Refactoring a 3-package codebase without types is guesswork. | JS is faster to start and has no build step. TS wins as soon as the codebase has multiple packages and long-lived contracts — which TeamFlow does from day one. (Earlier JS-first, load-reduced draft was rejected for exactly this reason.) |
| 3 | Repo structure | Monorepo, separate repos (web/api/shared) | **Monorepo** (npm workspaces) | Shared schemas/types change atomically with both consumers in one commit/PR; one CI pipeline; one clone for a learner. Separate repos force versioning/publishing the shared package for every tweak. | Separate repos win with independent teams, independent deploy cadences, or strict access control per repo. None apply at TeamFlow's scale. |
| 4 | Frontend framework | Vite SPA, Next.js (SSR/SSG) | **Vite SPA** | TeamFlow is an app behind login — no SEO pages that matter, no public content rendering. Vite gives faster dev/build and a simpler mental model (pure client app + REST API). Next.js SSR would add a second server runtime and complicate the refresh-cookie/CORS story. | Next.js wins for public/marketing/SEO-heavy products, or when you want one deployable full-stack app. If TeamFlow grew a public landing/blog with SEO needs, Next.js (or a separate static site) would earn its place. |
| 5 | State & data fetching | Redux Toolkit + RTK Query; Zustand + TanStack Query; Context only | **Redux Toolkit + RTK Query** | Board state is genuinely complex: normalized entities, optimistic drag-and-drop with rollback, socket events patching cache. RTK Query gives caching, invalidation tags, and `updateQueryData` patching in one system with the store — one mental model. DevTools time-travel helps debug board bugs. | Zustand + TanStack Query is lighter, less boilerplate, and many teams prefer it; for simpler apps it's arguably better. Context-only collapses under board-scale state. RTK wins here because socket-patched optimistic board state is the core of the product, and RTK Query's cache patching is built for it. |
| 6 | UI system | Tailwind + shadcn/Radix; MUI; Ant Design | **Tailwind + shadcn/ui (Radix)** | shadcn components are *copied into the repo* — owned, editable, no black-box dependency or version lock-in. Radix primitives give accessibility (focus trap, keyboard nav) for free. Tailwind tokens make light/dark mode systematic. Looks like a bespoke SaaS, not a default-themed admin. | MUI/AntD win when you need a huge component catalog *today* (complex tables, date pickers) and accept their visual identity + bundle cost + override fights. TeamFlow's UI is custom (board, slide-overs) — owning components wins. |
| 7 | Forms | React Hook Form + Zod; Formik + Yup; hand-rolled | **React Hook Form + Zod** | RHF's uncontrolled inputs re-render far less (matters in task forms with many fields). Zod schemas live in `@teamflow/shared` and validate **both** the form and the API request — one definition, two enforcements. Type inference (`z.infer`) keeps form values typed end-to-end. | Formik is familiar and fine for small forms; Yup is capable. Hand-rolled wins only for trivial forms. RHF+Zod wins on performance + shared-schema reuse. |
| 8 | Drag & drop | dnd-kit; react-beautiful-dnd; native HTML5 DnD | **dnd-kit** | Actively maintained, modular sensors (pointer/keyboard/touch), accessible by design (keyboard drag + announcements), works with virtualization-friendly patterns. `react-beautiful-dnd` is **deprecated/unmaintained** (Atlassian archived it; community fork `@hello-pangea/dnd` exists but trails dnd-kit). Native HTML5 DnD has poor touch support and clunky drag images. | `@hello-pangea/dnd` wins if migrating an existing rbd codebase. For a new board in 2026, dnd-kit is the defensible default. TeamFlow's task drawer Status control ensures drag is never the only path. |
| 9 | Backend framework | Express 5 (layered); NestJS; Fastify | **Express 5, layered** (routes → controllers → services → models) | MERN-stack familiarity + the largest middleware ecosystem. Layering gives the testability/structure NestJS promises without its decorator/DI ceremony and learning curve. Express 5 brings modern async error handling. For a learner proving architecture skill, explicit layers show the thinking directly. | NestJS wins in large teams wanting enforced structure, DI, and modules out of the box. Fastify wins on raw throughput + schema-first serialization. TeamFlow's bottleneck is product logic, not framework throughput. |
| 10 | ODM / data layer | Mongoose; Prisma (Mongo connector); native driver | **Mongoose** | Schemas, validation, middleware (e.g. cascade soft-deletes), population, and index management in one mature tool. Document model fits tasks/subtasks/comments. TeamFlow is Mongo-native by design (MERN), and Mongoose is the ecosystem standard interviewers expect. | Prisma wins for SQL databases and type-safe relational queries; its Mongo support is younger and relation handling is awkward. Native driver wins for maximum control/performance-critical paths — overkill here. |
| 11 | Multi-tenancy model | Shared DB + `workspaceId` discriminator; DB-per-tenant; schema-per-tenant (SQL) | **Shared DB, `workspaceId` on every tenant-owned document** | One database to operate, back up, and migrate; tenant isolation enforced in the service/repository layer (every query scoped by `workspaceId` from the authenticated membership, never from client input). Right cost/complexity for thousands of small workspaces. | DB-per-tenant wins for enterprise isolation/compliance (data residency, per-tenant backup/restore, noisy-neighbor isolation) — at real operational cost. Shared-DB is the industry default for SMB SaaS (Slack/Notion-style) and the right v1 call. |
| 12 | Auth | Custom JWT rotation; Clerk/Auth0 (hosted); server sessions (cookie + DB store) | **Custom JWT: 15-min access + rotating refresh in `httpOnly` cookie, reuse detection** | Demonstrates the full mechanics (rotation, token families, reuse → revoke family) that interviews probe; no per-MAU vendor cost or lock-in; works identically local/prod. Stateless access tokens keep API instances horizontally scalable without session-store lookups per request. | Clerk/Auth0 win on time-to-market, social login, MFA, and compliance out of the box — for a funded product they'd be tempting. Sessions win when instant server-side revocation matters more than statelessness. Custom JWT is the right *portfolio* choice and a legitimate production pattern when implemented carefully. |
| 13 | Real-time | Socket.io; raw `ws`; SSE | **Socket.io** | Rooms (per workspace/project), automatic reconnection with backoff, transport fallback, and presence — all things you'd otherwise hand-build on `ws`. Auth handshake integrates with the JWT flow. | Raw `ws` wins for minimal overhead and full protocol control. SSE wins for one-way server→client streams (simpler, HTTP-native). TeamFlow needs bidirectional rooms + presence-style events, so Socket.io earns its weight. |
| 14 | Background jobs | External queue service; cron-only; in-process runner + timers | **In-process job runner with one retry + hourly timers** | Emails, due-soon reminders, and notification fan-out must not block requests, but at this scale they do not need a separate queue service to install, pay for, or keep alive. Jobs run asynchronously in the API process behind one `enqueue(name, payload)` API; recurring sweeps run on an hourly timer plus once shortly after startup. | An external queue wins once jobs must survive restarts, run on separate workers, or fan out across many API instances — the single `enqueue` API is the seam where that swap would happen. |
| 15 | File storage | Cloudinary; AWS S3 (+ CDN); local disk only | **Cloudinary behind a storage driver; local-disk fallback** | Cloudinary gives image transforms (avatar thumbnails) + CDN delivery + signed uploads with a generous free tier — less plumbing than S3 + CloudFront + presigned URLs + image pipeline. The **driver abstraction** (`storage.upload()` → Cloudinary or disk) means swapping to S3 later touches one file. | S3 wins at scale/cost and for non-image files at volume; it's the long-term default for large products. Local-disk-only fails the moment the API runs on ephemeral containers. Driver-first design keeps both doors open. |
| 16 | Email | EmailJS (server-side REST); Resend/SES + verified domain; SMTP | **EmailJS behind a mail driver; console fallback** | Sends through the owner's connected Gmail, so OTP/invite mail reaches any inbox with no purchased/verified domain — right for a free-tier portfolio deployment. Called only from the API with the private key (never the browser SDK: OTP/invite tokens must stay server-side). Console fallback prints links locally so auth flows are testable with no account. Same driver pattern as storage. | Resend/SES + verified domain wins in production (quota, deliverability, branded From, SPF/DKIM); EmailJS free tier caps at 200 emails/month from a personal address. The driver is one file, so switching later is trivial. |
| 17 | Lint / format | ESLint-only (flat config + `@stylistic`); ESLint + Prettier; Biome; Oxlint | **ESLint only** | **Single tool, single source of truth** — no ESLint↔Prettier rule conflicts or glue config. Flat config composes per package; `typescript-eslint` type-aware rules catch real bugs; `@stylistic` covers formatting basics (quotes, indent, semicolons, comma-dangle). One command in CI, one editor extension. | Prettier wins on pure formatting perfection (its printer reflows code more aggressively than `@stylistic`). Biome/Oxlint win on raw speed. ESLint-only wins on ecosystem depth (React, hooks, type-aware rules) + toolchain simplicity — the right trade for this codebase. |
| 18 | Testing | Vitest; Jest | **Vitest** | Vitest is Vite-native: same config/transforms as the app, fast watch mode, Jest-compatible API, first-class ESM/TS. API integration tests run against an in-memory MongoDB. | Jest wins on sheer ecosystem age/snapshot maturity, but its ESM/TS config friction is real in a Vite monorepo. |
| 19 | Hosting | Vercel (web) + Render (API); single VPS; AWS full-stack | **Vercel + Render (+ Atlas, Cloudinary, EmailJS)** | Each piece on a managed free tier with git-push deploys. Zero server administration for a portfolio project. The known cost: cross-site refresh cookie needs `SameSite=None; Secure` + strict CORS (documented in README). | A VPS wins on cost-at-scale and single-domain simplicity (same-site cookies, no CORS), at the price of owning patching/TLS/backups. AWS wins for enterprise control. Managed PaaS wins for shipping speed and demonstrable cloud deployment. |

---

## Request lifecycle

A typical authenticated request (`PATCH /api/v1/tasks/:taskId/move`):

```text
1. Browser (RTK Query) ──► Express
2. Middleware chain:
   a. request-id + Pino logger        → every log line correlated
   b. CORS (explicit CLIENT_URL, credentials: true)
   c. JSON body parse + size limit
   d. authenticate                    → verify Bearer access JWT (15 min), attach user
   e. validate (Zod, shared schema)   → reject malformed input with 400 + field errors
   f. requireWorkspaceMember          → load membership for :workspaceId; 404/403 if absent
   g. requireRole / requireMinRole    → RBAC gate where the route needs it
3. Controller (e.g. taskController.ts): parse params/body → call service → shape response (no business logic)
4. Service (e.g. taskService.ts):
   a. Re-checks tenant scope: task.workspaceId === membership.workspaceId
   b. Applies business rules (valid status transition, position recalculation)
   c. Persists via Mongoose; writes ActivityLog entry
   d. Emits socket event to project room; enqueues notification job if needed
5. Response: { data } envelope; errors → central error handler → { error: { code, message } }
6. Client: RTK Query cache already optimistically updated; socket event patches
   teammates' caches; on error the optimistic patch rolls back.
```

Key invariant: **`workspaceId` always comes from the authenticated membership, never trusted from the request body.** A client can put any ID in a URL; the membership check + scoped queries are what make it safe.

---

## Tenant isolation

TeamFlow uses shared-database multi-tenancy: one MongoDB database, every tenant-owned document carries `workspaceId` (Project, Task, Comment, Attachment, Notification, ActivityLog, Invite, Membership).

Isolation is enforced in three layers (defense in depth):

1. **Membership gate (middleware).** Any `/workspaces/:workspaceId/...` route first loads the caller's `Membership` for that workspace. No membership → `404` (not `403` — don't confirm the workspace exists to outsiders).
2. **Scoped queries (services/repositories).** Every tenant query includes `workspaceId` from the membership — e.g. `Task.findOne({ _id: taskId, workspaceId })`. A task ID from another workspace simply doesn't match. There is no code path that fetches a tenant document by `_id` alone.
3. **Compound indexes.** Indexes lead with `workspaceId` (e.g. `{ workspaceId: 1, projectId: 1, status: 1, position: 1 }`), so scoped queries are also the fast queries — isolation and performance pull in the same direction.

Socket rooms follow the same rule: a socket may join `workspace:{id}` only after the server verifies membership from the socket's authenticated user (`workspace:join` handler). Clients never choose rooms freely.

What this does **not** protect against: a bug that forgets the `workspaceId` filter. Mitigations: all tenant data access goes through services (no ad-hoc queries in controllers), code review checklist item, and integration tests that assert cross-tenant reads return 404 (see INTERVIEW_NOTES.md).

---

## RBAC matrix

Roles: **Owner** (created the workspace; exactly one per workspace in v1), **Admin**, **Member**. Enforced by `requireRole` middleware on the API; the web UI hides controls the role can't use (UX only — the API is the authority).

Authorization is **two-layered**: the workspace role below, plus **project visibility** (Model C). Each project is `public` (default) or `private`, set by Admin+ at create/edit. Owner/Admin see every project; a Member sees and can open public projects plus private projects whose member list includes them (other private projects are invisible in lists, dashboard, calendar, search, activity, and realtime, and direct URLs return a no-access state). Legacy projects without the field read as public. Checks live in `canAccessProject` / `visibleProjectFilter`, applied via `resolveProjectMembership` / `resolveTaskMembership`, so every project/task/comment/attachment path inherits them. Socket emits for private projects go only to project members + Owner/Admin user rooms (`emitToProjectAudience`); public projects broadcast to the workspace room.

| Capability | Owner | Admin | Member |
|---|:---:|:---:|:---:|
| View workspace, calendar, analytics | ✓ | ✓ | visible projects only |
| View projects & boards | all | all | public + own private |
| Create project | ✓ | ✓ | — |
| Edit / archive / delete project, manage project members | ✓ | ✓ | — |
| Create tasks | ✓ | ✓ | — |
| Edit / move tasks, toggle subtasks | ✓ | ✓ | assigned or own-created only |
| Change task assignees | ✓ | ✓ | own-created only |
| Delete tasks | ✓ | ✓ | own-created only |
| Comment on tasks | ✓ | ✓ | ✓ (visible projects) |
| Delete comments / attachments | ✓ | ✓ | own only |
| Upload attachments | ✓ | ✓ | tasks they can edit |
| Invite members | ✓ | ✓ | — |
| Change member roles (Admin ↔ Member) | ✓ | ✓ | — |
| Remove members | ✓ | ✓ | — |
| Transfer ownership | ✓ | — | — |
| Edit workspace settings (name, etc.) | ✓ | ✓ | — |
| Delete workspace | ✓ | — | — |
| Manage own profile / avatar / notification prefs | ✓ | ✓ | ✓ |

Additional rules:

- **Archived projects are read-only** for everyone: task/comment/attachment mutations are rejected until an Admin+ unarchives.
- **Done is a transition:** tasks cannot be created in Done; completing stamps `completedBy` + `completedAt`, reopening clears them.
- **Activity visibility:** `Activity.visibility` is `project` (progress events — visible to project members, full public history) or `audit` (deletions, role changes, removals, archive/delete — visible only to the actor and Owner/Admin). Every activity query (feeds, dashboard, Activity page, socket `activity:new` consumers) applies this filter.
- **Assignees and project members are validated** against workspace membership on write; notifications are additionally filtered to workspace members at send time (defence in depth against cross-tenant leaks).

Rules that matter:

- **Last-owner protection:** the Owner cannot be removed/demoted until ownership is transferred; a workspace always has exactly one Owner.
- **Self-protection:** nobody can remove themselves via the member-management endpoints (leaving a workspace is a separate flow).
- **Role changes take effect immediately** because role is read from the Membership document per request — not baked into the JWT. (Baking roles into a 15-min access token would create a revocation lag; membership lookup is one indexed query.)

---

## Token rotation flow

```text
LOGIN
  POST /api/v1/auth/login { email, password }
    → verify bcrypt hash
    → create RefreshToken record { user, tokenHash: sha256(raw), expiresAt }
      (refresh token is an opaque random value, NOT a JWT — nothing to decode,
       so the DB hash lookup is the verification)
    → access JWT (15 min) in response body  → client keeps in memory (Redux)
    → raw refresh token in httpOnly cookie (Path=/api/v1/auth,
      SameSite=Lax shipped; None+Secure for cross-site prod, Secure in prod)

NORMAL REFRESH (access token expired)
  POST /api/v1/auth/refresh  (cookie sent automatically)
    → sha256(cookie value) → look up tokenHash in DB
    → revoke the presented record (link via replacedBy), issue a NEW
      refresh token + new access token
    → set new cookie

REUSE DETECTION (theft signal)
  POST /api/v1/auth/refresh with an already-REVOKED token
    → someone replayed an old token: either the real client raced itself
      or an attacker stole it. Safe response: REVOKE THE WHOLE TOKEN
      FAMILY for that user, force re-login everywhere.

LOGOUT
  POST /api/v1/auth/logout → revoke current refresh token, clear cookie.
  Access token simply expires within ≤15 min (stateless, not denylisted in v1).
```

Why an opaque refresh token stored hashed in the DB, instead of a stateless JWT? A pure JWT refresh token can't be revoked or reuse-detected without server state anyway — so TeamFlow skips the JWT pretense for refresh: an opaque random value whose `sha256` hash is stored (never the raw token) gives revocation + rotation audit with minimal risk if the DB leaks, and there's no signature/algorithm surface to get wrong. Access tokens stay stateless JWTs for speed; their 15-minute life bounds the damage window. Implementation: `apps/api/src/utils/tokens.ts`.

Client behavior: RTK Query's base query intercepts `401 TOKEN_EXPIRED`, calls `/auth/refresh` once (queued so parallel requests share one refresh), retries the original request, and only redirects to login if refresh itself fails.

---

## Kanban ordering

Each task has `status` (`todo | in-progress | in-review | done`) and a numeric `position` within its column. Ordering uses **fractional indexing** (a simplified LexoRank-style approach):

- New task at end of column: `position = lastPosition + 1000`.
- Drop between two tasks at positions `a` and `b`: `position = (a + b) / 2`.
- Column query: `Task.find({ workspaceId, projectId, status }).sort({ position: 1 })` — served by the compound index `{ workspaceId, projectId, status, position }`.

Why fractional positions instead of integer re-sequencing (`1,2,3,...` renumbered on every move)? A drag then updates **one document**, not the whole column — no write amplification, no transaction needed for the common case, and concurrent drags by two users rarely collide. The known edge: after ~50 halvings between the same pair, float precision runs out. TeamFlow guards this inline in `moveTask` (`apps/api/src/services/taskService.ts`): if another task in the column is within `1e-6` of the new position, the whole column is reindexed to `1000, 2000, 3000...` preserving order. The move endpoint is a single `PATCH /api/v1/tasks/:taskId/move { status, position }` — the client computes the target position from its neighbors; the server validates membership/role and persists. The task drawer's Status control uses the same update path for keyboard/touch users.

Optimistic UI: dnd-kit `onDragEnd` immediately patches the RTK Query board cache (task appears in the new column), then fires the PATCH; on failure the patch rolls back and a toast explains. Socket `task:moved` events patch other clients' caches the same way.

---

## Socket rooms & events

Authentication: the client connects with the access token in the Socket.io handshake (`auth: { token }`); the server verifies it and attaches `userId`. Room joins are server-authorized (membership checked), never client-asserted.

**Rooms** (server-authorized in `apps/api/src/sockets/index.ts`)

| Room | Members | Purpose |
|---|---|---|
| `workspace:{workspaceId}` | Online members who joined via `workspace:join` (membership verified server-side) | Task/comment/presence fan-out for the workspace |
| `user:{userId}` | That user's sockets (all tabs), joined automatically on connect | Personal notifications (mentions, assignments) |

Services emit through typed helpers (`emitToWorkspace`, `emitToUser`), never via `io` directly. Event names/payloads are defined once in `@teamflow/shared` (`packages/shared/src/socket.ts`) so web and API can't drift.

**Events (server → client unless noted)**

| Event | Payload | Client effect |
|---|---|---|
| `task:created` | `{ task }` | Upsert into board cache |
| `task:updated` | `{ task }` | Upsert into board cache |
| `task:moved` | `{ task }` (full DTO incl. new status/position) | Upsert — board re-sorts by position |
| `task:deleted` | `{ taskId, projectId, workspaceId }` | Remove from cache |
| `comment:added` | `{ taskId, comment }` | Append to open task thread; bump count |
| `notification:new` | `{ notification }` | Prepend to notifications; bump unread badge |
| `member:joined` / `member:removed` / `member:updated` | `{ workspaceId, userId }` | Invalidate member lists |
| `project:created` / `project:updated` / `project:deleted` | `{ workspaceId, projectId, project? }` | Invalidate project lists + dashboard |
| `activity:new` | `{ workspaceId, projectId?, visibility, actorId }` | Invalidate activity feeds + dashboard |
| `workspace:updated` | `{ workspaceId, workspace }` | Invalidate workspace data (rename) |
| `presence:online` / `presence:offline` | `{ userId, workspaceId }` | Online-member indicators |
| `workspace:join` (client → server) / `workspace:joined` (ack) | `{ workspaceId }` | Join workspace room after membership check |

Design rules: board task events upsert the cache for instant feedback **and** invalidate the `Task`/`Project`/`Dashboard` tags, so filtered views, project progress, and dashboard counts can never go stale (upsert alone misses filtered cache entries — correctness beats one saved refetch). List-style data (members, projects, activity) uses pure tag invalidation. Sockets are an optimization, REST is the truth; on reconnect the client refetches once to heal missed events.

**Deep links:** every task reference in the UI (notifications, search, calendar, dashboard, activity) navigates to `/app/projects/{projectId}?task={taskId}`; the board reads `?task=` and opens that task's drawer, clearing the param on close. Notification targets are built client-side from `metadata {taskId, projectId}`, which also repairs notifications stored before the link format was fixed.

---

## Queue & driver fallback diagram

```text
                         ┌─────────────────────────────────────────┐
   Service code calls    │  enqueue('send-invite-email', payload)  │
   ONE interface:        │  mail.send(...)  ·  storage.upload(...) │
                         └───────────────────┬─────────────────────┘
                                             │
              ┌──────────────────────────────┴──────────────────────────────┐
              ▼                                                             ▼
       in-process job runner                                     ├─ yes → EmailJS / Cloudinary
       (one retry, hourly timers)                                └─ no  → console mailer / local disk
```

Job types (`apps/api/src/jobs/`): email delivery (invites, password reset, mentions), due-soon reminders (delayed/scheduled), notification fan-out. Handlers are pure functions of their payload and idempotent where feasible (e.g. reminder checks the task is still open before sending), so the runner's single retry is safe. (Kanban column reindexing is handled inline in `moveTask`, not as a job — see Kanban ordering.)

The fallback is not a mock: the **same handlers** run in every mode. That keeps local behavior faithful to production — a bug in a handler reproduces locally.

---

## Scaling path

TeamFlow v1 runs comfortably as: 1 API instance + MongoDB (Atlas M0/M10). The path beyond that, in the order it would actually be needed:

2. **Indexes before hardware.** The compound indexes that matter: `{ workspaceId, projectId, status, position }` (board), `{ workspaceId, assigneeIds, dueDate }` (dashboard/my-tasks), `{ workspaceId, createdAt }` (activity), `{ userId, read, createdAt }` (notifications), unique `{ workspaceId, userId }` (membership), unique `{ email }` (users), TTL index on refresh tokens/invites for automatic expiry cleanup. Verify with `explain()` before adding more.
3. **Separate workers.** Move the job handlers behind the existing `enqueue` API onto a dedicated queue/worker process so email/reminder load never competes with API request handling.
4. **Read scaling.** MongoDB read replicas (Atlas) for analytics/dashboard reads; cache hot board payloads briefly if profiling shows repeated identical reads.
5. **Hot-workspace isolation.** Per-tenant rate limiting (token bucket keyed by `workspaceId`); if a single tenant outgrows shared infra, the DB-per-tenant escape hatch exists because all access already flows through the service layer keyed by `workspaceId`.
6. **File/CDN.** Cloudinary already offloads file bandwidth; add signed URLs for private attachments if compliance requires.
7. **Observability.** Pino structured logs → log aggregator; add request-timing metrics and queue-depth alerts before optimizing anything blind.

Deliberately not in the scaling path: microservices. A well-layered monolith (routes/controllers/services/models + workers) scales to this product's realistic load and keeps deployment/debugging simple. Splitting services is a team-size decision, not a traffic decision, at this stage.

---

## v2 additions: OTP, billing, realtime audit
- **Email OTP:** pending-account registration (hashed 6-digit code, expiry/attempt/cooldown limits, 24h cleanup job); workspace creation deferred until verification; legacy users grandfathered via `registrationPending` so the old `emailVerified:false` default cannot lock anyone out.
- **Billing:** `PaymentGateway` interface + `RazorpayGateway` class in `drivers/payment.ts` (the one class-based driver — stateful SDK client + HMAC signature verification); plan/limits on Workspace, `Payment` + `WebhookEvent` collections; checkout signature verification is the primary upgrade path, the raw-body, idempotent webhook reconciles missed browser callbacks; cancel downgrades at period end with lazy downgrade on read/limit checks. No keys → billing disabled with an honest setup notice. Anti-abuse: limits are per workspace, so workspace creation itself is guarded — a user may own at most two Starter workspaces (`assertCanCreateWorkspace`, 402 PLAN_LIMIT); owning an active Pro/Enterprise workspace lifts the cap, new workspaces start on Starter and bill separately, membership elsewhere is unaffected, existing multi-Starter owners are grandfathered.
- **Realtime completeness:** every mutation emits a typed socket event (shared `socket.ts`) to the correct room and the web client maps events to targeted RTK Query tag invalidation; audit activity is entitlement-filtered server-side; the client re-joins its workspace room on every reconnect.
- **Completion history:** tasks record completed/reopened transitions (who + when); the completer stamp is the mover, confirmed via dialog before the transition.

## Cross-references

- Setup, env vars, deployment: [README.md](./README.md)
- How each flow works + interview Q&A: [INTERVIEW_NOTES.md](./INTERVIEW_NOTES.md)
- Product/design brief: [01-figma-design-brief.md](./01-figma-design-brief.md)


## Seats, Viewers, logs
- `Workspace.seats`: paid seats on Pro (billable roles owner/admin/member). Legacy Pro workspaces with `seats: null` grandfather to their current billable count on first billing read. Add-seats orders (`Payment.kind='seats'`) are prorated by remaining period and don't extend the period; upgrade/renewal orders set seats and extend 30 days.
- `viewer` role (rank 0): free/unlimited on Pro, counted in Starter's 5-people total cap, view + comment only, cannot be an assignee; visibility follows the member rules (public projects + private projects they're added to). Viewer→Member role change requires a free seat / Starter headroom.
- Logging: dev = one line per request via a tiny pino stream (no pino-pretty dependency); production = structured JSON; `LOG_LEVEL` env controls verbosity; auth headers/cookies redacted, bodies never logged.
