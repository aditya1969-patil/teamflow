# TeamFlow — Interview Notes

How each major flow works in TeamFlow, where it lives in the code, and the questions interviewers actually ask about it — with concise, defensible answers.

> **How to use this file:** don't memorize it word-for-word. For each flow, be able to (1) explain it in 3–4 sentences, (2) name the file(s), (3) state one trade-off. File paths below follow the repo's layered structure (`apps/api/src/...`, `apps/web/src/...`, `packages/shared/src/...`); if a path differs slightly in the final code, the layer is what matters — routes → controllers → services → models.

---

## 60-second project pitch

> "TeamFlow is a multi-tenant team project management SaaS — think a focused Trello/Asana for small teams who currently run work over WhatsApp. It's a TypeScript MERN monorepo: React 19 with Redux Toolkit and RTK Query on the front, a layered Express 5 API with Mongoose on the back, and a shared package of Zod schemas so the API contract is type-checked on both sides.
>
> The interesting engineering is in four places. First, multi-tenancy: every document carries a `workspaceId`, and isolation is enforced by membership middleware plus scoped queries, so one workspace can never see another's data. Second, auth: 15-minute JWT access tokens with rotating refresh tokens in an httpOnly cookie — if an old refresh token is ever replayed, we detect reuse and revoke the whole token family. Third, real-time: Socket.io workspace rooms patch the RTK Query cache, so when a teammate drags a task, your board updates without a refresh — and drag-and-drop uses fractional positioning so a move is a single document update. Fourth, background work: an in-process job runner handles emails and reminders off the request path, with driver fallbacks so the whole thing runs locally with no paid accounts.
>
> It's deployment-ready — Vercel and Render configs ship in the repo with MongoDB Atlas, covered by 121 Vitest tests (92 API + 29 web) and I can walk through any of those flows in detail."

**Delivery tips:** end by inviting depth ("happy to go deeper on any part") — interviewers pick the thread they care about. Have the live demo + repo open. Know your demo login cold: `demo@teamflow.dev` / `Demo@12345`, workspace Nova Studio.

---

## 1. Multi-tenancy isolation

**How it works in TeamFlow**
- Shared-database tenancy: one MongoDB database; every tenant-owned document (Project, Task, Comment, Attachment, Notification, Membership, Invite) carries `workspaceId`.
- Middleware `requireWorkspaceMember` (`apps/api/src/middleware/auth.ts` (`requireWorkspaceMember`)) loads the caller's Membership for the `:workspaceId` in the URL. No membership → **404** (don't confirm the workspace exists).
- Services always scope queries: `Task.findOne({ _id: taskId, workspaceId })` in `apps/api/src/services/taskService.ts`. `workspaceId` comes from the verified membership — never from the request body.
- Compound indexes lead with `workspaceId` (`apps/api/src/models/Task.ts`), so the safe query is also the fast query.
- Socket room joins are server-authorized the same way (`apps/api/src/sockets/index.ts`).

**Likely Q&A**
- *"How do you prevent user A from reading workspace B's tasks by guessing an ID?"* — Two gates: membership middleware rejects non-members before the handler runs, and the service query includes `workspaceId`, so a foreign task ID returns null → 404. There is no code path that fetches a tenant document by `_id` alone.
- *"Why shared DB instead of DB-per-tenant?"* — Cost and operability: one DB to back up/migrate, works for thousands of small workspaces. DB-per-tenant wins for enterprise compliance/data-residency, at real ops cost. Because all access flows through the service layer keyed by `workspaceId`, migrating a tenant out later is feasible.
- *"What's the biggest risk of shared-DB tenancy?"* — A forgotten `workspaceId` filter. Mitigations: data access only via services, review checklist, and integration tests asserting cross-tenant reads 404.

---

## 2. RBAC middleware

