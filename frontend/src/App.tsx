import { useState, type ReactNode } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import { AppUpdateCard } from "@/components/app-update-card";
import { ChromeCard } from "@/components/chrome-card";
import { DisplayCard } from "@/components/display-card";
import { JobCard, type ActiveJob } from "@/components/job-card";
import { SettingsCard } from "@/components/settings-card";
import { SystemCard } from "@/components/system-card";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useConfig, useStatus } from "@/lib/queries";

export default function App() {
  const status = useStatus();
  const config = useConfig();
  const [job, setJob] = useState<ActiveJob | null>(null);

  if (status.isError || config.isError) {
    const error = (status.error ?? config.error) as Error;
    return (
      <Shell hostname="">
        <Card className="border-destructive/40">
          <CardContent className="flex items-center justify-between gap-4 pt-6">
            <span className="flex items-center gap-2 text-destructive">
              <AlertTriangle className="size-4" /> Could not reach the kiosk: {error.message}
            </span>
            <Button variant="outline" onClick={() => { status.refetch(); config.refetch(); }}>
              Retry
            </Button>
          </CardContent>
        </Card>
      </Shell>
    );
  }

  if (!status.data || !config.data) {
    return (
      <Shell hostname="">
        <div className="flex items-center gap-2 text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Loading...
        </div>
      </Shell>
    );
  }

  const data = status.data;

  return (
    <Shell hostname={`${data.system.hostname} · v${data.version}`}>
      <div className="grid gap-6 md:grid-cols-2">
        <ChromeCard chrome={data.chrome} onJob={setJob} />
        <DisplayCard status={data} />
      </div>
      <AppUpdateCard app={data.app} onJob={setJob} />
      {job && <JobCard key={job.id} job={job} />}
      {/* Remount the form when the saved settings change, so it shows the stored values. */}
      <SettingsCard key={JSON.stringify(config.data)} initial={config.data} />
      <SystemCard />
    </Shell>
  );
}

function Shell({ hostname, children }: { hostname: string; children: ReactNode }) {
  return (
    <div className="min-h-screen">
      <header className="border-b">
        <div className="container flex items-center justify-between py-4">
          <span className="text-lg font-semibold">Igloo Kiosk</span>
          <span className="text-sm text-muted-foreground">{hostname}</span>
        </div>
      </header>
      <main className="container grid gap-6 py-8">{children}</main>
    </div>
  );
}
