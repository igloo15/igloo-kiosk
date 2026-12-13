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
  const [screenScheduleEnabled, setScreenScheduleEnabled] = useState(initial.screen_schedule_enabled);
  const [screenOff, setScreenOff] = useState(initial.screen_off_time);
  const [screenOn, setScreenOn] = useState(initial.screen_on_time);
  const save = useApiMutation<KioskConfig, KioskConfig>("/api/config", "PUT");

  const submit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate(
      {
        url: url.trim(),
        refresh_enabled: refreshEnabled,
        refresh_interval_minutes: Number(minutes),
        screen_schedule_enabled: screenScheduleEnabled,
        screen_off_time: screenOff,
        screen_on_time: screenOn,
      },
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
          <div className="grid gap-4 rounded-md border p-4">
            <div className="flex items-center justify-between gap-4">
              <div className="space-y-0.5">
                <Label htmlFor="screen-schedule">Turn the screen off on a schedule</Label>
                <p className="text-sm text-muted-foreground">
                  The monitor sleeps during the window and wakes at the end time. The kiosk's clock time zone is used.
                </p>
              </div>
              <Switch id="screen-schedule" checked={screenScheduleEnabled} onCheckedChange={setScreenScheduleEnabled} />
            </div>
            <div className="flex flex-wrap gap-4">
              <div className="grid gap-2">
                <Label htmlFor="screen-off">Screen off at</Label>
                <Input
                  id="screen-off"
                  type="time"
                  required
                  className="w-36"
                  disabled={!screenScheduleEnabled}
                  value={screenOff}
                  onChange={(event) => setScreenOff(event.target.value)}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="screen-on">Screen on at</Label>
                <Input
                  id="screen-on"
                  type="time"
                  required
                  className="w-36"
                  disabled={!screenScheduleEnabled}
                  value={screenOn}
                  onChange={(event) => setScreenOn(event.target.value)}
                />
              </div>
            </div>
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