**How it works in TeamFlow**
- Roles: Owner / Admin / Member, stored on the Membership document (`apps/api/src/models/WorkspaceMember.ts`) — a user can be Admin in one workspace and Member in another.
- `requireRole` / `requireMinRole` middleware (`apps/api/src/middleware/auth.ts`) runs after the membership gate; fine-grained rules live in services.
- **Two authorization layers.** Workspace role (Owner/Admin/Member) decides management powers; *project visibility* (Model C) decides who sees what. Every project is public (default — all workspace members can view and comment) or private (project members + Owner/Admin only, invisible everywhere else, direct URL = no-access with no data leaked). Enforced centrally in `canAccessProject`/`visibleProjectFilter` via `resolveProjectMembership`/`resolveTaskMembership` and every list query (projects, dashboard, calendar data, search, activity); private-project socket events go only to entitled user rooms, never the workspace broadcast. Project create/edit/archive/delete, visibility changes, and task creation are Admin+; Members edit/move only tasks assigned to them (or created by them), comment in any project they can see, and delete only their own comments/uploads. Assignees must be project members, so assignment is what pulls a Member into a private project.
- *"Why public-by-default instead of private-by-default?"* — Trade-off: an internal team wants a new joiner to see the work immediately (Linear/Jira default), while client/agency work needs confidentiality on demand (Asana/ClickUp private projects). Public default + private opt-in serves the common case with zero admin overhead and keeps the escape hatch one click away. The migration consequence is explicit: pre-visibility projects read as public after upgrade, and an Admin flips sensitive ones to private — no data migration, one field with a safe default. If the product pivoted to agency-first, flipping the default is a one-line schema change because every check goes through the same two helpers.
- Role is read from Mongo per request, **not** baked into the JWT — role changes apply immediately.
- The web UI hides controls the role can't use (`apps/web/src/pages/`, `apps/web/src/components/layout/AppLayout.tsx`), but that's UX only; the API is the authority. Full matrix: ARCHITECTURE.md.

**Likely Q&A**
- *"Why not put the role in the JWT?"* — JWTs are snapshots; a demoted Admin would keep Admin rights until token expiry (and refresh could re-issue). One indexed membership lookup per request is cheap and always current.
- *"Frontend hides the delete button — is that security?"* — No, that's UX. Security is the API returning 403. Hiding avoids dead-end clicks; enforcement is server-side. I test both: UI visibility per role, API rejection per role.
- *"How do you stop a workspace ending up with no Owner?"* — Last-owner protection in the service: Owner can't be removed/demoted; ownership transfer is an explicit Owner-only action that swaps roles atomically.
- *"Why can't Members create tasks/projects? Linear lets everyone."* — Deliberate least-privilege for manager-driven teams (agency/client work): work enters the board through accountable assigners, and every task has a known owner. It's a product decision, not a technical limit — a workspace setting ("Members can create tasks") can relax it without rework because the checks are centralized in the service layer.
- *"A member is added to a project mid-way — what history do they see?"* — The project's public activity history in full (so they can catch up), but never audit entries (deletions, role changes) — those are visible only to the actor and Owner/Admin. Activity rows carry a `visibility` field and every feed query filters by role + project membership + visibility. Pagination (not virtualization) keeps long histories cheap: the server pages 20 at a time, so the DOM stays small.
- *"Why no read receipts / seen ticks on notifications?"* — Ticks belong to 1:1 chat. SaaS tools (Slack/GitHub/Linear) don't show senders a "seen" state: it pressures receivers and leaks their behaviour. Accountability here comes from the activity log — "Member moved the task to In Progress" proves engagement better than a tick.
- *"How do mentions avoid notifying the wrong person when names collide?"* — Mentions are identity-bound: the UI's `@` dropdown lists project members (name + email) and sends selected user IDs; the server validates each ID is a project member and notifies exactly those. Free-text `@name` substring matching was removed — a half-typed name notifies nobody.

---

## 3. Refresh token rotation + reuse detection

