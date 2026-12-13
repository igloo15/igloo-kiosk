import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { queryKeys, useJob } from "@/lib/queries";

export type ActiveJob = { id: string; title: string };

/** Live output of a background job (for example, an apt upgrade). */
export function JobCard({ job }: { job: ActiveJob }) {
  const query = useJob(job.id);
  const queryClient = useQueryClient();
  const status = query.data?.status;

  useEffect(() => {
    if (status && status !== "running") {
      queryClient.invalidateQueries({ queryKey: queryKeys.status });
    }
  }, [status, queryClient]);

  const lines = query.data?.lines ?? [];

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between space-y-0">
        <CardTitle>{job.title}</CardTitle>
        {status === "running" && (
          <Badge variant="secondary" className="gap-1.5">
            <Loader2 className="size-3 animate-spin" /> running
          </Badge>
        )}
        {status === "succeeded" && <Badge variant="success">succeeded</Badge>}
        {status === "failed" && <Badge variant="destructive">failed</Badge>}
      </CardHeader>
      <CardContent>
        <pre className="max-h-80 overflow-auto whitespace-pre-wrap rounded-md border bg-background p-3 font-mono text-xs">
          {lines.length ? lines.join("\n") : "Starting..."}
        </pre>
      </CardContent>
    </Card>
  );
}
