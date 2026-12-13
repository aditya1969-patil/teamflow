import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import type { UserDTO } from '@/lib/types';
interface AuthState { user: UserDTO | null; accessToken: string | null; status: 'idle' | 'loading' | 'authenticated' | 'unauthenticated' }
const initialState: AuthState = { user: null, accessToken: null, status: 'idle' };
const authSlice = createSlice({
  name: 'auth', initialState,
  reducers: {
    setCredentials(state, action: PayloadAction<{ user: UserDTO; accessToken: string }>) { state.user = action.payload.user; state.accessToken = action.payload.accessToken; state.status = 'authenticated'; },
    setUser(state, action: PayloadAction<UserDTO>) { state.user = action.payload; state.status = 'authenticated'; },
    setAccessToken(state, action: PayloadAction<string>) { state.accessToken = action.payload; },
    setAuthStatus(state, action: PayloadAction<AuthState['status']>) { state.status = action.payload; },
    logout(state) { state.user = null; state.accessToken = null; state.status = 'unauthenticated'; },
  },
});
export const { setCredentials, setUser, setAccessToken, setAuthStatus, logout } = authSlice.actions;
export default authSlice.reducer;
