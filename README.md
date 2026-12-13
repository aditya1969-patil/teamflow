# TeamFlow — Team Project Management SaaS

A multi-tenant team project management SaaS where a small team or freelancer group stops managing work on WhatsApp and instead plans projects on a shared Kanban board with real-time updates, roles, comments, and deadlines.

> **Portfolio project (MERN, TypeScript full-stack).** Built to demonstrate production-style architecture: multi-tenancy, RBAC, JWT refresh-token rotation, real-time collaboration, background queues, and driver-based fallbacks so it runs locally with zero paid accounts.

## Demo login (after seeding)

| Field | Value |
|---|---|
| Email | `demo@teamflow.dev` |
| Password | `Demo@12345` |
| Workspace | **Nova Studio** |

The seed creates the demo user as Owner of Nova Studio with sample projects, members, tasks across all four board columns, comments, and notifications — so you see a populated product on first login, not empty screens.

---

## Screenshots

> **Placeholder:** screenshots will be added from the approved design prototype / running app. Until then, see the design brief in [`01-figma-design-brief.md`](./01-figma-design-brief.md) for the full screen list and visual direction (light SaaS theme, indigo accent, Inter, light/dark mode, professional Lucide icons).
>
> Planned shots: Dashboard · Project board (Kanban) · Task detail slide-over · Analytics · Team members · Dark mode board.

---

## Features

### Workspaces & teams (multi-tenancy)
- Create a workspace; every project, task, comment, and file belongs to exactly one workspace
- Invite members by email (tokenized invite link with expiry); pending-invites list shows only pending, unexpired invites. **Dual-channel:** if the invitee already has a verified TeamFlow account, they also get an in-app notification with Accept/Decline — both channels share one invite record, so whichever is used first wins and the other resolves gracefully (decline/revoke also kill the email link)
- Roles: **Owner / Admin / Member** with different permissions enforced on the API *and* reflected in the UI (e.g. Members never see member-management or workspace-delete controls)
- Workspace switcher context; strict tenant isolation — a user can never read another workspace's data, even by guessing IDs
- Profile avatars: upload a photo in Settings (images only, ≤2MB); shown in the header, member list, comments, and assignee chips, with an initials fallback

### Permissions (least-privilege, manager-driven)
- **Projects:** only Owner/Admin create, edit, archive, delete, change project members, or set project visibility. Visibility is per project (Model C): **public** projects (the default) are visible to every workspace member — view and comment, task creation stays Admin+; **private** projects are visible only to project members + Owner/Admin and are invisible everywhere else (projects list, dashboard, calendar, search, activity, realtime), with a direct URL returning a no-access state and no data leaked
- **Tasks:** only Owner/Admin create tasks and change assignees. Anyone who can see a project can view its tasks and comment; Members can edit, move, and toggle subtasks only on tasks assigned to them (or created by them), and delete only their own comments and uploads. Task deletion is creator-or-Admin. Assignees must still be project members, so being assigned is what pulls a Member into a private project
- **Archived projects are read-only:** the board opens with a banner and the API rejects task/comment/attachment mutations until an Admin unarchives
- **Activity visibility:** project activity (task created/moved/completed, comments) follows project visibility — workspace-wide for public projects, project members + Owner/Admin for private ones — including the full history for someone added later. Audit entries (deletions, role changes, member removal, project archive/delete) are visible only to the person who acted and to Owner/Admin. The Activity page paginates with project/member/action filters
- **Upgrading note (Model C):** projects created before visibility existed have no visibility field and are treated as **public**, so existing projects become visible to all workspace members after upgrading. An Admin can switch any of them to Private from Edit project; nothing else changes and no data migration is needed

### Projects & Kanban board
- Projects list with search, status filter, progress bar, members, and deadline; the whole card opens the board
- Kanban board: **To Do / In Progress / In Review / Done** with drag-and-drop (dnd-kit); the task drawer's Status control is the keyboard/touch-accessible move path
- **Done is a transition, not a creation state:** tasks cannot be created directly in Done. Completing a task (drag or status change) first asks "Mark completed by you?" in a professional confirm dialog, then stamps the mover as completer with date (shown on the card and in the drawer); reopening clears the stamp. The drawer keeps the full completion history — who completed/reopened and when, including previous completers. Completing with unfinished subtasks warns inside the same dialog
- Board filters: assignee (name + email), priority, label, plus search
- Task cards: title, priority chip, assignee avatars, due date (overdue highlighted), comment/attachment counts, labels
- Inline "add task" in To Do / In Progress / In Review (never Done — work can legitimately start or arrive mid-flow); optimistic updates with rollback on failure
- Due dates cannot be in the past: the date picker starts at today, manually typed past/invalid dates get an inline error, and the API rejects them too (an existing past due date can be kept while editing other fields). The calendar icon is visible in dark mode

### Task detail
- Slide-over panel: title, rich description, status, priority, assignees, due date, labels; quick fields auto-save with a visible "Saving… → Saved" indicator
- Subtasks checklist with progress
- Attachments (upload with progress bar and type/size validation; Cloudinary authenticated storage in production, local disk in dev). Downloads always go through an authenticated API route that checks workspace membership + project visibility first — file URLs are never public links
- Comments thread with identity-bound @mentions: typing `@` lists project members (name + email) to pick from, so a mention notifies exactly the selected person
- Activity history (who changed what, when), scoped by the visibility rules above

