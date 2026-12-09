"use client";

import type {
  Alert,
  DeliveryReveal,
  EventRow,
  EventsResponse,
  OrgId,
  RequestRow,
  RevealResponse,
  Stats,
  Task,
  TaskStatus,
} from "@repo/contract";
import { useEffect, useState } from "react";
import { EMPTY_VIEW, type DemoView } from "./view";

export type LiveStatus = "connecting" | "live" | "waiting" | "offline";

// Local dev has no public prefix: poll the API origin, or localhost:4000.
// A production build with NEXT_PUBLIC_API_URL unset uses this host. vercel.json
// sends /requests, /events, /tasks, /stats and /alerts to the api service.
const API = (
  process.env.NEXT_PUBLIC_API_URL ??
  (process.env.NODE_ENV === "production" ? "" : "http://localhost:4000")
).replace(/\/+$/, "");
const POLL_MS = 1000;
// Event ids are taken at insert but become visible at commit, so a row can appear behind the
// cursor. Each poll re-reads this many ids back and drops the ones it already has.
const EVENT_OVERLAP = 50;

async function api<T>(path: string, signal: AbortSignal): Promise<T> {
  const res = await fetch(`${API}${path}`, { signal, cache: "no-store" });
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return (await res.json()) as T;
}

/** Real values go through our own route handlers, which hold VIEWER_SECRET. */
async function viewer<T>(
  path: string,
  body: unknown,
  signal: AbortSignal,
): Promise<T | null> {
  const res = await fetch(`/api/viewer/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  return res.ok ? ((await res.json()) as T) : null;
}

/** Polls apps/api every second for the newest drone letter. Tokens only, except the viewer calls. */
export function useLive(enabled: boolean) {
  const [status, setStatus] = useState<LiveStatus>("connecting");
  const [view, setView] = useState<DemoView>(EMPTY_VIEW);

  useEffect(() => {
    if (!enabled) return;
    const abort = new AbortController();
    const { signal } = abort;
    let timer: ReturnType<typeof setTimeout> | undefined;

    let requestId: number | null = null;
    let cursor = 0;
    let events: EventRow[] = [];
    let delivery: DeliveryReveal | null = null;
    let subjectName: string | null = null;

    async function tick() {
      try {
        const requests = await api<RequestRow[]>("/requests?limit=50", signal);
        const request = requests.find((r) => r.source === "drone") ?? null;

        if (!request) {
          setStatus("waiting");
          setView(EMPTY_VIEW);
          return;
        }
        if (request.id !== requestId) {
          requestId = request.id;
          cursor = 0;
          events = [];
          delivery = null;
          subjectName = null;
        }

        const [page, alerts, tasks, stats] = await Promise.all([
          api<EventsResponse>(
            `/events?since=${Math.max(0, cursor - EVENT_OVERLAP)}&limit=200`,
            signal,
          ),
          api<Alert[]>("/alerts", signal),
          api<Task[]>(`/tasks?request_id=${request.id}`, signal),
          api<Stats>(`/stats?request_id=${request.id}`, signal),
        ]);
        cursor = Math.max(cursor, page.cursor);
        const seen = new Set(events.map((e) => e.id));
        const fresh = page.events.filter(
          (e) => e.request_id === request.id && !seen.has(e.id),
        );
        if (fresh.length > 0) {
          events = [...events, ...fresh].sort((a, b) => a.id - b.id);
        }

        if (request.status === "delivered" && !delivery) {
          const [d, r] = await Promise.all([
            viewer<DeliveryReveal>(
              "delivery",
              { request_id: request.id },
              signal,
            ),
            viewer<RevealResponse>(
              "reveal",
              { tokens: [request.subject_token] },
              signal,
            ),
          ]);
          delivery = d;
          subjectName = r?.values[request.subject_token] ?? null;
        }

        const laneStatus: Partial<Record<OrgId, TaskStatus>> = {};
        for (const t of tasks) laneStatus[t.org_id] = t.status;
        const card = tasks.find((t): t is Task<"card"> => t.lane === "card");

        setStatus("live");
        setView({
          request,
          events,
          alerts: alerts.filter((a) => a.request_id === request.id),
          cardText: card?.output?.text_with_tokens ?? null,
          laneStatus,
          stats,
          delivery,
          subjectName,
        });
      } catch (err) {
        if (signal.aborted) return;
        console.warn("[live] poll failed", err);
        setStatus("offline");
      } finally {
        if (!signal.aborted) timer = setTimeout(tick, POLL_MS);
      }
    }

    void tick();
    return () => {
      abort.abort();
      clearTimeout(timer);
    };
  }, [enabled]);

  return { status, view };
}
