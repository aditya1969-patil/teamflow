import { useEffect } from 'react';
import { useAppDispatch, useAppSelector } from '@/store';
import { useGetWorkspacesQuery } from '@/store/api';
import { setActiveWorkspace } from '@/store/workspaceSlice';
export function useActiveWorkspace() {
  const dispatch = useAppDispatch();
  const activeId = useAppSelector((s) => s.workspace.activeWorkspaceId);
  const { data: workspaces, isLoading, refetch } = useGetWorkspacesQuery();
  useEffect(() => {
    if (!workspaces) return;
    if (workspaces.length > 0 && (!activeId || !workspaces.find((w) => w.id === activeId))) {
      dispatch(setActiveWorkspace(workspaces[0].id));
    }
    if (workspaces.length === 0 && activeId) {
      dispatch(setActiveWorkspace(null));
    }
  }, [workspaces, activeId, dispatch]);
  const active = workspaces?.find((w) => w.id === activeId) ?? workspaces?.[0];
  return { workspaces: workspaces ?? [], active, activeId: active?.id ?? null, isLoading, myRole: active?.myRole ?? 'member', refetch };
}