**How it works in TeamFlow**
- Login (`apps/api/src/services/authService.ts` + `apps/api/src/utils/tokens.ts`): bcrypt verify → access JWT (15 min, returned in body, kept in Redux memory) + opaque refresh token in an `httpOnly` cookie scoped to `/api/v1/auth`.
- Refresh tokens are opaque random values stored **hashed** (SHA-256) in Mongo (`apps/api/src/models/RefreshToken.ts`). Each `/auth/refresh` revokes the presented record (linked via `replacedBy`) and issues a new one (**rotation**).
- **Reuse detection:** presenting an already-revoked token means replay (theft or a raced client) → revoke the user's whole token family, force re-login.
- Client: RTK Query base query (`apps/web/src/store/api.ts`) intercepts `401 TOKEN_EXPIRED`, refreshes once (parallel requests share the in-flight refresh), retries; only a failed refresh redirects to login.

**Likely Q&A**
- *"Why not just a long-lived JWT in localStorage?"* — localStorage is readable by any XSS payload; a stolen long-lived token is a full account takeover with no revocation. Short access token (memory) + httpOnly rotating refresh (unreadable by JS, revocable, reuse-detectable) bounds both theft windows.
- *"Why store refresh tokens in the DB if JWTs are stateless?"* — Rotation/revocation/reuse-detection require server state. Access tokens stay stateless for speed; refresh tokens are stateful for control. Storing only the hash means a DB leak doesn't hand out usable tokens.
- *"What if two tabs refresh at the same moment?"* — The client dedupes refreshes in-flight; server-side, a short grace window for the immediately-previous token can avoid false family revocation. In v1 the client-side single-flight is the primary guard; family revocation is the safe failure mode (user just logs in again).
- *"How does logout work with stateless access tokens?"* — Logout revokes the refresh family and clears the cookie; the access token dies within ≤15 min. Instant access-token revocation would need a denylist — a known v2 option if requirements demand it.

---

## 4. Why RTK Query + socket cache patching

**How it works in TeamFlow**
- Server state lives in RTK Query (`apps/web/src/store/api.ts`); UI state (filters, open panels, theme) in slices (`apps/web/src/store/`). One store, one DevTools timeline.
- Socket events (`apps/web/src/hooks/useSocket.ts`) upsert entities into the RTK Query cache (e.g. `task:moved` carries the full task DTO) — no refetch, no flicker, scroll/filter state preserved. Event names/payloads are typed once in `packages/shared/src/socket.ts`.
- Cache tags (`Task`, `Project`, `Notification`) handle coarse invalidation where patching isn't worth it (e.g. analytics refetch on range change).
- On socket reconnect, the board query is invalidated once to heal missed events — sockets optimize, REST is truth.

**Likely Q&A**
- *"Why Redux Toolkit over Zustand + TanStack Query?"* — Honestly, Zustand + TanStack Query is a fine, lighter stack. I chose RTK Query because board state needs normalized entities, optimistic patches with rollback, and socket-driven cache updates in one system; `updateQueryData` + patch undo is built for exactly that, and one store keeps debugging simple. If the app were mostly simple CRUD screens, I'd pick the lighter stack.
- *"Why patch cache from sockets instead of refetching?"* — Refetching the whole board on every teammate action is wasteful and resets transient UI state. Patching applies the minimal change. The event payload carries the changed entity, so the patch is deterministic.
- *"What if a socket event arrives for data not in cache?"* — `updateQueryData` on a missing cache entry is a no-op; the next natural fetch gets fresh data. Patches only ever refine what's already loaded.

---

## 5. Optimistic updates & rollback

**How it works in TeamFlow**
- Drag end (`apps/web/src/pages/BoardPage.tsx`): compute target column/position from neighbors → optimistic cache patch moves the card instantly → fire `PATCH /api/v1/tasks/:taskId/move`.
- RTK Query returns a patch handle; on request failure we call `patch.undo()`, the card snaps back, and a toast explains ("Couldn't move task — check your connection").
- The mover's own socket echo is ignored via a client mutation id, so the card doesn't double-apply.

