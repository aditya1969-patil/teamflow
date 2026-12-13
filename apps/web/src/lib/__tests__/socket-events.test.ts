import { describe, expect, it, vi } from 'vitest';
import { registerSocketInvalidationHandlers, tagsForSocketEvent } from '@/lib/socketEvents';

describe('socket invalidation map', () => {
  it('invalidates Member/Invite for invite and member events (Team page live update)', () => {
    for (const event of ['invite:created', 'invite:revoked', 'invite:accepted', 'member:joined', 'member:removed']) {
      const tags = tagsForSocketEvent(event);
      expect(tags, event).toContain('Member');
      expect(tags, event).toContain('Invite');
      expect(tags, event).toContain('Billing');
    }
    for (const event of ['member:updated', 'member:role-changed']) {
      expect(tagsForSocketEvent(event), event).toContain('Member');
    }
  });

  it('invalidates Project/Dashboard/Billing for project events and Billing for billing events', () => {
    for (const event of ['project:created', 'project:updated', 'project:deleted']) {
      const tags = tagsForSocketEvent(event);
      expect(tags, event).toContain('Project');
      expect(tags, event).toContain('Dashboard');
      expect(tags, event).toContain('Billing');
    }
    expect(tagsForSocketEvent('billing:updated')).toContain('Billing');
    expect(tagsForSocketEvent('activity:new')).toEqual(expect.arrayContaining(['Dashboard', 'Activity']));
    expect(tagsForSocketEvent('unknown:event')).toBeNull();
  });

  it('registers a handler per event that dispatches invalidateTags with the mapped tags', () => {
    const handlers = new Map<string, (payload: unknown) => void>();
    const socket = { on: vi.fn((event: string, handler: (payload: unknown) => void) => { handlers.set(event, handler); }) };
    const dispatch = vi.fn();
    const invalidateTags = vi.fn((tags: string[]) => ({ type: 'api/invalidateTags', payload: tags }));

    registerSocketInvalidationHandlers(socket, dispatch, invalidateTags);

    expect(handlers.has('invite:created')).toBe(true);
    expect(handlers.has('member:role-changed')).toBe(true);
    expect(handlers.has('billing:updated')).toBe(true);

    handlers.get('invite:created')?.({ workspaceId: 'w1' });
    expect(invalidateTags).toHaveBeenCalledWith(expect.arrayContaining(['Member', 'Invite']));
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: 'api/invalidateTags' }));

    handlers.get('billing:updated')?.({ workspaceId: 'w1' });
    expect(invalidateTags).toHaveBeenLastCalledWith(expect.arrayContaining(['Billing']));
  });
});
