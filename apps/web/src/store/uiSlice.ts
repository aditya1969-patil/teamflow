import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
export type Theme = 'light' | 'dark' | 'system';
interface UiState {
  theme: Theme; sidebarCollapsed: boolean; onlineUserIds: string[];
  /** Optimistically hidden while a delete+Undo window is open (see lib/pendingDelete). */
  hiddenTaskIds: string[]; hiddenCommentIds: string[];
}
function initialTheme(): Theme { const t = typeof localStorage !== 'undefined' ? localStorage.getItem('teamflow-theme') : null; return t === 'dark' || t === 'light' || t === 'system' ? t : 'system'; }
export function applyTheme(theme: Theme) {
  const dark = theme === 'dark' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
}
const uiSlice = createSlice({
  name: 'ui', initialState: { theme: initialTheme(), sidebarCollapsed: false, onlineUserIds: [], hiddenTaskIds: [], hiddenCommentIds: [] } as UiState,
  reducers: {
    setTheme(state, action: PayloadAction<Theme>) { state.theme = action.payload; localStorage.setItem('teamflow-theme', action.payload); applyTheme(action.payload); },
    toggleSidebar(state) { state.sidebarCollapsed = !state.sidebarCollapsed; },
    setOnline(state, action: PayloadAction<string>) { if (!state.onlineUserIds.includes(action.payload)) state.onlineUserIds.push(action.payload); },
    setOnlineUsers(state, action: PayloadAction<string[]>) { state.onlineUserIds = [...new Set(action.payload)]; },
    setOffline(state, action: PayloadAction<string>) { state.onlineUserIds = state.onlineUserIds.filter((id) => id !== action.payload); },
    hideTask(state, action: PayloadAction<string>) { if (!state.hiddenTaskIds.includes(action.payload)) state.hiddenTaskIds.push(action.payload); },
    unhideTask(state, action: PayloadAction<string>) { state.hiddenTaskIds = state.hiddenTaskIds.filter((id) => id !== action.payload); },
    hideComment(state, action: PayloadAction<string>) { if (!state.hiddenCommentIds.includes(action.payload)) state.hiddenCommentIds.push(action.payload); },
    unhideComment(state, action: PayloadAction<string>) { state.hiddenCommentIds = state.hiddenCommentIds.filter((id) => id !== action.payload); },
  },
});
export const { setTheme, toggleSidebar, setOnline, setOnlineUsers, setOffline, hideTask, unhideTask, hideComment, unhideComment } = uiSlice.actions;
export default uiSlice.reducer;
