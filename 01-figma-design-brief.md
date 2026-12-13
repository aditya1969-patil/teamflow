# Project 1 — TeamFlow (Team Project Management SaaS)
## Figma Design Brief — ready for design generation & your approval

**Stage in your workflow:** Step 2 of 5 — Figma design (after project finalization, before architecture/code)
**Finalized:** 2026-12-09 — Project 1 of your trio (1 Team SaaS, 5 Coaching LMS, 6 Housing Society; 7 Local Services saved for later)
**Your approval needed on:** app name, visual style, screen list below. Nothing moves to architecture/code until you approve this design.

---

## 1. Product in one line
A workspace where a small team or freelancer group stops managing work on WhatsApp and instead plans projects on a shared Kanban board with real-time updates, roles, comments, and deadlines.

**Primary users:** Owner (creates workspace, billing/admin), Admin (manages members/projects), Member (works on assigned tasks).
**Real-world pain it solves:** tasks lost in chat threads, no single view of who is doing what, missed deadlines, no history of decisions.

## 2. Visual direction (proposed — approve or change)
- **Name:** TeamFlow (alternatives if you prefer: TaskNest, WorkLoop, Sprintly)
- **Theme:** Light, clean SaaS. White surfaces, slate text, indigo primary accent, subtle borders, 8px radius, soft shadows only on cards/modals.
- **Typography:** Inter (headings semibold, body regular). Clear size scale: 28/20/16/14/12.
- **Layout:** Left sidebar navigation (collapsible), top bar with search + notifications + avatar, content max-width fluid for board views.
- **Density:** Comfortable — this must look like a real product a team would use daily, not a landing-page demo.
- **Responsive:** Desktop-first for board; tablet collapses sidebar to icons; mobile stacks board columns vertically with bottom navigation.
- **Dark mode:** Design tokens structured so dark mode can be added later; not in v1 screens.

## 3. Screens to design (v1)

### Public / Auth
1. **Landing page** — hero, 3 feature blocks (Boards, Real-time, Roles), product screenshot area, pricing teaser (Free/Pro), CTA to register.
2. **Register** — name, email, password, workspace name; validation + error states.
3. **Login** — email/password, forgot-password link, error state.
4. **Forgot / Reset password** — email entry, success state, new-password form.
5. **Invite accept** — invited-by info, join workspace button, expired-invite state.

### Onboarding
6. **Create workspace** — workspace name, logo initial/color picker, invite members by email (skippable), finish → dashboard.

### App shell
7. **Dashboard** — "My tasks due today/this week", overdue highlights, recent activity feed, projects summary cards, empty state for new user.
8. **Projects list** — grid/list toggle, search, filter by status, create-project modal, project card (progress bar, members, deadline).
9. **Project board (core screen)** — Kanban columns: To Do / In Progress / Review / Done. Drag-and-drop cards. Card shows title, priority chip, assignee avatar, due date, comment/attachment counts, labels. Add-task inline per column. Board filters (assignee, priority, label) + search.
10. **Task detail (slide-over panel)** — title, description editor, status, priority, assignees, due date, labels, subtasks checklist with progress, attachments list + upload, comments thread with mentions, activity history tab.
11. **Calendar view** — month view of tasks by due date, click date → task list, overdue in red.
12. **Team members** — member table with role badges, invite modal, role change (Owner/Admin/Member), remove member, pending invites section.
13. **Analytics** — tasks completed per week (bar), tasks by status (donut), workload per member, overdue count. Date-range selector.
14. **Notifications** — dropdown + full page: mentions, assignments, due-soon, comments; mark read/all-read; empty state.
15. **Settings** — profile (name, avatar, password), workspace settings (name, danger zone: delete workspace — Owner only), notification preferences toggles.

## 4. Core user flows (design must show these end-to-end)
1. **First run:** Register → create workspace → invite teammate (optional) → create first project → add first task → board.
2. **Daily work:** Login → dashboard (my due tasks) → open board → drag task to In Progress → open task → comment → teammate sees it live.
3. **Team management:** Owner invites member → member accepts via email link → appears in members list → Owner promotes to Admin.
4. **Deadline rescue:** Dashboard shows overdue → filter board by assignee → reassign task → notification sent.

## 5. Components & states to include in Figma
- Buttons (primary/secondary/danger/ghost), inputs with error/helper text, selects, date picker, avatar stack, priority & label chips, task card, column header, modal, slide-over, toast, dropdown menu, table row, empty states (no projects / no tasks / no notifications), loading skeletons for board & dashboard, confirmation dialog for destructive actions (delete task/project/member).
- **Role-based visibility:** Member view hides member-management and workspace-delete controls — design both Owner and Member variants of Team & Settings screens. This is a key interview talking point.

## 6. Deliberately OUT of v1 design (to keep Project 1 finishable)
Time tracking, Gantt charts, automations/rules, integrations (Slack/GitHub), paid billing checkout, mobile app screens. These can be "v2" talking points in interviews — showing you scoped an MVP is itself a senior signal.

## 7. What this design must prove in interviews
- Multi-tenant workspaces with data isolation (design shows workspace switching context)
- RBAC: Owner/Admin/Member with visibly different permissions
- Real-time collaboration surface (board updates, comments, notifications)
- Complex state: drag-and-drop board, filters, subtask progress

## 8. Your decision (one reply)
Reply with any of:
- **"Approved, build the design"** → design prototype is generated next, screen by screen for your review
- **Name/style change:** e.g. "Name: TaskNest, dark theme" 
- **Screen changes:** add/remove any screen above