### Real-time collaboration
- Socket.io rooms per workspace/project/user: tasks, comments, attachments, notifications (including read-state sync across browsers), invites (created/revoked/accepted/expired/declined), member joins/removals/role changes, presence, project changes, profile/workspace/billing changes, and activity all appear live for teammates without refresh — every page was audited mutation-by-mutation so no list needs a manual reload. Audit activity is delivered only to entitled users (actor + Owner/Admin), never broadcast
- RTK Query cache is patched from socket events so the board stays the single source of truth; filtered views refetch so they never miss an update

### Dashboard, calendar & analytics
- Dashboard: "my tasks due today / this week", overdue highlights, recent activity feed (latest 10 in a scrolling card + View all), project summaries
- Calendar month view by due date; overdue tasks in red; clicking a task anywhere (dashboard, calendar, search, notifications, activity) opens that task's drawer directly
- Analytics (Recharts): tasks completed per week, tasks by status, workload per member, overdue count; date-range selector

### Notifications
- In-app notifications (dropdown + full page): mentions, assignments, due-soon reminders, comments; mark read / mark all read; clicking a notification opens the exact task
- Due reminders run at startup and hourly, deduplicated per task + assignee (assignees only — unassigned tasks remind nobody)
- No sender-facing "seen" ticks by design: accountability comes from the activity log (who did what next), not read receipts
- Email (OTP, invites, password reset) via EmailJS server-side; logged to console in local dev when not configured

### Billing & plans (Razorpay)
- Plans: **Starter** free (3 projects, 5 people total incl. viewers), **Pro** ₹649/seat/month (unlimited projects; seats = Owner/Admin/Member editors, **Viewers free on Pro** — view + comment only, never counted against paid seats; on Starter viewers count toward the 5-people total cap (free tier counts everyone, paid tier makes viewers free); analytics, attachments). Buying Pro sets seats to the current billable member count; inviting a billable member beyond paid seats is blocked until the owner adds a seat on the Billing page (prorated by days left in the period). Removing a member frees their seat, **Enterprise** custom (contact sales). The landing pricing section and the in-app Billing page (`/app/billing`) show the same plans
- Plan limits are enforced on the API: creating a 4th project or inviting a 6th member on Starter returns `402 PLAN_LIMIT` with an upgrade prompt; existing over-limit data keeps working, only new creation is blocked. Limits count **existing** items, not lifetime creations: on Starter, deleting a project frees a slot so a new project can be created (same for members — removing a member frees a seat)
- **Two free workspaces per user:** because limits are per workspace, unlimited free workspaces would bypass them (each Starter workspace grants 3 projects / 5 members). So a user may own at most **two** Starter workspaces; creating another returns `402 PLAN_LIMIT` until an owned workspace is upgraded to Pro/Enterprise, after which workspace creation is unlimited. New workspaces always start on Starter and are billed separately. Being a member of other people's workspaces is unaffected, and existing multi-Starter owners are grandfathered (only new creation is blocked)
- Upgrade runs through Razorpay Checkout (test mode works with `rzp_test_` keys); the server verifies the payment signature (HMAC) before upgrading, and a signature-verified, idempotent webhook (`POST /api/v1/billing/webhook`) reconciles payments even if the browser closes mid-checkout. Cancel downgrades to Starter at the end of the paid period. Payment history is listed on the Billing page. If the period simply expires without renewal, the workspace likewise drops to Starter on next read (existing data untouched).
- The gateway sits behind a `PaymentGateway` interface with a `RazorpayGateway` class (stateful SDK client + signature checks), while services stay functions — classes where state/polymorphism earns it, functions elsewhere
- Without Razorpay keys the app runs fully; the Billing page honestly shows "payments not set up" and checkout is disabled (same fallback philosophy as EmailJS/Cloudinary)

