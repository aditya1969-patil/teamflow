import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import { logout } from './authSlice';
interface WorkspaceState { activeWorkspaceId: string | null }
const stored = typeof localStorage !== 'undefined' ? localStorage.getItem('teamflow-workspace') : null;
const workspaceSlice = createSlice({
  name: 'workspace', initialState: { activeWorkspaceId: stored } as WorkspaceState,
  reducers: {
    setActiveWorkspace(state, action: PayloadAction<string | null>) {
      state.activeWorkspaceId = action.payload;
      if (action.payload) localStorage.setItem('teamflow-workspace', action.payload); else localStorage.removeItem('teamflow-workspace');
    },
  },
  extraReducers: (builder) => {
    // BUG-5: never carry a previous account's workspace into the next session.
    builder.addCase(logout, (state) => { state.activeWorkspaceId = null; localStorage.removeItem('teamflow-workspace'); });
  },
});
export const { setActiveWorkspace } = workspaceSlice.actions;
export default workspaceSlice.reducer;
