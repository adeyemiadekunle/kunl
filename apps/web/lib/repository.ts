import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api, unwrap, type Schemas } from "./api";
import type { Scope } from "./issues";

export type ConnectedRepository = Schemas["ConnectedRepoRead"];
export type RepoBranches = Schemas["RepoBranchesRead"];

const path = (scope: Scope) => ({ workspace_id: scope.workspaceId, project_id: scope.projectId });

export function useConnectedRepository(scope: Scope | undefined, enabled = true) {
  return useQuery({
    queryKey: ["project-repository", scope?.workspaceId, scope?.projectId],
    enabled: Boolean(scope && enabled),
    queryFn: () => unwrap(api.GET("/v1/workspaces/{workspace_id}/projects/{project_id}/repository", { params: { path: path(scope!) } })),
  });
}

export function useProjectBranches(scope: Scope | undefined, enabled = true) {
  return useQuery({
    queryKey: ["project-repository-branches", scope?.workspaceId, scope?.projectId],
    enabled: Boolean(scope && enabled),
    staleTime: 60_000,
    queryFn: () => unwrap(api.GET("/v1/workspaces/{workspace_id}/projects/{project_id}/repository/branches", { params: { path: path(scope!) } })),
  });
}

export function useUpdateProjectBranch(scope: Scope | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (defaultBranch: string) =>
      unwrap(
        api.PATCH("/v1/workspaces/{workspace_id}/projects/{project_id}/repository/branch", {
          params: { path: path(scope!) },
          body: { default_branch: defaultBranch },
        }),
      ),
    onSuccess: async () => {
      if (!scope) return;
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["project-repository", scope.workspaceId, scope.projectId] }),
        queryClient.invalidateQueries({ queryKey: ["project-repository-branches", scope.workspaceId, scope.projectId] }),
        queryClient.invalidateQueries({ queryKey: ["repo-knowledge", scope.workspaceId, scope.projectId] }),
        queryClient.invalidateQueries({ queryKey: ["project-repo-options", scope.workspaceId] }),
      ]);
    },
  });
}
