/** Thin JSON client for the Igloo Kiosk backend. Auth is handled by the browser (HTTP Basic). */

export type KioskConfig = {
  url: string;
  refresh_enabled: boolean;
  refresh_interval_minutes: number;
  screen_schedule_enabled: boolean;
  screen_off_time: string; // "HH:MM", 24-hour
  screen_on_time: string;
};

export type Status = {
  version: string;
  system: {
    hostname: string;
    ip_addresses: string[];
    uptime_seconds: number | null;
  };
  chrome: {
    package: string;
    installed: string | null;
    candidate: string | null;
    update_available: boolean;
    checked_at: string | null;
  };
  display: {
    service: string;
    service_state: string;
    browser_running: boolean;
  };
  app: {
    source: string | null;
    is_git: boolean;
    commit: string | null;
    branch: string | null;
    behind: number | null;
    checked_at: string | null;
  };
  config: KioskConfig;
};

export type UpdateState = {
  running: boolean;
  result: "ok" | "failed" | null;
  lines: string[];
};

export type Job = {
  id: string;
  name: string;
  status: "running" | "succeeded" | "failed";
  exit_code: number | null;
  started_at: string;
  lines: string[];
};

export type Message = { ok?: boolean; message?: string };

export class ApiError extends Error {}

export async function api<T>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  const init: RequestInit = { method: options.method ?? "GET", headers: {} };
  if (options.body !== undefined) {
    (init.headers as Record<string, string>)["Content-Type"] = "application/json";
    init.body = JSON.stringify(options.body);
  }
  const response = await fetch(path, init);
  let data: unknown = {};
  try {
    data = await response.json();
  } catch {
    // Non-JSON response: fall through with an empty object.
  }
  if (!response.ok) {
    const message = (data as { error?: string }).error ?? `Request failed (${response.status})`;
    throw new ApiError(message);
  }
  return data as T;
}