**Likely Q&A**
- *"Why optimistic at all?"* — Drag-and-drop with a network round-trip before the card settles feels broken. Optimistic UI makes the board feel local; rollback keeps it honest.
- *"What can go wrong?"* — Concurrent moves of the same card by two users (last write wins; position recalculated server-side), or a patch applied to stale cache. Mitigations: server is authoritative on position; socket events reconcile; reconnect triggers a healing refetch.
- *"How do you test rollback?"* — Unit-test the patch/undo logic; integration-test with a mocked failing endpoint; integration tests cover the happy path end-to-end.

---

## 6. Kanban position ordering

**How it works in TeamFlow**
- Task: `status` + numeric `position` within the column (`apps/api/src/models/Task.ts`).
- Fractional indexing: append = `last + 1000`; insert between `a` and `b` = `(a + b) / 2`. A move updates **one document** (`apps/api/src/services/taskService.ts` → `moveTask`).
- Column reads sort by `position` via compound index `{ workspaceId, projectId, status, position }`.
- Precision guard: `moveTask` checks for a position clash (another task within `1e-6`); on clash the column is reindexed inline to `1000, 2000, 3000...` preserving order.

**Likely Q&A**
- *"Why not integer positions 1,2,3 and renumber on move?"* — Renumbering rewrites the whole column per drag (write amplification) and needs a transaction to stay consistent under concurrent drags. Fractional positions make the common case a single-document update.
- *"What's the catch with fractional indexing?"* — Float precision after many halvings between the same pair (~50 inserts). Handled by inline reindexing on position clash (within 1e-6); also, string-based fractional indexing (LexoRank) avoids float limits entirely — a v2 refinement.
- *"Two users drag into the same slot simultaneously?"* — Both compute the same midpoint; server persists sequentially, ties broken by `updatedAt`/second write recalculating against fresh neighbors. Worst case: order of the two cards swaps — acceptable, self-healing on next move.

---

## 7. Mongo indexes

**How it works in TeamFlow**
Indexes are defined on the Mongoose schemas and justified by query patterns:
- Task: `{ workspaceId, projectId, status, position }` (board), `{ workspaceId, assigneeIds, dueDate }` (my-tasks/dashboard), `{ projectId, dueDate }` (calendar)
- WorkspaceMember: unique `{ workspace, user }`
- User: unique `{ email }`
- Notification: `{ userId, read, createdAt: -1 }`
- RefreshToken / Invite: TTL index on `expiresAt` (auto-cleanup)
- ActivityLog: `{ workspaceId, createdAt: -1 }`

**Likely Q&A**
- *"How do you decide what to index?"* — From the queries, not the schema: list the hot queries (board load, dashboard, notifications), build compound indexes in ESR order (Equality fields first, then Sort, then Range), verify with `explain()` that it's an index scan, not a collection scan.
- *"Cost of indexes?"* — Write overhead + storage. Every index must earn its place via a real query; unused indexes are dropped. That's why there's no index on, say, task title — no query filters by it (search would use a text index if added).
- *"Why does workspaceId lead every compound index?"* — It's an equality filter on every tenant query, so leading with it serves isolation *and* performance (ESR rule).

---

## 8. N+1 / populate

**How it works in TeamFlow**
- Board load: one query for tasks in the project, then `populate` assignees (name/avatar only, via `select`) and label refs — Mongoose batches populate into one `$in` query per path, not one query per task.
- Comment counts / attachment counts on cards come from aggregation (`$group` by taskId) or denormalized counters maintained in the service — not a query per card.
- Services shape DTOs (`apps/api/src/services/mappers.ts`) so controllers return exactly what the client needs (no leaking internal fields like token hashes).

