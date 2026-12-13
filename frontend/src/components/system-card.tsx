import { Power } from "lucide-react";
import { toast } from "sonner";
import { ConfirmButton } from "@/components/confirm-button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { Message } from "@/lib/api";
import { useApiMutation } from "@/lib/queries";

export function SystemCard() {
  const reboot = useApiMutation<Message>("/api/system/reboot");

  return (
    <Card className="border-destructive/30">
      <CardHeader>
        <CardTitle>System</CardTitle>
        <CardDescription>The kiosk comes back on its own after the reboot.</CardDescription>
      </CardHeader>
      <CardContent>
        <ConfirmButton
          label="Reboot kiosk"
          icon={<Power />}
          variant="destructive"
          disabled={reboot.isPending}
          title="Reboot the kiosk?"
          description="The machine restarts now. The page is unavailable until it is back up."
          confirmLabel="Reboot"
          onConfirm={() =>
            reboot.mutate(undefined, {
              onSuccess: (result) => toast.success(result.message ?? "Rebooting"),
              onError: (error) => toast.error(error.message),
            })
          }
        />
      </CardContent>
    </Card>
  );
}
