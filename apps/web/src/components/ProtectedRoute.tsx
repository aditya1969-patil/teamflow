import { useEffect, useState } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAppDispatch, useAppSelector } from '@/store';
import { useRefreshMutation, useGetWorkspacesQuery } from '@/store/api';
import { setCredentials, setAuthStatus } from '@/store/authSlice';
import { Skeleton } from '@/components/ui/skeleton';

/** Set when the user explicitly chooses "Go to dashboard" on onboarding. */
export const ONBOARDING_SKIP_KEY = 'tf-onboarding-skipped';

export function ProtectedRoute() {
  const dispatch = useAppDispatch();
  const location = useLocation();
  const { accessToken, status } = useAppSelector((s) => s.auth);
  const [refresh] = useRefreshMutation();
  const [checking, setChecking] = useState(!accessToken);
  useEffect(() => {
    if (accessToken) { setChecking(false); return; }
    let cancelled = false;
    (async () => {
      try {
        const res = await refresh().unwrap();
        if (!cancelled) dispatch(setCredentials(res));
      } catch { if (!cancelled) dispatch(setAuthStatus('unauthenticated')); }
      finally { if (!cancelled) setChecking(false); }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const { data: workspaces, isLoading: wsLoading } = useGetWorkspacesQuery(undefined, { skip: !accessToken });
  // Once the user has a workspace, forget any earlier skip so a later
  // zero-workspace state (e.g. deleting the only workspace) onboards again.
  useEffect(() => {
    if (workspaces && workspaces.length > 0) sessionStorage.removeItem(ONBOARDING_SKIP_KEY);
  }, [workspaces]);
  if (checking || (accessToken && wsLoading)) {
    return <div className="flex min-h-screen items-center justify-center p-6"><div className="w-full max-w-sm space-y-3"><Skeleton className="h-8 w-40" /><Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-2/3" /></div></div>;
  }
  if (!accessToken || status === 'unauthenticated') return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  // Fresh zero-workspace users land on onboarding first, but choosing
  // "Go to dashboard" there must reach the dashboard empty state (BUG-7)
  // instead of looping back here.
  const onboardingSkipped = sessionStorage.getItem(ONBOARDING_SKIP_KEY) === '1';
  if (workspaces && workspaces.length === 0 && !onboardingSkipped && !location.pathname.startsWith('/onboarding')) return <Navigate to="/onboarding/create-workspace" replace />;
  return <Outlet />;
}
