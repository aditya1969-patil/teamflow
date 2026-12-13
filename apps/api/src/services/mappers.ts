// DTO mappers: the ONLY place Mongoose docs become API DTOs (keeps _id/__v/passwordHash out).
interface AnyDoc extends Record<string, unknown> { _id: unknown; createdAt?: Date; updatedAt?: Date }
const iso = (d?: Date | null) => (d ? new Date(d).toISOString() : null);
const id = (v: unknown) => String(v);

export function userDTO(u: AnyDoc) {
  // Legacy users predate OTP registration: emailVerified=false/missing with no
  // pending registration means "grandfathered", reported as verified so the
  // UI never nags them. Only a pending OTP registration reads unverified.
  const emailVerified = u.emailVerified === true || u.registrationPending !== true;
  return { id: id(u._id), name: u.name as string, email: u.email as string, avatarUrl: (u.avatarUrl as string) ?? null, emailVerified, createdAt: iso(u.createdAt) ?? '' };
}
export function workspaceDTO(w: AnyDoc, myRole?: string, memberCount?: number) {
  return { id: id(w._id), name: w.name as string, slug: w.slug as string, ownerId: id(w.owner), ...(myRole ? { myRole } : {}), ...(memberCount !== undefined ? { memberCount } : {}), plan: (w.plan as string) ?? 'starter', planStatus: (w.planStatus as string) ?? 'active', currentPeriodEnd: iso(w.currentPeriodEnd as Date), createdAt: iso(w.createdAt) ?? '', updatedAt: iso(w.updatedAt) ?? '' };
}
export function paymentDTO(pay: AnyDoc) {
  return { id: id(pay._id), workspaceId: id(pay.workspace), razorpayOrderId: pay.razorpayOrderId as string, razorpayPaymentId: (pay.razorpayPaymentId as string) ?? null, amount: pay.amount as number, currency: (pay.currency as string) ?? 'INR', status: pay.status as string, plan: (pay.plan as string) ?? 'pro', createdAt: iso(pay.createdAt) ?? '' };
}
export function memberDTO(m: AnyDoc) {
  const u = m.user as AnyDoc;
  const user = { id: id(u?._id ?? m.user), name: (u?.name as string) ?? '', email: (u?.email as string) ?? '', avatarUrl: (u?.avatarUrl as string) ?? null };
  return { id: id(m._id), workspaceId: id(m.workspace), userId: user.id, name: user.name, email: user.email, avatarUrl: user.avatarUrl, user, role: m.role as string, joinedAt: iso(m.createdAt) ?? '' };
}
export function inviteDTO(i: AnyDoc) {
  return { id: id(i._id), workspaceId: id(i.workspace), email: i.email as string, role: i.role as string, status: i.status as string, expiresAt: iso(i.expiresAt as Date) ?? '', createdAt: iso(i.createdAt) ?? '' };
}
export function projectDTO(p: AnyDoc, taskCounts?: { total: number; done: number }) {
  const rawMembers = (p.members as unknown[]) ?? [];
  const joinedLookup = new Map<string, string>();
  for (const entry of ((p.memberJoinedAt as AnyDoc[]) ?? [])) {
    joinedLookup.set(id(entry.user), iso(entry.joinedAt as Date) ?? '');
  }
  const fallbackJoined = iso(p.createdAt) ?? '';
  const members: { id: string; name: string; email: string; avatarUrl: string | null; joinedAt: string }[] = rawMembers.map((m) => {
    const doc = m && typeof m === 'object' && 'name' in (m as object) ? (m as AnyDoc) : null;
    const memberId = id(doc?._id ?? m);
    return {
      id: memberId,
      name: (doc?.name as string) ?? '',
      email: (doc?.email as string) ?? '',
      avatarUrl: (doc?.avatarUrl as string) ?? null,
      joinedAt: joinedLookup.get(memberId) || fallbackJoined,
    };
  });
  const deduped = [...new Map(members.map((m) => [m.id, m])).values()];
  members.length = 0; members.push(...deduped);
  // The creator is always a project member, even on legacy docs whose
  // members array does not list them. When createdBy is populated (service
  // layer guarantees this + batch-hydrates any gaps), the appended entry
  // carries the creator's real name/email/avatar — never blanks.
  const creatorDoc = p.createdBy && typeof p.createdBy === 'object' && 'name' in (p.createdBy as object) ? (p.createdBy as AnyDoc) : null;
  const creatorId = id(creatorDoc?._id ?? p.createdBy);
  if (creatorId && creatorId !== 'undefined' && !members.some((m) => m.id === creatorId)) {
    members.push({
      id: creatorId,
      name: (creatorDoc?.name as string) ?? '',
      email: (creatorDoc?.email as string) ?? '',
      avatarUrl: (creatorDoc?.avatarUrl as string) ?? null,
      joinedAt: joinedLookup.get(creatorId) || fallbackJoined,
    });
  }
  return { id: id(p._id), workspaceId: id(p.workspace), name: p.name as string, description: (p.description as string) ?? '', color: (p.color as string) ?? '#6366f1', status: p.status as string, visibility: (p.visibility === 'private' ? 'private' : 'public') as 'public' | 'private', dueDate: iso(p.dueDate as Date), memberIds: members.map((m) => m.id), members, createdBy: creatorId, ...(taskCounts ? { taskCounts, taskCount: taskCounts.total, completedCount: taskCounts.done, progress: taskCounts.total ? Math.round((taskCounts.done / taskCounts.total) * 100) : 0 } : {}), createdAt: iso(p.createdAt) ?? '', updatedAt: iso(p.updatedAt) ?? '' };
}
export function assigneeDTO(u: AnyDoc) { return { id: id(u._id), name: u.name as string, email: u.email as string, avatarUrl: (u.avatarUrl as string) ?? null }; }
export function taskDTO(t: AnyDoc, counts = { commentCount: 0, attachmentCount: 0 }) {
  const assigneesRaw = (t.assignees as unknown[]) ?? [];
  const assignees = assigneesRaw.filter((a) => a && typeof a === 'object' && 'name' in (a as object)).map((a) => assigneeDTO(a as AnyDoc));
  const assigneeIds = assigneesRaw.map((a) => id((a as AnyDoc)?._id ?? a));
  const cb = t.completedBy as AnyDoc | null | undefined;
  const completedBy = cb
    ? { id: id(typeof cb === 'object' ? (cb._id ?? cb) : cb), name: (typeof cb === 'object' ? (cb.name as string) : '') ?? '' }
    : null;
  return {
    id: id(t._id), workspaceId: id(t.workspace), projectId: id(t.project), title: t.title as string,
    description: (t.description as string) ?? '', status: t.status as string, priority: t.priority as string,
    position: t.position as number, labels: (t.labels as string[]) ?? [], dueDate: iso(t.dueDate as Date),
    subtasks: ((t.subtasks as AnyDoc[]) ?? []).map((s) => ({ id: id(s._id), title: s.title as string, done: !!s.done })),
    assignees, assigneeIds, createdBy: id(t.createdBy),
    commentCount: counts.commentCount, attachmentCount: counts.attachmentCount,
    completedAt: iso(t.completedAt as Date), completedBy,
    completionHistory: ((t.completionHistory as AnyDoc[]) ?? []).map((h) => {
      const by = h.by as AnyDoc | null | undefined;
      return {
        action: h.action as 'completed' | 'reopened',
        by: { id: id(by && typeof by === 'object' ? (by._id ?? by) : by), name: (by && typeof by === 'object' ? (by.name as string) : '') ?? '' },
        at: iso(h.at as Date) ?? '',
      };
    }),
    createdAt: iso(t.createdAt) ?? '', updatedAt: iso(t.updatedAt) ?? '',
  };
}
export function commentDTO(c: AnyDoc) {
  const a = c.author as AnyDoc;
  return { id: id(c._id), taskId: id(c.task), workspaceId: id(c.workspace), author: a && typeof a === 'object' && 'name' in a ? assigneeDTO(a) : { id: id(c.author), name: '', email: '' }, body: c.body as string, mentions: ((c.mentions as unknown[]) ?? []).map(id), createdAt: iso(c.createdAt) ?? '', updatedAt: iso(c.updatedAt) ?? '' };
}
export function attachmentDTO(a: AnyDoc) {
  const up = a.uploadedBy as AnyDoc;
  const uploader = up && typeof up === 'object' && 'name' in up ? assigneeDTO(up) : { id: id(a.uploadedBy), name: '', email: '' };
  // url is always the authenticated download path — raw storage URLs
  // (local /uploads or Cloudinary) are never exposed to clients.
  return { id: id(a._id), taskId: id(a.task), workspaceId: id(a.workspace), fileName: a.fileName as string, url: `/api/v1/attachments/${id(a._id)}/download`, mimeType: a.mimeType as string, size: a.size as number, uploadedBy: uploader, uploadedById: uploader.id, createdAt: iso(a.createdAt) ?? '' };
}
export function notificationDTO(n: AnyDoc) {
  const meta = (n.metadata as Record<string, unknown>) ?? {};
  return { id: id(n._id), userId: id(n.user), workspaceId: n.workspace ? id(n.workspace) : null, type: n.type as string, title: n.title as string, body: (n.body as string) ?? '', message: (n.body as string) || (n.title as string), taskId: (meta.taskId as string) ?? undefined, projectId: (meta.projectId as string) ?? undefined, link: (n.link as string) ?? null, read: !!n.read, metadata: meta, createdAt: iso(n.createdAt) ?? '' };
}
export function activityDTO(a: AnyDoc) {
  const actor = a.actor as AnyDoc;
  return { id: id(a._id), workspaceId: id(a.workspace), projectId: a.project ? id(a.project) : null, taskId: a.task ? id(a.task) : null, actor: actor && typeof actor === 'object' && 'name' in actor ? assigneeDTO(actor) : { id: id(a.actor), name: '', email: '' }, action: a.action as string, message: a.message as string, visibility: ((a.visibility as string) === 'audit' ? 'audit' : 'project') as 'project' | 'audit', metadata: (a.metadata as Record<string, unknown>) ?? {}, createdAt: iso(a.createdAt) ?? '' };
}