**Likely Q&A**
- *"Where does N+1 bite in a board app?"* — Rendering 50 cards each fetching its assignees/comments = 100+ queries. Fix: batch with populate/`$in`, aggregate counts in one pipeline, or denormalize counters on the task document (trade write-time bookkeeping for read speed — right call for read-heavy boards).
- *"Populate vs embedding vs manual join?"* — Embed data that's always read together and rarely changes independently (subtasks on a task). Reference + populate for shared entities (users, labels). Aggregation `$lookup` when filtering/sorting by the joined data.
- *"How do you verify?"* — Mongoose debug logging in dev + `explain()`; integration test asserting board endpoint query count stays constant as task count grows.

---

## 9. Background jobs — why in-process

- One `enqueue(name, payload)` API (`apps/api/src/drivers/queue.ts`): handlers for email delivery, notification fan-out, due reminders, OTP cleanup and invite expiry (`apps/api/src/jobs/`).
- Jobs run asynchronously in the API process with one retry; errors are logged, never thrown into the request path. Recurring sweeps run on an hourly timer plus once shortly after startup, and are deduped/idempotent (a reminder re-checks the task is still open; an unread reminder blocks duplicates).
- Why not an external queue service? At this scale it is infrastructure to install, pay for and keep alive for a handful of jobs a minute. The single `enqueue` seam is where a durable queue would slot in if jobs ever need to survive restarts or run on separate workers.
- *"What if the process restarts mid-job?"* — That one job is lost; the hourly sweep re-derives reminders/cleanup/expiry from the database, so state converges. Email sends are the only non-recoverable case, and the user can re-trigger (resend OTP/invite).

## 10. File upload security

**How it works in TeamFlow**
- Upload endpoint (`POST /api/v1/tasks/:taskId/attachments` in `apps/api/src/routes/tasks.ts` + `apps/api/src/services/attachmentService.ts`): auth + membership + role checked; multer memory storage with a 10 MB limit and MIME allowlist (`ALLOWED_MIME`) before bytes reach the storage driver.
- Validation: MIME allowlist (images/PDF/docs), max size (e.g. 10 MB), extension checked against detected type — never trust the client's claimed type alone. Filenames are regenerated server-side (UUID + safe extension); original name kept only as display metadata.
- Storage driver (`apps/api/src/drivers/storage.ts`): Cloudinary in prod — attachments upload as **authenticated** assets (PDFs/docs as `raw`) and are delivered only as short-lived signed URLs minted by `GET /attachments/:id/download` after a workspace + project membership check. Locally, files sit under `apps/api/uploads` and stream through the same authenticated route (basename-guarded against path traversal); there is no public `/uploads` mount for attachments. Avatars are the one public exception (`/uploads/avatars`, low-sensitivity, rendered in `<img>` tags). Attachment metadata records workspace/task/uploader, and list/delete/download endpoints re-check membership. Only task editors (assignee/creator/Admin+) may upload; delete is uploader-or-Admin, and every deletion writes an audit activity entry.
- Attachments record `workspaceId`/`taskId`/`uploadedBy`; deleting a task cleans up its files via a queued job.

**Likely Q&A**
- *"How do you stop someone uploading a malicious file?"* — Allowlist (not blocklist) of types, size cap, server-generated filenames, files served with safe `Content-Disposition`/`Content-Type` from storage (never executed by the API), and no direct public URLs without membership check. Cloudinary adds its own scanning/transform pipeline in prod.
- *"Why did PDFs 401 on Cloudinary while images worked?"* — Cloudinary blocks PDF/ZIP delivery by default (account security setting), and `resource_type: 'auto'` stored PDFs as image assets. The fix isn't just flipping the console toggle: attachments now upload as authenticated `raw` assets and the API mints a 1-hour signed URL only after checking membership — delivery no longer depends on the account toggle, and file access follows the same authorization as the rest of the tenant data.
- *"Why not store files in MongoDB (GridFS)?"* — Object storage/CDN is cheaper and faster for file delivery; Mongo stores metadata + references. GridFS wins only when files must live inside the DB's backup/transaction boundary.
- *"Direct-to-Cloudinary signed uploads vs through the API?"* — Through-API is simpler to authorize/validate and fine at this scale; signed direct uploads offload bandwidth at scale — the driver abstraction makes that switch contained.

