import { backend as db } from '@/api/backendClient';

import { useInfiniteQuery } from '@tanstack/react-query';

import { useAuth } from '@/lib/AuthContext';
import { validateTeamResponse, membershipRequestError, retryMembership, membershipRetryDelay } from '@/components/team/teamResponse';

export default function useTeamSnapshotQuery() {
  const { user } = useAuth();
  const query = useInfiniteQuery({
    queryKey: ['workspace-team', user?.id, user?.workspace_id, 'contract-v2'],
    enabled: user?.role === 'admin' && !!user?.workspace_id,
    initialPageParam: null,
    queryFn: async ({ pageParam }) => {
      try {
        const payload = { limit: 100, ...(pageParam ? { cursor: pageParam } : {}) };
        return validateTeamResponse(await db.functions.invoke('getWorkspaceTeam', payload), user.workspace_id);
      } catch (cause) {
        const error = membershipRequestError(cause);
        console.error('[Workspace members]', { status: error.status, message: error.message, operation: error.operation, requestId: error.requestId });
        throw error;
      }
    },
    getNextPageParam: lastPage => lastPage.nextCursor || undefined,
    retry: retryMembership,
    retryDelay: membershipRetryDelay,
    staleTime: 15000,
    // Poll the first page only; realtime invalidation handles changes after additional pages load.
    refetchInterval: query => (query.state.data?.pages?.length || 0) > 1 ? false : 30000,
    refetchOnWindowFocus: true,
  });

  const pages = query.data?.pages || [];
  const firstPage = pages[0];
  const data = firstPage ? { ...firstPage, members: pages.flatMap(page => page.members) } : undefined;
  const missingWorkspace = user?.role === 'admin' && !user?.workspace_id;
  const error = missingWorkspace ? Object.assign(new Error('Your account is not linked to a workspace.'), { status: 409 }) : query.error;
  const retrying = query.isFetching && query.failureCount > 0 && !query.isFetchingNextPage;

  return {
    ...query,
    error,
    data: error || retrying ? undefined : data,
    isPending: !missingWorkspace && (query.isLoading || retrying),
    retryAttempt: query.failureCount,
    loadMore: query.fetchNextPage,
    hasMore: query.hasNextPage,
    isLoadingMore: query.isFetchingNextPage,
  };
}
