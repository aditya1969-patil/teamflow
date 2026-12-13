import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { MemberDTO, ProjectDTO } from '@/lib/types';

const updateProject = vi.fn();
vi.mock('@/store/api', () => ({
  useUpdateProjectMutation: () => [updateProject, { isLoading: false }],
}));

import { AssigneePicker } from '@/components/board/AssigneePicker';

const workspaceMembers: MemberDTO[] = [
  { id: 'm1', role: 'owner', user: { id: 'u1', name: 'Alex Rivera', email: 'alex@test.dev' } },
  { id: 'm2', role: 'member', user: { id: 'u2', name: 'Tejas Desai', email: 'tejas@test.dev' } },
];
const project = {
  id: 'p1', workspaceId: 'w1', name: 'Site', memberIds: ['u1'],
  members: [{ id: 'u1', name: 'Alex Rivera', email: 'alex@test.dev', avatarUrl: null }],
} as ProjectDTO;

describe('AssigneePicker', () => {
  beforeEach(() => {
    updateProject.mockReset();
    updateProject.mockReturnValue({ unwrap: () => Promise.resolve({}) });
  });

  it('searching a workspace member not in the project shows them badged with Add to project (admin)', async () => {
    const onChange = vi.fn();
    render(
      <AssigneePicker
        projectId="p1"
        project={project}
        workspaceMembers={workspaceMembers}
        selectedIds={[]}
        onChange={onChange}
        canManageProjectMembers
      />,
    );
    // Empty search shows the full list, project member first.
    expect(screen.getByText('Alex Rivera')).toBeInTheDocument();
    expect(screen.getByText('Tejas Desai')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Search assignees'), { target: { value: 'tejas' } });
    expect(screen.getByText('Tejas Desai')).toBeInTheDocument();
    expect(screen.getByText('Not in project')).toBeInTheDocument();
    expect(screen.queryByText(/No workspace members match/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /add to project/i }));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(['u2']));
    expect(updateProject).toHaveBeenCalledWith({ id: 'p1', memberIds: ['u1', 'u2'] });
  });

  it('member-role user sees non-project members disabled with a hint, no add action', () => {
    render(
      <AssigneePicker
        projectId="p1"
        project={project}
        workspaceMembers={workspaceMembers}
        selectedIds={[]}
        onChange={vi.fn()}
        canManageProjectMembers={false}
      />,
    );
    expect(screen.getByText('Tejas Desai')).toBeInTheDocument();
    expect(screen.getByText('Not in project')).toBeInTheDocument();
    expect(screen.getByText(/ask an admin to add/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /add to project/i })).not.toBeInTheDocument();
    // Project members remain assignable.
    expect(screen.getByRole('button', { name: 'Assign' })).toBeInTheDocument();
  });

  it('no-match message only when no workspace member matches', () => {
    render(
      <AssigneePicker
        projectId="p1"
        project={project}
        workspaceMembers={workspaceMembers}
        selectedIds={[]}
        onChange={vi.fn()}
        canManageProjectMembers
      />,
    );
    fireEvent.change(screen.getByLabelText('Search assignees'), { target: { value: 'zzzz' } });
    expect(screen.getByText(/No workspace members match "zzzz"/)).toBeInTheDocument();
  });
});
