import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Save } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type { KioskConfig } from "@/lib/api";
import { queryKeys, useApiMutation } from "@/lib/queries";

/** Form state is seeded once from `initial`. The parent remounts it (via key) after a save. */
export function SettingsCard({ initial }: { initial: KioskConfig }) {
  const queryClient = useQueryClient();
  const [url, setUrl] = useState(initial.url);
  const [refreshEnabled, setRefreshEnabled] = useState(initial.refresh_enabled);
  const [minutes, setMinutes] = useState(String(initial.refresh_interval_minutes));
  const save = useApiMutation<KioskConfig, KioskConfig>("/api/config", "PUT");

  const submit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate(
      { url: url.trim(), refresh_enabled: refreshEnabled, refresh_interval_minutes: Number(minutes) },
      {
        onSuccess: (saved) => {
          queryClient.setQueryData(queryKeys.config, saved);
          toast.success("Settings saved and browser reloaded");
        },
        onError: (error) => toast.error(error.message),
      },
    );
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Kiosk settings</CardTitle>
        <CardDescription>Saving restarts the browser so the new settings apply.</CardDescription>
      </CardHeader>
      <form onSubmit={submit}>
        <CardContent className="grid gap-5">
          <div className="grid gap-2">
            <Label htmlFor="url">Page URL</Label>
            <Input
              id="url"
              type="url"
              required
              placeholder="https://example.com"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
            />
          </div>
          <div className="flex items-center justify-between gap-4 rounded-md border p-4">
            <div className="space-y-0.5">
              <Label htmlFor="refresh-enabled">Refresh automatically</Label>
              <p className="text-sm text-muted-foreground">Reload the page on a schedule.</p>
            </div>
            <Switch id="refresh-enabled" checked={refreshEnabled} onCheckedChange={setRefreshEnabled} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="refresh-minutes">Refresh every (minutes)</Label>
            <Input
              id="refresh-minutes"
              type="number"
              min={1}
              max={10080}
              step={1}
              required
              className="max-w-40"
              disabled={!refreshEnabled}
              value={minutes}
              onChange={(event) => setMinutes(event.target.value)}
            />
          </div>
        </CardContent>
        <CardFooter>
          <Button type="submit" disabled={save.isPending}>
            <Save /> Save and reload browser
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
}
