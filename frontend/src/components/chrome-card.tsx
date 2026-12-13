import type { ReactNode } from "react";
import { Chrome, Download, Search } from "lucide-react";
import { toast } from "sonner";
import { ConfirmButton } from "@/components/confirm-button";
import type { ActiveJob } from "@/components/job-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import type { Status } from "@/lib/api";
import { useApiMutation } from "@/lib/queries";

type Props = { chrome: Status["chrome"]; onJob: (job: ActiveJob) => void };

export function ChromeCard({ chrome, onJob }: Props) {
  const check = useApiMutation<{ job_id: string }>("/api/chrome/check");
  const update = useApiMutation<{ job_id: string }>("/api/chrome/update");

  const startJob = (mutation: typeof check, title: string) =>
    mutation.mutate(undefined, {
      onSuccess: (result) => onJob({ id: result.job_id, title }),
      onError: (error) => toast.error(error.message),
    });

  let badge: ReactNode = null;
  if (chrome.update_available) badge = <Badge variant="warning">Update available</Badge>;
  else if (chrome.installed && chrome.candidate) badge = <Badge variant="success">Up to date</Badge>;

  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between space-y-0">
        <div className="space-y-1.5">
          <CardTitle className="flex items-center gap-2">
            <Chrome className="size-4" /> Google Chrome
          </CardTitle>
          <CardDescription>The browser that shows the kiosk page.</CardDescription>
        </div>
        {badge}
      </CardHeader>
      <CardContent className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2 text-sm">
        <span className="text-muted-foreground">Installed</span>
        <span className="font-mono">{chrome.installed ?? "not installed"}</span>
        <span className="text-muted-foreground">Latest available</span>
        <span className="font-mono">{chrome.candidate ?? "unknown, run Check for updates"}</span>
        <span className="text-muted-foreground">Last checked</span>
        <span>{chrome.checked_at ? new Date(chrome.checked_at).toLocaleString() : "never (since last restart)"}</span>
      </CardContent>
      <CardFooter>
        <Button variant="outline" onClick={() => startJob(check, "Checking for Chrome updates")} disabled={check.isPending}>
          <Search /> Check for updates
        </Button>
        <ConfirmButton
          label="Update Chrome"
          icon={<Download />}
          variant="default"
          disabled={!chrome.update_available || update.isPending}
          title="Update Google Chrome?"
          description="The new version is installed with apt. The kiosk browser restarts afterwards, so the page reloads."
          confirmLabel="Update"
          onConfirm={() => startJob(update, "Updating Google Chrome")}
        />
      </CardFooter>
    </Card>
  );
}
