import { Monitor, RotateCw } from "lucide-react";
import { toast } from "sonner";
import { ConfirmButton } from "@/components/confirm-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import type { Message, Status } from "@/lib/api";
import { useApiMutation } from "@/lib/queries";

function formatUptime(seconds: number | null) {
  if (seconds === null) return "unknown";
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return [days && `${days}d`, hours && `${hours}h`, `${minutes}m`].filter(Boolean).join(" ");
}

export function DisplayCard({ status }: { status: Status }) {
  const refresh = useApiMutation<Message>("/api/display/refresh");
  const restart = useApiMutation<Message>("/api/display/restart");
  const { display, system } = status;
  const serviceOk = display.service_state === "active";

  const run = (mutation: typeof refresh) =>
    mutation.mutate(undefined, {
      onSuccess: (result) => toast.success(result.message ?? "Done"),
      onError: (error) => toast.error(error.message),
    });

  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between space-y-0">
        <div className="space-y-1.5">
          <CardTitle className="flex items-center gap-2">
            <Monitor className="size-4" /> Display
          </CardTitle>
          <CardDescription>What the monitor is showing right now.</CardDescription>
        </div>
        <Badge variant={serviceOk ? "success" : "destructive"}>{display.service_state}</Badge>
      </CardHeader>
      <CardContent className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2 text-sm">
        <span className="text-muted-foreground">Browser</span>
        <span>{display.browser_running ? "running" : "not running"}</span>
        <span className="text-muted-foreground">IP addresses</span>
        <span className="font-mono">{system.ip_addresses.join(", ") || "none"}</span>
        <span className="text-muted-foreground">Uptime</span>
        <span>{formatUptime(system.uptime_seconds)}</span>
      </CardContent>
      <CardFooter>
        <Button onClick={() => run(refresh)} disabled={refresh.isPending}>
          <RotateCw /> Refresh page now
        </Button>
        <ConfirmButton
          label="Restart display"
          title="Restart the display?"
          description="The screen goes blank for a few seconds while the display service starts again."
          confirmLabel="Restart"
          disabled={restart.isPending}
          onConfirm={() => run(restart)}
        />
      </CardFooter>
    </Card>
  );
}