### Auth & security
- **Email OTP registration:** registering emails a 6-digit one-time code (10-minute expiry, hashed at rest, max 5 attempts, 60-second resend cooldown); the account activates only after the code is verified, and login is blocked until then. Locally the code prints in the API terminal (console mail); real inbox delivery needs EmailJS configured (see [Email setup (EmailJS)](#email-setup-emailjs)) — it sends through your connected Gmail, so no verified domain is needed. Invite acceptance also marks the email verified, and unverified accounts are cleaned up after 24 hours
- Login / forgot & reset password / invite accept
- Short-lived JWT access token (15 min) + **rotating refresh token** in an `httpOnly` cookie, with reuse detection (a replayed old refresh token revokes the whole token family)
- Zod validation on every API input (shared schemas between web and API), rate limiting on auth routes, helmet-style security headers, bcrypt password hashing
- Light + dark mode; professional icons (Lucide) throughout — no emoji icons

### Deliberately out of v1 (see Roadmap)
Time tracking, Gantt charts, automations, Slack/GitHub integrations, native mobile apps. Scoping an MVP is intentional.

---

## Tech stack

| Layer | Choice | Why (one line — full reasoning in [ARCHITECTURE.md](./ARCHITECTURE.md)) |
|---|---|---|
| Language | **TypeScript 6** (web + API + shared) | One type system across the stack; shared Zod schemas/types kill API contract drift |
| Dependencies | **Latest stable majors, lockfile-pinned** | `npm outdated` + `npm audit` are pre-delivery checks; deprecated packages are upgraded at the parent, never left as install warnings (see note below) |
| Monorepo | **npm workspaces** (`apps/web`, `apps/api`, `packages/shared`) | One install/lockfile for web+api+shared; `@teamflow/shared` linked locally; zero extra tooling beyond Node |
| Frontend | **React 19 + Vite** (SPA) | Fast dev/build; app is behind login so SSR/SEO of Next.js buys little |
| State / data | **Redux Toolkit + RTK Query** | Predictable global state + cache, optimistic updates, socket-driven cache patching |
| UI | **Tailwind CSS 4 + shadcn/ui (Radix)** + **Lucide** icons | Own the components (copied in, not a black-box dependency); accessible primitives; v4 CSS-first theme in `index.css` |
| Forms | **React Hook Form + Zod 4** | Uncontrolled performance + schema validation shared with the API |
| Drag & drop | **dnd-kit** | Actively maintained, accessible; `react-beautiful-dnd` is deprecated |
| Charts | **Recharts 3** | Composable React charts for analytics |
| Real-time | **Socket.io** | Rooms, reconnection, fallbacks out of the box vs raw `ws` |
| Backend | **Express 5**, layered (routes → controllers → services → repositories/models) | MERN-familiar, huge ecosystem; layering keeps it testable without NestJS ceremony |
| Database | **MongoDB + Mongoose** | Document model fits tasks/comments; schemas, indexes, population |
| Auth | **Custom JWT**: access 15 min + rotating refresh (`httpOnly` cookie) | Demonstrates the full auth mechanics interviewers ask about; no vendor lock-in |
| Background jobs | **In-process job runner + timers** | Emails/reminders off the request path with one retry; hourly timer for due reminders, OTP cleanup and invite expiry — no extra infrastructure to run |
| Email | **EmailJS** server-side REST (console fallback locally) | Sends via your connected Gmail — reaches any inbox with no verified domain; driver abstraction keeps dev free and the provider swappable |
| Files | **Cloudinary** (local-disk fallback locally) | Image transforms/CDN in prod; zero-account local dev |
| Logging / errors | **Pino** | Structured JSON logs; one concise line per request in dev |
| Lint | **ESLint 10 only** (flat config + `@stylistic`) | One tool, one source of truth — see note below |
| Tests | **Vitest** (unit/integration) | Vite-native, fast; API integration tests run against an in-memory MongoDB |
| Runtime | **Node 24** | Current LTS-line runtime with modern ESM/tooling support |

### Dependency policy (latest stable, no deprecated warnings)

TeamFlow is developed on the **latest stable major** of every direct dependency, pinned by `package-lock.json` (`npm ci` reproduces the exact tree). Before any delivery we run `npm outdated` and `npm audit`; a deprecation warning is treated as a bug to fix at its parent package, not noise to ignore. One deliberate exception is documented in code: TypeScript stays on 6.0.x because `typescript-eslint` does not yet support TypeScript 7.

### Why ESLint only (no Prettier / Biome / Oxlint)

TeamFlow uses a **single** lint/format authority: ESLint flat config with `@stylistic` rules.

- **One source of truth.** Two tools (ESLint + Prettier) inevitably fight over formatting rules and need extra glue (`eslint-config-prettier`, editor settings, CI ordering). One tool removes that whole class of friction.
- **Flat config is the modern ESLint.** `eslint.config.js` is plain JS, composable per-package (web vs api vs shared), and type-aware rules (via `typescript-eslint`) catch real bugs — not just style.
- **`@stylistic` covers formatting basics** (quotes, semicolons, indent, comma-dangle) well enough for a consistent codebase.
- **Trade-off, honestly:** Prettier wins on *pure* formatting perfection (its printer reflows code more aggressively). If pixel-perfect auto-formatting matters more than a single toolchain, Prettier + ESLint is the better pick. For TeamFlow, fewer moving parts and type-aware linting win. Biome/Oxlint are faster, but their rule ecosystems (especially type-aware and React-specific rules) are still narrower than ESLint's.

---

## Prerequisites

| Requirement | Version / notes |
|---|---|
| **Node.js** | **24** (check: `node -v`). Use [nvm](https://github.com/nvm-sh/nvm) if you need to switch. |
| **npm** | Comes with Node.js (check: `npm -v`). No separate package-manager install needed. |
| **MongoDB** | A free [MongoDB Atlas](https://www.mongodb.com/atlas) cluster **or** a local MongoDB install. |
| **Git** | For cloning. |

No paid accounts are needed locally: EmailJS and Cloudinary have built-in fallbacks (see [Local fallbacks](#how-local-fallbacks-work-no-emailjs--cloudinary-needed)).

---

## Quick start

```bash
# 1. Clone
git clone <your-teamflow-repo-url> teamflow
cd teamflow

# 2. Install workspace dependencies (from the repo root — never inside apps/*)
npm install

# 3. Create env files + generate strong JWT secrets automatically.
#    Then open apps/api/.env and paste your MongoDB URI (step 4) — the only manual edit.
npm run setup:env

# 4. Make sure MongoDB is reachable — paste your MongoDB Atlas URI into
#    apps/api/.env (or start a local MongoDB and keep the default URI)

# 5. Build the shared package (apps import its compiled dist/ output).
#    The root seed/dev/test/typecheck scripts already do this first; run it
#    manually only if you invoke a workspace script directly.
npm run build:shared

# 6. Seed demo data (demo user + Nova Studio workspace)
npm run seed

# 7. Run web + API together
npm run dev
```

Then open:

- **Web:** http://localhost:5173
- **API:** http://localhost:4000 (health check: http://localhost:4000/health)

Log in with `demo@teamflow.dev` / `Demo@12345`, or register a fresh account to walk the onboarding flow (register → create workspace → create project → add task → drag it across the board).

> **First-time tip:** if `npm run dev` fails with a Mongo connection error, confirm `MONGODB_URI` in `apps/api/.env` is correct and Atlas Network Access allows your IP. See [Troubleshooting](#troubleshooting).

### Windows (PowerShell) + MongoDB Atlas

1. Install **Node.js 24 LTS** (`.msi`, keep "Add to PATH"), then restart VS Code. Check `node -v` and `npm -v`. Nothing else to install — npm ships with Node.
2. Extract the zip to a short path such as `C:\dev\teamflow` and open **that** folder in VS Code. The correct root is the folder containing `package.json` with `"workspaces"` — if extraction created `teamflow\teamflow`, open the inner folder. Run every command from the root, never inside `apps\*`.
3. In the VS Code terminal (PowerShell):

   ```powershell
   npm install
   npm run setup:env
   code .\apps\api\.env
   ```

4. In Atlas: create a free **M0** cluster → **Database Access**: add a user (letters/numbers password avoids URL-encoding issues) → **Network Access**: Add Current IP Address → **Connect → Drivers**: copy the connection string. Paste it as `MONGODB_URI` in `apps\api\.env`, keeping `/teamflow` before the `?`, e.g. `mongodb+srv://<user>:<password>@<cluster>.mongodb.net/teamflow?retryWrites=true&w=majority`. Save with **Ctrl+S**. (`setup:env` already generated your JWT secrets — do not shorten them.)
5. Run:

   ```powershell
   npm run seed
   npm run dev
   ```

   Success: seed prints `Seed complete. Demo logins: ...`; `http://localhost:4000/health` responds; log in at `http://localhost:5173` with `demo@teamflow.dev` / `Demo@12345`. Stop with **Ctrl+C**.

---

## Environment variables

### API — `apps/api/.env`

| Variable | Required | Example / default | Purpose |
|---|---|---|---|
| `NODE_ENV` | No | `development` | `development` \| `test` \| `production` |
| `PORT` | No | `4000` | API port |
| `MONGODB_URI` | **Yes** | `mongodb://127.0.0.1:27017/teamflow` | MongoDB connection string (Atlas URI in prod) |
| `JWT_ACCESS_SECRET` | **Yes** | long random string | Signs 15-min access tokens. Generate: `openssl rand -hex 32` (prod boot fails if it still starts with `dev-`) |
| `JWT_REFRESH_SECRET` | **Yes** | long random string (different from access) | Refresh-token secret (prod boot fails if it still starts with `dev-`) |
| `JWT_ACCESS_EXPIRES` | No | `15m` | Access token lifetime |
| `JWT_REFRESH_EXPIRES_DAYS` | No | `30` | Refresh token lifetime (days) |
| `CLIENT_URL` | **Yes** | `http://localhost:5173` | Web origin(s) allowed by CORS + used in email links (comma-separated). Must match the web origin exactly |
| `EMAILJS_SERVICE_ID` | No | `service_...` | EmailJS service (connected Gmail). **Omit all `EMAILJS_*` → emails are logged to console** |
| `EMAILJS_PUBLIC_KEY` | No | — | EmailJS public key (Account page) |
| `EMAILJS_PRIVATE_KEY` | No | — | EmailJS private key (Account page) — server only, never in the frontend |
| `EMAILJS_TEMPLATE_OTP` | No | `template_...` | EmailJS template id for the registration OTP email |
| `EMAILJS_TEMPLATE_INVITE` | No | `template_...` | EmailJS template id for workspace invitation email |
| `EMAILJS_TEMPLATE_GENERIC` | No | `template_...` | EmailJS template id for password-reset / generic email |
| `CLOUDINARY_CLOUD_NAME` | No | `your-cloud` | Cloudinary uploads. **Omit all three → local disk uploads** (`apps/api/uploads`, served at `/uploads`) |
| `CLOUDINARY_API_KEY` | No | `1234567890` | Cloudinary API key |
| `CLOUDINARY_API_SECRET` | No | `...` | Cloudinary API secret |
| `RAZORPAY_KEY_ID` | No | `rzp_test_...` | Razorpay billing checkout. **Omit all three → billing page shows a setup notice and checkout is disabled** |
| `RAZORPAY_KEY_SECRET` | No | `...` | Razorpay secret (server-only; verifies payment signatures) |
| `RAZORPAY_WEBHOOK_SECRET` | No | `...` | Verifies Razorpay webhook signatures |

### Web — `apps/web/.env`

| Variable | Required | Example / default | Purpose |
|---|---|---|---|
| `VITE_API_URL` | **Yes** | `http://localhost:4000/api/v1` | API base URL **including the `/api/v1` prefix**. In prod: `https://<your-render-api-domain>/api/v1` |
| `VITE_SOCKET_URL` | **Yes** | `http://localhost:4000` | Socket.io server URL (API origin, no path suffix) |

> Vite only exposes variables prefixed with `VITE_` to the browser. Never put secrets (JWT secrets, API keys) in web env vars — anything `VITE_*` is shipped to every visitor.

A root [`.env.example`](./.env.example) mirrors both tables as a single reference.

---

## Project structure

```text
teamflow/
├── apps/
│   ├── web/                      # React 19 + Vite SPA (port 5173)
│   │   ├── src/
│   │   │   ├── store/            # Redux store, RTK Query api (api.ts), slices
│   │   │   ├── pages/            # Landing, Auth, Onboarding, Dashboard, Projects, Board, ...
│   │   │   ├── components/       # board (KanbanColumn, TaskCard, TaskDrawer), layout, ui (shadcn)
│   │   │   ├── hooks/            # useSocket, useWorkspace
│   │   │   └── lib/              # types, schemas, utils
│   │   └── .env.example
│   └── api/                      # Express 5 API (port 4000, routes under /api/v1)
│       ├── src/
│       │   ├── routes/           # HTTP routes (auth, workspaces, projects, tasks)
│       │   ├── controllers/      # request/response handling (authController.ts, ...)
│       │   ├── services/         # business logic (taskService.ts, authService.ts, ...)
│       │   ├── models/           # Mongoose models (User, Workspace, Project, Task, ...)
│       │   ├── middleware/       # auth + RBAC + tenant guard, validation, rate limit, errors
│       │   ├── sockets/          # Socket.io rooms + presence (index.ts)
│       │   ├── jobs/             # in-process job handlers + hourly timers
│       │   ├── drivers/          # mail (EmailJS/console), storage (Cloudinary/disk), queue
│       │   ├── utils/tokens.ts   # access JWT + rotating refresh tokens
│       │   └── seed.ts           # demo data seed
│       ├── tests/                # Vitest unit + API integration tests
├── packages/
│   └── shared/                   # @teamflow/shared — Zod schemas, types, constants
│       └── src/                  # used by BOTH web and api (single contract)
├── .github/workflows/ci.yml      # CI: install → lint → typecheck → test → build
├── ARCHITECTURE.md               # decision matrix, diagrams, scaling path
├── INTERVIEW_NOTES.md            # how each flow works + interview Q&A
└── README.md                     # you are here
```

**Layer rule of thumb (API):** routes → controllers → services → models. Controllers never contain business logic; services never touch `req`/`res`. That separation is what makes the service layer unit-testable without HTTP.

---

## Available scripts

Run from the repo root unless noted.

| Script | What it does |
|---|---|
| `npm run setup` | First-time setup: create env files, generate JWT secrets, build shared |
| `npm run setup:env` | Create `apps/api/.env` + `apps/web/.env` and generate strong JWT secrets (values never printed) |
| `npm run dev` | Run shared (watch) + web (5173) + API (4000) together with hot reload |
| `npm run build` | Build shared → api → web (production output) |
| `npm run lint` | ESLint (flat config) across the workspace |
| `npm run typecheck` | `tsc --noEmit` across packages |
| `npm test` | All Vitest tests: API unit + integration (`@teamflow/api`) and web component tests (`@teamflow/web`) |
| `npm run test --workspace=@teamflow/web` | Web Vitest tests |
| `npm run seed` | Seed demo user + Nova Studio workspace + sample data (builds shared first) |
| `npm run dev --workspace=@teamflow/web` | Web only |
| `npm run dev --workspace=@teamflow/api` | API only |

> `--workspace=<name>` is npm's way of targeting one workspace package. `@teamflow/api` and `@teamflow/web` are the package names from their `package.json` files.

---

## How local fallbacks work (no EmailJS / Cloudinary needed)

TeamFlow is designed so a learner can run the **full product** locally with only Node + MongoDB. Each external service sits behind a small driver/adapter with a local fallback:

| Capability | Production | Local fallback (default) | How it switches |
|---|---|---|---|
| Background jobs (emails, due-soon reminders) | In-process job runner with one retry + hourly timers | Same — jobs always run inside the API process | Nothing to configure |
| Email (OTP, invites, password reset) | EmailJS REST API (server-side) | **Console mailer**: email subject/body/link printed to the API terminal | Set all `EMAILJS_*` vars → EmailJS; omit → console |
| File uploads (avatars, attachments) | Cloudinary: attachments stored as **authenticated** assets, downloaded via short-lived signed URLs after a membership check; avatars public | **Local disk**: attachments under `apps/api/uploads`, streamed only through the authenticated download route; avatars under `apps/api/uploads/avatars` (public) | Set all three `CLOUDINARY_*` vars → Cloudinary; omit → disk |


> **Upgrading from an older build:** attachments uploaded before authenticated storage was introduced keep working through the download route after the same membership checks (legacy public Cloudinary URLs are honoured for existing files). New uploads are authenticated. If an old PDF link still returns a Cloudinary 401 outside the app, enable PDF/ZIP delivery in the Cloudinary console (Settings → Security) or re-upload the file.

Practical consequences locally:

- **Password reset / invite links:** trigger the flow, then read the link from the API terminal output (console mailer). Paste it into the browser.
- **Jobs still work** — reminders and notification emails fire from the in-process runner; a restart simply re-runs the hourly sweep shortly after boot.
- **Uploads still work** — attachments appear on tasks; they're just served from disk instead of a CDN.

The job handlers and mail/storage call-sites are identical in both modes; only the driver underneath changes. That's the point of the abstraction (and a good interview talking point — see [INTERVIEW_NOTES.md](./INTERVIEW_NOTES.md)).

---

## Email setup (EmailJS)

OTP, invitation, and password-reset emails are sent **server-side** through
[EmailJS](https://www.emailjs.com): the API calls the EmailJS REST API with
your private key, and EmailJS delivers through your connected Gmail account.
That means mail reaches **any inbox with no verified domain** — the trade-offs
are the free-plan quota (**200 emails/month**) and mail arriving from your
personal Gmail address. OTP codes and invite tokens are generated and verified
only on the server; EmailJS keys never reach the browser (do **not** use the
EmailJS browser SDK for OTP/invite mail — anyone could read or forge codes).

Without the `EMAILJS_*` vars the app still runs: mail is printed to the API
terminal (console fallback, local testing only).

Setup (about 5 minutes):

1. Create an account at emailjs.com.
2. **Email Services → Add New Service → Gmail** and connect your Gmail account.
   Note the **Service ID** (looks like `service_xxxxxxx`).
3. **Email Templates → Create New Template** — create three templates and note
   each **Template ID** (`template_xxxxxxx`). In every template set
   **To Email** to `{{to_email}}`. Suggested content:
   - **OTP template** — Subject: `Your TeamFlow verification code`
     Body: `Your verification code is {{otp}}. It expires in 10 minutes. If you did not create a TeamFlow account, ignore this email.`
   - **Invite template** — Subject: `You are invited to {{workspace_name}} on TeamFlow`
     Body: `{{inviter_name}} invited you to join {{workspace_name}} as {{role}}. Open this link to accept: {{invite_link}}`
   - **Generic template** (password reset) — Subject: `{{subject}}`
     Body: `{{message}}` (the reset link is also available as `{{reset_link}}`)
4. **Account** page: copy your **Public Key** and **Private Key**.
5. Put all six values in `apps/api/.env` (never commit them, never paste them in chat):

   ```
   EMAILJS_SERVICE_ID=service_xxxxxxx
   EMAILJS_PUBLIC_KEY=...
   EMAILJS_PRIVATE_KEY=...
   EMAILJS_TEMPLATE_OTP=template_xxxxxxx
   EMAILJS_TEMPLATE_INVITE=template_xxxxxxx
   EMAILJS_TEMPLATE_GENERIC=template_xxxxxxx
   ```

6. Restart the API (`npm run dev`), then test: register a new account (OTP
   should arrive in that inbox) and invite a teammate (invite link by email).

Template variables the API sends: `to_email`, `subject`, `message` on every
mail; plus `otp` (OTP mail), `invite_link` + `workspace_name` + `inviter_name`
+ `role` (invite mail), `reset_link` (password reset), and `action_link`
whenever the mail has a link.

> **Production note:** EmailJS is the right call for a portfolio/demo (free,
> no domain). A real product would switch the mail driver to a transactional
> provider (e.g. Resend/SES) with a verified domain (SPF/DKIM) for
> deliverability, quota, and a branded From address. The driver is one file
> (`apps/api/src/drivers/mail.ts`), so that switch touches nothing else.

## Razorpay test-mode setup (optional)

1. Create a free Razorpay account and open **Settings → API Keys** in Test Mode; generate keys and put `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` in `apps/api/.env`.
2. For webhooks locally, expose the API with a tunnel (e.g. `ngrok http 4000`), then in Razorpay **Settings → Webhooks** add `https://<tunnel>/api/v1/billing/webhook`, subscribe to `payment.captured`, `order.paid`, `payment.failed`, and copy the webhook secret into `RAZORPAY_WEBHOOK_SECRET`.
3. Restart the API, log in as a workspace Owner, open **Billing**, and upgrade with a Razorpay test card (e.g. `4111 1111 1111 1111`, any future expiry/CVV). The workspace flips to Pro after signature verification; the webhook is a safety net, not the primary path.
4. Live mode needs KYC-activated live keys and a public HTTPS webhook URL — the code path is identical.

## Testing

### Unit / integration (Vitest)

```bash
npm test
```

Covers service-layer logic (tenant isolation, RBAC decisions, token rotation, Kanban ordering) and API integration tests (`apps/api/tests/`, using an in-memory MongoDB via `mongodb-memory-server`, so no local DB setup is needed for tests). The fix-round suite (`apps/api/tests/fix-round.test.ts`) adds regression tests for the permission model (member project/task creation, project-membership scoping, audit-activity visibility), the Done flow, invite-list filtering, action-URL/route contracts, attachment download authorization, assignee validation, and due-reminder dedupe. Web tests (RTL: notification deep links, `?task=` drawer behaviour, password toggle) run separately: `npm run test --workspace=@teamflow/web`. Current totals: 64 API tests + 24 web tests, all passing. The v2 suite (`apps/api/tests/v2.test.ts`) covers the OTP flow, due-date validation, billing limits/signature/webhook idempotency, assignee DTO hydration, completion history, and socket-event emission; web tests cover the OTP screen, confirm dialogs, socket invalidation mapping, and delete-Undo.


---

## Deployment guide

Target topology (all free-tier friendly):

| Piece | Service | Notes |
|---|---|---|
| Web (static SPA) | **Vercel** | Build `apps/web`, output `dist` |
| API | **Render** (Node) | `npm run start --workspace=@teamflow/api` (see `render.yaml`) |
| Database | **MongoDB Atlas** | Free M0 cluster is enough for a portfolio deployment |
| Files | **Cloudinary** | Free tier |
| Email | **EmailJS** | Free tier (200 emails/month); sends via connected Gmail, no domain needed |

### 1. MongoDB Atlas

1. Create a free cluster → **Database Access**: create a DB user → **Network Access**: allow `0.0.0.0/0` (or Render's egress IPs).
2. Copy the connection string → this is `MONGODB_URI` (include the db name, e.g. `...mongodb.net/teamflow?...`).


### 3. API on Render

1. New **Web Service** → connect the repo → runtime **Node**, build command `npm ci && npm run build:shared && npm run build --workspace=@teamflow/api`, start command `npm run start --workspace=@teamflow/api` (or use the `render.yaml` Blueprint).
2. Set env vars: `NODE_ENV=production`, `MONGODB_URI`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` (fresh random values — the API refuses to boot in prod if they still start with `dev-`), `CLIENT_URL=https://<your-vercel-domain>`, `EMAILJS_*`, `CLOUDINARY_*`.
3. Health check path: `/health`.
4. After first deploy, seed once (Render Shell): `npm run seed` — or skip seeding in prod and register a real account.


### 4. Web on Vercel

1. Import the repo → **Root Directory:** `apps/web` → framework preset **Vite**.
2. Env vars: `VITE_API_URL=https://<your-render-api-domain>/api/v1` and `VITE_SOCKET_URL=https://<your-render-api-domain>`.
3. Add a SPA rewrite so deep links work — `apps/web/vercel.json`:
   ```json
   { "rewrites": [{ "source": "/(.*)", "destination": "/index.html" }] }
   ```
4. Deploy, then set the API's `CLIENT_URL` to the final Vercel domain and redeploy the API.

### 5. Cookie & CORS notes (the part that bites everyone)

Web (Vercel) and API (Render) are **different sites**, so the refresh-token cookie is a cross-site cookie:

- Refresh cookie must be: `httpOnly; Secure; SameSite=None; Path=/api/v1/auth` (in production). `SameSite=Lax` (fine locally, same-site via localhost ports) will silently drop the cookie cross-site in prod → "login works, refresh fails, I'm logged out on reload." The shipped code already handles this: `refreshCookieOptions()` (`apps/api/src/utils/tokens.ts`) defaults to `SameSite=None + Secure` when `NODE_ENV=production` and `Lax` locally, overridable via the `COOKIE_SAMESITE` env var — no code change is needed to deploy. (Same-site domains remain an alternative topology, in which case `Lax` also works.)
- API CORS must use an **explicit origin** (`CLIENT_URL`), never `*`, and `credentials: true`. The web client must send `credentials: 'include'` on auth requests.
- Access tokens travel in the `Authorization: Bearer` header (kept in memory on the client), so only the refresh flow depends on the cookie.
- If you later put web + API behind one domain (e.g. `app.example.com` + `api.example.com`, or a reverse proxy), you can relax to `SameSite=Lax` — same-site subdomains still allow `Lax` cookies.

### 6. Post-deploy checklist

- [ ] Register a new account on the live site; confirm the OTP/invite email arrives in the inbox (EmailJS dashboard shows send history).
- [ ] Log in, reload the page — you should stay logged in (refresh cookie working).
- [ ] Open the board in two browsers; move a task in one — it updates live in the other (Socket.io).
- [ ] Upload an attachment (Cloudinary) and download it.
- [ ] Check Render logs (Pino JSON) for errors.

---

## Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| `EADDRINUSE: port 4000` (or 5173) | Another process (often a previous `npm run dev`) holds the port | Find & stop it: `lsof -i :4000` → `kill <pid>` (macOS/Linux), or change `PORT` in `apps/api/.env` / Vite port. On Windows: `netstat -ano \| findstr :4000`. |
| `MongooseServerSelectionError` / Mongo connection refused | MongoDB not running, or wrong `MONGODB_URI` | Local URI should be `mongodb://localhost:27017/teamflow` with local MongoDB running. For Atlas: check Network Access allowlist + DB user password. |
| CORS error in browser console (`blocked by CORS policy`) | `CLIENT_URL` doesn't exactly match the web origin | Set `CLIENT_URL=http://localhost:5173` locally (scheme + host + port, no trailing slash). In prod, the exact Vercel origin. Restart the API after changing. |
| Login succeeds but logout on refresh / cookie not set | Refresh cookie rejected: cross-site without `SameSite=None; Secure`, or client not sending credentials | Locally use `http://localhost` for both (not `127.0.0.1` for one and `localhost` for the other — they're different sites for cookies). In prod follow the [cookie notes](#5-cookie--cors-notes-the-part-that-bites-everyone). Check DevTools → Application → Cookies. |
| `ERR_MODULE_NOT_FOUND: ... @teamflow/shared/dist/index.js` | Shared package not built yet (fresh clone: `dist/` is git-ignored), or installed inside `apps/*` instead of root | Always `npm install` from repo root. Root `npm run seed` / `dev` / `test` / `typecheck` build shared first automatically; if you run a workspace script directly, run `npm run build:shared` first. Delete stray `node_modules` inside `apps/*` if npm was run there by mistake, then reinstall from root. |
| `Invalid environment: JWT_ACCESS_SECRET ... at least 16 character(s)` | JWT secrets in `apps/api/.env` are missing, placeholder, or too short | Run `npm run setup:env` from the repo root — it generates strong 64-char secrets without printing them. Reopen the file in your editor afterwards so a stale buffer does not overwrite it. |
| `Cannot find path ...\apps\api\.env.example` (Windows) | Terminal is in the wrong folder — often a nested extraction (`teamflow\teamflow`) | Open the folder that contains the root `package.json` (the one with `"workspaces"`). Prefer a short path like `C:\dev\teamflow`. Then use `npm run setup:env` instead of copying files by hand. |
| `... cannot be loaded because running scripts is disabled` (PowerShell) | PowerShell execution policy blocks npm's `.ps1` shims | Run once: `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`, then reopen the terminal. Or call `npm.cmd` explicitly. |
| `npm: command not found` / `'npm' is not recognized` | Node.js not installed, or terminal opened before Node was added to PATH | Install Node.js 24 LTS (`.msi`, keep "Add to PATH"), then fully restart VS Code/terminal. Check `node -v` and `npm -v`. |
| Emails "not arriving" locally | Expected — console mailer fallback | Read the OTP/reset/invite link from the API terminal output. Configure `EMAILJS_*` (see Email setup) to send real email. |
| Board doesn't update live for a second user | Socket connection failing (wrong URL/CORS) | Check browser console for socket errors; confirm `VITE_SOCKET_URL` points at the API origin and `CLIENT_URL` includes the web origin (the socket handshake uses the same allowlist). |
| Drag-and-drop feels broken on touch | dnd-kit pointer sensor thresholds | Open the task and change **Status** in the task drawer (keyboard/touch accessible) — same server-side move as drag. |
| Seed fails with duplicate key | Seed run twice against the same DB | Seed is meant for a fresh DB. Point `MONGODB_URI` at a fresh database name, then seed again. |

---

## Roadmap / v2 ideas

Ordered by interview value + product value:

1. **Billing (Stripe):** Free/Pro plans, seat limits per workspace, upgrade flow — completes the SaaS story.
2. **Automations:** "when task moves to Done → notify assignees", due-date reminders rules engine on top of the job runner.
3. **Integrations:** Slack notifications, GitHub PR linking on tasks.
4. **Time tracking & Gantt:** effort estimates vs actuals; timeline view.
5. **Search:** full-text search across tasks/comments (Mongo text index first, then a dedicated engine if needed).
6. **Audit log & activity export:** workspace-level audit trail for Admins.
7. **Offline-tolerant board:** queue mutations while offline, sync on reconnect.
8. **Public API + webhooks:** API keys per workspace, outbound webhooks for task events.
9. **Mobile app:** React Native reusing `@teamflow/shared` schemas/types.
10. **Scale hardening:** read replicas, per-tenant rate limits, sharding discussion (see [ARCHITECTURE.md](./ARCHITECTURE.md#scaling-path)).

---

## Further reading in this repo

- [ARCHITECTURE.md](./ARCHITECTURE.md) — every major decision with options considered, trade-offs, diagrams, RBAC matrix, token rotation flow, scaling path.
- [INTERVIEW_NOTES.md](./INTERVIEW_NOTES.md) — how each flow works in TeamFlow, likely interview Q&A, 60-second pitch, v2 improvements.
- [01-figma-design-brief.md](./01-figma-design-brief.md) — product/design brief and screen list.


## Logs
Dev terminal shows one concise line per API request (`12:01:03 INFO GET /api/v1/... 200 12ms`) — no request/response dumps, headers, cookies or bodies are ever logged. Production emits structured JSON. Set `LOG_LEVEL=warn` in `apps/api/.env` to silence routine request lines.
