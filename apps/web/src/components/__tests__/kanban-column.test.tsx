import { render, screen } from '@testing-library/react';
import { DndContext } from '@dnd-kit/core';
import { describe, it, expect, vi } from 'vitest';
import { KanbanColumn } from '@/components/board/KanbanColumn';
import type { TaskDTO } from '@/lib/types';

const task: TaskDTO = { id: 't1', projectId: 'p1', workspaceId: 'w1', title: 'Build the board', status: 'todo', priority: 'high', assignees: [{ id: 'u1', name: 'Alex Rivera', email: 'alex@test.dev' }], labels: ['frontend'], position: 1000, subtasks: [], commentCount: 2, attachmentCount: 0, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
describe('KanbanColumn', () => {
  it('renders the column label, task card, and count', () => {
    render(<DndContext><KanbanColumn status="todo" label="To Do" tasks={[task]} onAddTask={vi.fn()} onTaskClick={vi.fn()} /></DndContext>);
    expect(screen.getByText('To Do')).toBeInTheDocument();
    expect(screen.getByText('Build the board')).toBeInTheDocument();
    expect(screen.getByText('high')).toBeInTheDocument();
    expect(screen.getByText('frontend')).toBeInTheDocument();
  });
  it('shows an empty state when there are no tasks', () => {
    render(<DndContext><KanbanColumn status="done" label="Done" tasks={[]} onAddTask={vi.fn()} onTaskClick={vi.fn()} /></DndContext>);
    expect(screen.getByText(/no tasks here yet/i)).toBeInTheDocument();
  });
});