---

## 11. CORS / cookies / SameSite

**How it works in TeamFlow**
- API CORS (`apps/api/src/app.ts`): explicit `origin: CLIENT_URL`, `credentials: true` — never `*` with credentials (browsers reject it, and rightly).
- Refresh cookie: `httpOnly`, `Path=/api/v1/auth` (`refreshCookieOptions()` in `apps/api/src/utils/tokens.ts`); shipped as `SameSite=Lax` (correct locally — localhost:5173 → localhost:4000 is same-site — and for same-site prod domains). Cross-site prod (Vercel + Render) requires switching to `SameSite=None; Secure` — a documented one-line change in the README deployment guide.
- Access token: `Authorization: Bearer` header from in-memory state — not a cookie, so CSRF surface is limited to the refresh endpoint, which only mints tokens for the cookie's owner and is protected by rotation/reuse-detection.
- Socket.io handshake uses the same CORS origin + token auth.

**Likely Q&A**
- *"Login works but refresh fails in production — why?"* — Classic cross-site cookie drop: `SameSite=Lax` (or missing `Secure` with `None`) means the browser won't send/store the cookie cross-site. Fix: `SameSite=None; Secure; httpOnly`, explicit CORS origin + `credentials: true`, and `credentials: 'include'` on the client. This exact bug is in the README troubleshooting table because everyone hits it.
- *"Why is CORS not security?"* — CORS only governs browsers reading responses; non-browser clients ignore it. Real security is auth + authorization on the API. CORS misconfiguration can *expose* credentialed responses to malicious sites, which is why origin is explicit.
- *"CSRF?"* — Bearer-header APIs aren't CSRF-able in the classic sense (attacker sites can't set headers cross-origin without CORS preflight approval). The one cookie endpoint (refresh) is same-purpose-only and rotation limits replay value; a CSRF token could be added if cookie-authenticated mutations ever appear.

---

## 12. Scaling Socket.io

**How it works in TeamFlow**
- Single API instance: Socket.io rooms and presence live in that process (`apps/api/src/sockets/index.ts`).
- Rooms keep fan-out targeted (`workspace:{id}` + `user:{id}` rooms, membership-verified on join) instead of broadcasting to everyone.
- REST remains the source of truth; reconnect → one healing refetch. Presence is derived from room membership, not stored durably.

**Likely Q&A**
- *"What breaks first with 2 API instances?"* — Socket events and presence: clients on instance B never see events emitted on A without a shared pub/sub fan-out. REST is stateless (JWT + Mongo), so it scales without stickiness.
- *"How many sockets can one instance hold?"* — Tens of thousands of mostly-idle connections is realistic for Node; the constraint becomes event fan-out rate and memory per socket, not connection count. Rooms + targeted payloads keep fan-out proportional to actual viewers.
- *"When would you leave Socket.io?"* — If we needed guaranteed delivery/ordering at massive scale, a dedicated realtime layer (or a Kafka-backed fan-out) enters the conversation. Socket.io covers TeamFlow's realistic growth.

---

## 13. Testing strategy

**How it works in TeamFlow**
- **Vitest unit tests** on services (tenant scoping, RBAC decisions, token rotation/reuse, position math) — fast, no HTTP.
- **Integration tests** (Vitest + supertest + `mongodb-memory-server`, `apps/api/tests/`) on critical API flows: register→login→refresh→reuse-revokes-family; cross-tenant read returns 404; Member gets 403 on member management.
- **CI** (`.github/workflows/ci.yml`): frozen install → lint → typecheck → test → build on every push/PR.
- Test pyramid by intent: many fast service tests, fewer integration tests, one golden-path e2e. Shared Zod schemas mean contract tests are largely compile-time.

