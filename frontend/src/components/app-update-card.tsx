import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Download, GitBranch, Search } from "lucide-react";
import { toast } from "sonner";
import { ConfirmButton } from "@/components/confirm-button";
import type { ActiveJob } from "@/components/job-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import type { Message, Status } from "@/lib/api";
import { queryKeys, useApiMutation, useAppUpdate } from "@/lib/queries";

type Props = { app: Status["app"]; onJob: (job: ActiveJob) => void };

export function AppUpdateCard({ app, onJob }: Props) {
  const queryClient = useQueryClient();
  const [updating, setUpdating] = useState(false);
  const [showLog, setShowLog] = useState(false);
  const log = useAppUpdate(updating);
  const check = useApiMutation<{ job_id: string }>("/api/app/check");
  const update = useApiMutation<Message>("/api/app/update");

  // Finish when the updater reports a result. The page reloads itself on success.
  useEffect(() => {
    const state = log.data;
    if (!updating || !state || state.running || !state.result) return;
    setUpdating(false);
    queryClient.invalidateQueries({ queryKey: queryKeys.status });
    if (state.result === "ok") {
      toast.success("Update installed. Reloading the page...");
      window.setTimeout(() => window.location.reload(), 3000);
    } else {
      toast.error("Update failed. See the log below.");
    }
  }, [updating, log.data, queryClient]);

  const startCheck = () =>
    check.mutate(undefined, {
      onSuccess: (result) => onJob({ id: result.job_id, title: "Checking for app updates" }),
      onError: (error) => toast.error(error.message),
    });

  const startUpdate = () =>
    update.mutate(undefined, {
      onSuccess: () => {
        setShowLog(true);
        setUpdating(true);
      },
      onError: (error) => toast.error(error.message),
    });

  const busy = updating || update.isPending;
  const behind = app.behind;

  let badge;
  if (!app.is_git) badge = <Badge variant="destructive">not a git checkout</Badge>;
  else if (updating) badge = <Badge variant="secondary">updating...</Badge>;
  else if (behind === null) badge = <Badge variant="secondary">not checked</Badge>;
  else if (behind > 0) badge = <Badge variant="warning">{behind} new commit(s)</Badge>;
  else badge = <Badge variant="success">Up to date</Badge>;

  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between space-y-0">
        <div className="space-y-1.5">
          <CardTitle className="flex items-center gap-2">
            <GitBranch className="size-4" /> Kiosk software
          </CardTitle>
          <CardDescription>Update this app from its git repository.</CardDescription>
        </div>
        {badge}
      </CardHeader>
      <CardContent className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2 text-sm">
        <span className="text-muted-foreground">Version</span>
        <span className="font-mono">
          {app.commit ?? "unknown"}
          {app.branch ? ` (${app.branch})` : ""}
        </span>
        <span className="text-muted-foreground">Last checked</span>
        <span>{app.checked_at ? new Date(app.checked_at).toLocaleString() : "never (since last restart)"}</span>
      </CardContent>
      {showLog && log.data && (
        <CardContent className="pt-0">
          <pre className="max-h-80 overflow-auto whitespace-pre-wrap rounded-md border bg-background p-3 font-mono text-xs">
            {log.data.lines.join("\n")}
          </pre>
        </CardContent>
      )}
      <CardFooter>
        <Button variant="outline" onClick={startCheck} disabled={!app.is_git || check.isPending || busy}>
          <Search /> Check for updates
        </Button>
        <ConfirmButton
          label="Update app"
          icon={<Download />}
          variant="default"
          disabled={!app.is_git || !behind || busy}
          title="Update the kiosk software?"
          description="This pulls the latest code, rebuilds the web UI, and restarts the services. The page reloads when it finishes."
          confirmLabel="Update"
          onConfirm={startUpdate}
        />
      </CardFooter>
    </Card>
  );
}
