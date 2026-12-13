import { describe, expect, it } from 'vitest';
import {
  apiErrorCode,
  apiRetryAfterSec,
  dueDateMin,
  isPlanLimitError,
  assigneePickerOptions,
  projectMemberOptions,
  todayDateString,
  validateDueDate,
} from '@/lib/utils';
import type { MemberDTO, ProjectDTO } from '@/lib/types';

describe('projectMemberOptions merge', () => {
  const workspaceMembers: MemberDTO[] = [
    { id: 'm1', role: 'owner', user: { id: 'u1', name: 'Alex Rivera', email: 'alex@test.dev', avatarUrl: 'a.png' } },
    { id: 'm2', role: 'member', user: { id: 'u2', name: 'Sam Chen', email: 'sam@test.dev' } },
  ];

  it('fills blank name/email/avatar on project members from the workspace list', () => {
    const project = {
      id: 'p1', workspaceId: 'w1', name: 'Site',
      members: [
        { id: 'u1', name: '', email: '', avatarUrl: null },
        { id: 'u2', name: 'Sam Chen', email: '', avatarUrl: null },
      ],
    } as ProjectDTO;
    const options = projectMemberOptions(project, workspaceMembers);
    expect(options).toEqual([
      expect.objectContaining({ id: 'u1', name: 'Alex Rivera', email: 'alex@test.dev', avatarUrl: 'a.png' }),
      expect.objectContaining({ id: 'u2', name: 'Sam Chen', email: 'sam@test.dev' }),
    ]);
    // Search by name and by email both match the merged rows.
    const q = 'alex@test';
    expect(options.filter((m) => m.name.toLowerCase().includes(q) || m.email.toLowerCase().includes(q))).toHaveLength(1);
  });

  it('falls back to memberIds filtering, then the whole workspace', () => {
    const byIds = { id: 'p1', workspaceId: 'w1', name: 'Site', memberIds: ['u2'] } as ProjectDTO;
    expect(projectMemberOptions(byIds, workspaceMembers).map((m) => m.id)).toEqual(['u2']);
    expect(projectMemberOptions(null, workspaceMembers)).toHaveLength(2);
    expect(projectMemberOptions(null, undefined)).toEqual([]);
  });
});

describe('assigneePickerOptions (workspace-wide search)', () => {
  const workspaceMembers: MemberDTO[] = [
    { id: 'm1', role: 'owner', user: { id: 'u1', name: 'Alex Rivera', email: 'alex@test.dev' } },
    { id: 'm2', role: 'member', user: { id: 'u2', name: 'Tejas Desai', email: 'tejas@test.dev' } },
    { id: 'm3', role: 'member', user: { id: 'u3', name: 'Sam Chen', email: 'sam@test.dev' } },
  ];
  const project = {
    id: 'p1', workspaceId: 'w1', name: 'Site', memberIds: ['u1', 'u3'],
    members: [
      { id: 'u1', name: 'Alex Rivera', email: 'alex@test.dev', avatarUrl: null },
      { id: 'u3', name: 'Sam Chen', email: 'sam@test.dev', avatarUrl: null },
    ],
  } as ProjectDTO;

  it('includes workspace members not in the project, flagged, project members first', () => {
    const options = assigneePickerOptions(project, workspaceMembers);
    expect(options.map((o) => [o.id, o.inProject])).toEqual([['u1', true], ['u3', true], ['u2', false]]);
    // Searching "tejas" now finds the workspace member instead of "no match".
    const q = 'tejas';
    expect(options.filter((m) => m.name.toLowerCase().includes(q) || m.email.toLowerCase().includes(q)))
      .toEqual([expect.objectContaining({ id: 'u2', name: 'Tejas Desai', inProject: false })]);
  });

  it('while the project is loading nobody is marked selectable', () => {
    const options = assigneePickerOptions(undefined, workspaceMembers);
    expect(options).toHaveLength(3);
    expect(options.every((o) => !o.inProject)).toBe(true);
  });
});

describe('due-date validation', () => {
  it('uses today as min for new tasks and keeps an existing past date valid', () => {
    const today = todayDateString();
    expect(dueDateMin(null)).toBe(today);
    expect(dueDateMin('2999-01-01')).toBe(today);
    expect(dueDateMin('2000-01-01')).toBe('2000-01-01');
  });

  it('rejects past and invalid dates, allows empty and today', () => {
    const today = todayDateString();
    expect(validateDueDate('', today)).toBeNull();
    expect(validateDueDate(today, today)).toBeNull();
    expect(validateDueDate('2000-01-01', today)).toMatch(/past/i);
    expect(validateDueDate('2026-02-31', '2000-01-01')).toMatch(/valid/i);
    expect(validateDueDate('not-a-date', today)).toMatch(/valid/i);
    // Existing past date unchanged stays valid against its own min.
    expect(validateDueDate('2000-01-01', dueDateMin('2000-01-01'))).toBeNull();
  });
});

describe('API error helpers', () => {
  it('reads error codes, plan-limit, and OTP retry-after from contract shapes', () => {
    const planLimit = { status: 402, data: { error: { code: 'PLAN_LIMIT', message: 'Upgrade' } } };
    expect(apiErrorCode(planLimit)).toBe('PLAN_LIMIT');
    expect(isPlanLimitError(planLimit)).toBe(true);
    expect(isPlanLimitError({ status: 500, data: { error: { message: 'x' } } })).toBe(false);
    expect(apiErrorCode({ status: 403, data: { error: { code: 'EMAIL_NOT_VERIFIED' } } })).toBe('EMAIL_NOT_VERIFIED');
    expect(apiRetryAfterSec({ status: 429, data: { error: { details: { retryAfterSec: 42 } } } })).toBe(42);
    expect(apiRetryAfterSec({ status: 429, data: {} })).toBeUndefined();
  });
});