**Likely Q&A**
- *"What do you test first with limited time?"* — The flows where a bug is a security incident or data loss: tenant isolation, RBAC, token rotation. Then the golden-path e2e. Cosmetic UI gets manual/design review, not brittle snapshot tests.
- *"How do you test the DB layer without mocking everything?"* — Integration tests run against a real (ephemeral) Mongo — mocks of Mongoose mostly test the mock. Unit tests mock at the service boundary where logic is pure.
- *"E2E drag-and-drop is flaky — how do you handle it?"* — Test the *outcome* via the keyboard-accessible Status control in the task drawer (same server-side move as drag), reserve true drag simulation for a targeted test with retries. Flaky e2e that people ignore is worse than slightly-less-literal e2e that always runs. (See the comment in `e2e/teamflow.spec.ts`.)

---

## 14. Email OTP registration
Registration creates a *pending* account and emails a 6-digit code: stored only as a SHA-256 hash, 10-minute expiry, 5 attempts max, 60-second resend cooldown, rate-limited endpoints, unverified accounts deleted after 24h. Login is blocked with a typed `EMAIL_NOT_VERIFIED` error until the code is entered; only then is the workspace created and tokens issued. Existing users were grandfathered via a `registrationPending` flag — because the old register had set `emailVerified:false` on everyone, gating on that field alone would have locked out (and the cleanup job would have deleted) every live user. Interview line: *"Migrations must respect what the old code actually wrote, not what the field name suggests."*

## 15. Billing — Razorpay, limits, webhooks
Plans live on the Workspace (`plan`, `planStatus`, `currentPeriodEnd`); Starter limits (3 projects / 5 members) are enforced on the API with `402 PLAN_LIMIT`, existing over-limit data keeps working. Because limits are per workspace, we also guard workspace creation: two owned Starter workspaces per user, otherwise unlimited free workspaces would bypass the caps — owning an active Pro workspace lifts it, new workspaces start on Starter and bill separately, and pre-existing multi-Starter owners are grandfathered. Checkout: server creates a Razorpay order (₹649 × seats, INR — USD may not be enabled on test accounts), browser pays via Checkout.js, server verifies the HMAC signature before upgrading. The webhook is the safety net: raw-body signature verification, idempotency via a processed-events collection (duplicate delivery = no-op, claim released on error so retries work). The gateway is an interface + `RazorpayGateway` class (stateful SDK client, signature checks) while services stay functions — classes where state/polymorphism earns it. Without keys, billing honestly disables itself with a setup notice, same fallback philosophy as EmailJS/Cloudinary.

## 16. Realtime completeness — no manual refresh, anywhere
Every mutation has a socket event + client cache-invalidation path, audited page by page (dashboard, projects, board, drawer, calendar, analytics, search, activity, notifications, team, settings, billing, workspace switcher). Two subtle bugs this caught: the client joined the workspace room only once, so after any socket reconnect all events silently stopped (now re-joins on every connect); and audit activity was broadcast to the whole workspace room (now delivered only to entitled users — actor + Owner/Admin). Notification read-state syncs across browsers via user-room events. Acceptance test is always two browsers: act in one, watch the other update.

## 17. Feedback UX — toasts vs confirms vs undo
Success/error/info feedback is Sonner toasts (+ inline field errors); blocking confirmations use Radix AlertDialog (focus-trapped, Esc cancels, destructive styling) — never `window.confirm`. Task/comment deletion uses delete + 5-second Undo toast (optimistic hide, delayed API call; a reload inside the window safely cancels the delete). Completing a task asks "Mark completed by you?" because the mover becomes the recorded completer, and the drawer preserves the full completion history (previous completers/reopens) for accountability.

## "What would you improve next?"

Say these like an owner, not an apologizer — each is a deliberate v1 scope cut with a known next step:

