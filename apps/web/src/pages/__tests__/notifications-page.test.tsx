import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NotificationsPage } from '@/pages/NotificationsPage';
import type { NotificationDTO } from '@/lib/types';

const mocks = vi.hoisted(() => ({
  notifications: [] as NotificationDTO[],
  markRead: vi.fn(() => ({ unwrap: () => Promise.resolve() })),
}));

vi.mock('@/store/api', () => ({
  useGetNotificationsQuery: () => ({ data: { items: mocks.notifications, page: 1, limit: 20, total: mocks.notifications.length, totalPages: 1 }, isLoading: false }),
  useMarkNotificationReadMutation: () => [mocks.markRead],
  useMarkAllNotificationsReadMutation: () => [vi.fn(() => ({ unwrap: () => Promise.resolve() })), { isLoading: false }],
  useAcceptInviteNotificationMutation: () => [vi.fn(() => ({ unwrap: () => Promise.resolve({ id: 'w1', name: 'WS' }) })), { isLoading: false }],
  useDeclineInviteNotificationMutation: () => [vi.fn(() => ({ unwrap: () => Promise.resolve({ declined: true }) })), { isLoading: false }],
}));
vi.mock('react-redux', () => ({ useDispatch: () => vi.fn() }));

function LocationProbe() {
  const loc = useLocation();
  return <div data-testid="location">{loc.pathname}{loc.search}</div>;
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/app/notifications']}>
      <LocationProbe />
      <Routes>
        <Route path="/app/notifications" element={<NotificationsPage />} />
        <Route path="/app/projects/:projectId" element={<div>Board</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

const base: NotificationDTO = { id: 'n1', title: 'You were assigned a task', message: 'Build the board', body: 'Build the board', read: false, createdAt: new Date().toISOString() };

describe('NotificationsPage deep links (BUG-2)', () => {
  beforeEach(() => { mocks.markRead.mockClear(); });

  it('marks read and navigates to the task deep link from metadata', () => {
    mocks.notifications = [{ ...base, metadata: { taskId: 't9', projectId: 'p9' }, link: '/projects/p9?task=t9' }];
    renderPage();
    fireEvent.click(screen.getByText(/You were assigned a task/));
    expect(mocks.markRead).toHaveBeenCalledWith('n1');
    expect(screen.getByTestId('location')).toHaveTextContent('/app/projects/p9?task=t9');
  });

  it('repairs old link-only notifications by parsing the stored link', () => {
    mocks.notifications = [{ ...base, id: 'n2', metadata: {}, link: '/projects/p7?task=t7' }];
    renderPage();
    fireEvent.click(screen.getByText(/You were assigned a task/));
    expect(screen.getByTestId('location')).toHaveTextContent('/app/projects/p7?task=t7');
  });
});
