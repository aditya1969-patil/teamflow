import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { BoardPage } from '@/pages/BoardPage';
import { ConfirmProvider } from '@/components/ConfirmProvider';
import type { TaskDTO } from '@/lib/types';

const { task, project, mutation } = vi.hoisted(() => {
  const task: TaskDTO = {
    id: 't1', projectId: 'p1', workspaceId: 'w1', title: 'Build the board', description: 'Details here',
    status: 'todo', priority: 'high', assignees: [{ id: 'u1', name: 'Alex Rivera', email: 'alex@test.dev' }],
    labels: [], position: 1000, subtasks: [], commentCount: 0, attachmentCount: 0, createdBy: 'u1',
    completedAt: null, completedBy: null, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  };
  const project = { id: 'p1', workspaceId: 'w1', name: 'Website', description: '', color: '#6366f1', status: 'active', memberIds: ['u1'], members: [{ id: 'u1', name: 'Alex Rivera', email: 'alex@test.dev' }] };
  const mutation = () => [vi.fn(() => ({ unwrap: () => Promise.resolve({}) })), { isLoading: false }];
  return { task, project, mutation };
});

vi.mock('@/store/api', () => ({
  useGetProjectQuery: () => ({ data: project, isError: false, error: undefined, refetch: vi.fn() }),
  useGetMembersQuery: () => ({ data: [{ id: 'm1', role: 'owner', user: { id: 'u1', name: 'Alex Rivera', email: 'alex@test.dev' } }] }),
  useGetTasksQuery: () => ({ data: { items: [task], page: 1, limit: 20, total: 1, totalPages: 1 }, isLoading: false }),
  useMoveTaskMutation: mutation,
  useGetTaskQuery: () => ({ data: task, isFetching: false }),
  useUpdateTaskMutation: mutation,
  useDeleteTaskMutation: mutation,
  useToggleSubtaskMutation: mutation,
  useGetCommentsQuery: () => ({ data: [] }),
  useAddCommentMutation: mutation,
  useDeleteCommentMutation: mutation,
  useGetAttachmentsQuery: () => ({ data: [] }),
  useUploadAttachmentMutation: mutation,
  useDeleteAttachmentMutation: mutation,
  useGetProjectActivityQuery: () => ({ data: { items: [], page: 1, limit: 20, total: 0, totalPages: 0 } }),
  useCreateTaskMutation: mutation,
  useUpdateProjectMutation: mutation,
  openAttachment: vi.fn(() => Promise.resolve()),
}));
vi.mock('@/hooks/useWorkspace', () => ({
  useActiveWorkspace: () => ({ workspaces: [{ id: 'w1', name: 'Acme', myRole: 'owner' }], active: { id: 'w1', name: 'Acme', myRole: 'owner' }, activeId: 'w1', isLoading: false, myRole: 'owner', refetch: vi.fn() }),
}));
vi.mock('@/store', () => ({
  useAppSelector: (sel: (s: unknown) => unknown) => sel({ auth: { user: { id: 'u1', name: 'Alex Rivera', email: 'alex@test.dev' }, accessToken: 'token' }, ui: { onlineUserIds: [], hiddenTaskIds: [], hiddenCommentIds: [] } }),
  useAppDispatch: () => vi.fn(),
}));

function LocationProbe() {
  const loc = useLocation();
  return <div data-testid="location">{loc.pathname}{loc.search}</div>;
}

function renderBoard(entry: string) {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <ConfirmProvider>
        <LocationProbe />
        <Routes><Route path="/app/projects/:projectId" element={<BoardPage />} /></Routes>
      </ConfirmProvider>
    </MemoryRouter>,
  );
}

describe('BoardPage ?task= deep link (BUG-2)', () => {
  it('opens the task drawer from the ?task= param and clears it on close', async () => {
    renderBoard('/app/projects/p1?task=t1');
    expect(await screen.findByRole('dialog', { name: 'Task details' })).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('/app/projects/p1?task=t1');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog', { name: 'Task details' })).not.toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('/app/projects/p1');
    expect(screen.getByTestId('location')).not.toHaveTextContent('task=');
  });

  it('clears the param when the task does not exist', async () => {
    renderBoard('/app/projects/p1?task=missing');
    expect(await screen.findByText('Build the board')).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Task details' })).not.toBeInTheDocument();
    expect(screen.getByTestId('location')).not.toHaveTextContent('task=');
  });
});