1. **Billing hardening:** Razorpay billing is in (plans, seat/project limits, signature-verified checkout + idempotent webhooks); next steps are subscription auto-renewal (Razorpay Subscriptions), invoices/GST, and dunning emails.
2. **Token hardening:** a denylist for instant access-token revocation; device/session management UI ("log out all devices" already possible via family revocation).
3. **LexoRank string positions** instead of floats — eliminates rebalance precision concerns entirely.
4. **Full-text search** across tasks/comments (Mongo text index first; dedicated engine only if relevance demands it).
5. **Automations engine:** trigger→action rules on the job runner (e.g. "task overdue → notify assignees + bump priority").
6. **Integrations:** Slack notifications, GitHub PR linking — outbound webhooks per workspace with signing secrets.
7. **Observability:** metrics (request latency, queue depth), alerting, audit-log export for Admins.
8. **Scale-out:** separate worker service, read replicas for analytics, per-tenant rate limiting — the path is already laid out in ARCHITECTURE.md.
9. **Accessibility & mobile:** deeper keyboard flows for the board; React Native app reusing `@teamflow/shared`.
10. **Testing depth:** contract tests between web/api, visual regression on the board, load test on socket fan-out.

**One-line closer if asked "what was the hardest part?":** *"Making real-time, optimistic drag-and-drop, and strict tenant isolation all agree with each other — the board has to feel instant, stay correct under concurrent edits, and never leak across workspaces. The fractional-positioning + cache-patching + scoped-query design is what makes all three hold at once."*

---

## Rapid-fire cheat sheet

| Question | One-line answer |
|---|---|
| Monorepo why? | Shared Zod schemas/types change atomically with web+api; one CI, one clone. |
| npm workspaces why? | Ships with Node (zero setup friction), universal in MERN teams, `npm ci` + lockfile for reproducible CI installs. pnpm is stricter (no phantom deps, faster store) — trade-off accepted for a 3-package repo; mitigated by explicit deps + typecheck + lockfile. |
| TypeScript why? | API contract is compile-checked across all three packages. |
| ESLint only why? | One tool, one source of truth; flat config + `@stylistic` + type-aware rules; Prettier only wins on pure formatting perfection. |
| Access token 15 min why? | Bounds theft window; refresh rotation handles longevity + revocation. |
| Refresh in cookie why? | httpOnly = JS can't read it (XSS-resistant); opaque token, rotation + reuse detection limits replay. |
| Socket.io why? | Rooms + reconnection + presence out of the box; raw `ws` means hand-building all three. |
| In-process jobs why? | Emails/reminders off the request path with one retry and hourly sweeps; no queue infrastructure to run at this scale, one `enqueue` seam to swap later. |
| Fractional positions why? | One-document moves; no column renumbering or transactions per drag. |
| Shared-DB tenancy why? | Right cost/ops for SMB SaaS; isolation via membership gate + scoped queries + leading-workspaceId indexes. |
| Biggest v1 limitation? | No instant access-token revocation and float positions — scoped items with known solutions; billing and email-OTP shipped in v2. |


**Q: User buys Pro solo, then adds 100 members — free ride?**
No. Pro is seat-based: purchase sets seats to the billable member count (Owner/Admin/Member), and inviting beyond paid seats returns 402 until the owner buys another seat, prorated by remaining period days (Slack-style fair billing). Removing a member frees the seat. Renewal charges ₹649 × seats.

**Q: 10 members but only 4 actually work — why pay for 6?**
You don't: make them Viewers. Viewers see public projects (and private ones they're added to), view tasks and comment, but cannot create/edit/move/delete tasks or be assignees — and on Pro they're free and unlimited; on Starter they count toward the 5-people total cap, so the free tier can't be bypassed with unlimited viewers. We charge for editors (access to change work), not for people who only watch, same as Notion/Linear guests.


**What if a Pro workspace never renews?** Lazy downgrade: once `currentPeriodEnd` passes, the next billing read or limit check drops it to Starter — cancelled or not. Existing projects/members keep working; only new creations hit Starter limits. Renewing after expiry starts a fresh 30-day period from payment.
