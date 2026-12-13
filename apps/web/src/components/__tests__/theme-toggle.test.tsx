import { render, screen, fireEvent } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { describe, it, expect, beforeEach } from 'vitest';
import uiReducer from '@/store/uiSlice';
import authReducer from '@/store/authSlice';
import workspaceReducer from '@/store/workspaceSlice';
import { ThemeToggle } from '@/components/ThemeToggle';

function renderToggle() {
  const store = configureStore({ reducer: { ui: uiReducer, auth: authReducer, workspace: workspaceReducer } });
  return render(<Provider store={store}><ThemeToggle /></Provider>);
}
describe('ThemeToggle', () => {
  beforeEach(() => { localStorage.clear(); document.documentElement.classList.remove('dark'); });
  it('toggles the dark class on the document element', () => {
    renderToggle();
    const btn = screen.getByRole('button', { name: /toggle theme/i });
    fireEvent.click(btn);
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(localStorage.getItem('teamflow-theme')).toBe('dark');
    fireEvent.click(btn);
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(localStorage.getItem('teamflow-theme')).toBe('light');
  });
});
