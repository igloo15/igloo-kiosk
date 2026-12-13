import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type Job, type KioskConfig, type Message, type Status, type UpdateState } from "@/lib/api";

export const queryKeys = {
  status: ["status"] as const,
  config: ["config"] as const,
  job: (id: string) => ["job", id] as const,
};

export function useStatus() {
  return useQuery({
    queryKey: queryKeys.status,
    queryFn: () => api<Status>("/api/status"),
    refetchInterval: 10_000,
  });
}

export function useConfig() {
  return useQuery({
    queryKey: queryKeys.config,
    queryFn: () => api<KioskConfig>("/api/config"),
    staleTime: Infinity, // Only the settings form writes this; no background refetches.
  });
}

export function useJob(jobId: string | null) {
  return useQuery({
    queryKey: queryKeys.job(jobId ?? ""),
    queryFn: () => api<Job>(`/api/jobs/${jobId}`),
    enabled: jobId !== null,
    refetchInterval: (query) => (query.state.data?.status === "running" ? 1000 : false),
  });
}

/** Progress of the in-app update. Polled only while an update is in progress. */
export function useAppUpdate(enabled: boolean) {
  return useQuery({
    queryKey: ["app-update"],
    queryFn: () => api<UpdateState>("/api/app/update"),
    enabled,
    refetchInterval: 2000,
    retry: false, // The web service restarts during an update, so errors are expected.
  });
}

/** POST (or PUT) to an API path. Refreshes status afterwards, since most actions change it. */
export function useApiMutation<TResult = Message, TBody = undefined>(
  path: string,
  method: "POST" | "PUT" = "POST",
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body?: TBody) => api<TResult>(path, { method, body }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.status }),
  });
}
