"use client";

import { MODELS, type SystemAction } from "@repo/contract";
import { useEffect, useState, type ReactNode } from "react";
import { Real, TokenText } from "../chips";
import { PREVIEW_STEPS, previewView } from "./preview";
import { useLive, type LiveStatus } from "./use-live";
import {
  lastEvent,
  ORGS,
  orgState,
  type DemoView,
  type OrgState,
} from "./view";

const PREVIEW_TICK_MS = 800;

export function DemoSlide({ active }: { active: boolean }) {
  const [preview, setPreview] = useState(false);
  const [step, setStep] = useState(0);
  const live = useLive(active && !preview);

  useEffect(() => {
    if (!preview) return;
    const id = setInterval(
      () => setStep((s) => Math.min(s + 1, PREVIEW_STEPS - 1)),
      PREVIEW_TICK_MS,
    );
    return () => clearInterval(id);
  }, [preview]);

  const view = preview ? previewView(step) : live.view;

  return (
    <div className="flex h-full flex-col gap-5 px-14 pt-28 pb-24">
      <header className="flex items-end justify-between gap-8">
        <h2 className="text-[40px] leading-none font-semibold tracking-[-0.03em]">
          One letter. Six organisations. Zero names.
        </h2>
        <div className="flex items-center gap-3">
          <StatusBadge preview={preview} status={live.status} />
          <button
            type="button"
            onClick={() => {
              setStep(0);
              setPreview((p) => !p);
            }}
            className="border-line-strong hover:bg-surface-2 rounded-xs border px-4 py-2 text-base font-medium transition-colors"
          >
            {preview ? "Back to live" : "Play preview"}
          </button>
        </div>
      </header>

      <AlertBar view={view} />

      <div className="grid min-h-0 flex-1 grid-cols-[1fr_1.05fr_1.15fr] gap-4">
        <Panel n="1" title="The letter">
          <Letter view={view} />
        </Panel>
        <Panel n="2" title="Agents working">
          <Agents view={view} />
        </Panel>
        <Panel n="3" title="Tokens vs. reality">
          <Reality view={view} />
        </Panel>
      </div>

      <Stats view={view} />
    </div>
  );
}

export function StatusBadge({
  preview,
  status,
}: {
  preview: boolean;
  status: LiveStatus;
}) {
  if (preview) {
    return (
      <span className="text-candle rounded-xs bg-[#f4d58d1a] px-3 py-2 font-mono text-sm font-medium tracking-wider shadow-[inset_0_0_0_1px_#f4d58d66]">
        PREVIEW · SAMPLE DATA, NOT LIVE
      </span>
    );
  }
  const styles: Record<
    LiveStatus,
    { label: string; tone: string; dot: string }
  > = {
    connecting: {
      label: "CONNECTING",
      tone: "text-muted bg-surface-2",
      dot: "bg-muted",
    },
    live: {
      label: "LIVE",
      tone: "text-ok bg-[#4fd1a11a]",
      dot: "bg-ok animate-blink",
    },
    waiting: {
      label: "LIVE · WAITING FOR A LETTER",
      tone: "text-ok bg-[#4fd1a11a]",
      dot: "bg-ok animate-blink",
    },
    offline: {
      label: "API OFFLINE",
      tone: "text-[#ff6a62] bg-[#e0262b24]",
      dot: "bg-hat",
    },
  };
  const s = styles[status];
  return (
    <span
      className={`flex items-center gap-2 rounded-xs px-3 py-2 font-mono text-sm font-medium tracking-wider ${s.tone}`}
    >
      <span className={`size-2 rounded-full ${s.dot}`} />
      {s.label}
    </span>
  );
}

function Panel({
  n,
  title,
  children,
}: {
  n: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="border-line bg-surface/90 flex min-h-0 flex-col rounded-xs border">
      <h3 className="border-line text-muted flex items-center gap-3 border-b px-6 py-3.5 text-sm font-medium tracking-[0.14em] uppercase">
        <span className="font-mono tracking-normal">{n}</span>
        {title}
      </h3>
      <div className="flex min-h-0 flex-1 flex-col p-6">{children}</div>
    </section>
  );
}

function AlertBar({ view }: { view: DemoView }) {
  const alert = view.alerts.find((a) => !a.resolved_at) ?? view.alerts.at(-1);
  if (!alert) return <div className="h-14" aria-hidden />;
  const open = !alert.resolved_at;
  return (
    <div
      role="status"
      className={`flex h-14 items-center gap-4 rounded-xs border border-l-[3px] px-5 text-lg font-medium transition-colors ${
        open
          ? "border-l-hat border-[#e0262b80] bg-[#e0262b14]"
          : "border-l-ok border-[#4fd1a14d] bg-[#4fd1a10d]"
      }`}
    >
      <span
        className={`rounded-xs px-2.5 py-0.5 text-sm tracking-wide uppercase ${
          open ? "bg-[#e0262b24] text-[#ff6a62]" : "text-ok bg-[#4fd1a11a]"
        }`}
      >
        {open ? "Alert" : "Resolved"}
      </span>
      <span className={open ? "" : "text-muted line-through"}>
        {alert.message}
      </span>
      {!open && (
        <span className="text-muted ml-auto text-base">
          The agents fixed it themselves.
        </span>
      )}
    </div>
  );
}

const CHECKS: { action: SystemAction; label: string }[] = [
  { action: "capture_received", label: "Drone read the letter" },
  {
    action: "anonymised",
    label: "Names replaced with tokens, inside Santa's walls",
  },
  { action: "raw_deleted", label: "Raw photo deleted" },
];

function Letter({ view }: { view: DemoView }) {
  const { request } = view;
  if (!request) return <Waiting>Waiting for the drone&apos;s letter…</Waiting>;
  return (
    <>
      <p className="text-[21px] leading-relaxed">
        <TokenText text={request.text_with_tokens} />
      </p>
      <ul className="mt-auto space-y-2.5 pt-6 text-base">
        {CHECKS.map((c) => {
          const done = view.events.some((e) => e.action === c.action);
          return (
            <li
              key={c.action}
              className={`flex items-center gap-3 ${done ? "" : "text-muted/50"}`}
            >
              <span className={`font-mono ${done ? "text-ok" : ""}`}>
                {done ? "✓" : "·"}
              </span>
              {c.label}
            </li>
          );
        })}
      </ul>
    </>
  );
}

const DOT: Record<OrgState, string> = {
  idle: "bg-line-strong",
  working: "bg-snow animate-blink",
  done: "bg-ok",
  alert: "bg-hat animate-blink",
};

function Agents({ view }: { view: DemoView }) {
  return (
    <ul className="divide-line -my-2 flex flex-1 flex-col justify-between divide-y">
      {ORGS.map((org) => {
        const state = orgState(view, org.id);
        const event = lastEvent(view, org.id);
        const model = MODELS[event?.model ?? org.model];
        return (
          <li
            key={org.id}
            className={`flex items-center gap-4 py-2 ${state === "idle" ? "opacity-45" : ""}`}
          >
            <span className={`size-2.5 shrink-0 rounded-full ${DOT[state]}`} />
            <div className="min-w-0">
              <p className="text-lg leading-tight font-medium">{org.name}</p>
              <p className="text-muted text-sm">
                {model.label}
                {model.local ? " · local" : ""}
              </p>
            </div>
            <span
              className={`ml-auto truncate font-mono text-sm ${state === "alert" ? "text-[#ff6a62]" : "text-muted"}`}
            >
              {state === "alert" ? "out of stock" : (event?.action ?? "")}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function Reality({ view }: { view: DemoView }) {
  const { delivery } = view;
  return (
    <div className="flex flex-1 flex-col gap-4">
      <div className="border-line rounded-xs border p-5">
        <p className="text-muted mb-3 text-sm font-medium tracking-[0.14em] uppercase">
          What Grok saw
        </p>
        {view.cardText ? (
          <p className="text-lg leading-relaxed">
            <TokenText text={view.cardText} />
          </p>
        ) : (
          <Waiting>
            {view.request ? "Grok is writing the card…" : "Nothing yet."}
          </Waiting>
        )}
      </div>
      <div className="flex-1 rounded-xs border border-[#f4d58d59] p-5">
        <p className="text-candle mb-3 text-sm font-medium tracking-[0.14em] uppercase">
          What&apos;s under the tree
        </p>
        {delivery ? (
          <>
            <p className="text-lg leading-relaxed">
              {delivery.card_text ?? (
                <span className="text-muted">
                  No card: the card lane failed
                </span>
              )}
            </p>
            <p className="mt-4 text-lg">
              <Real>{view.subjectName ?? "?"}</Real>:{" "}
              {delivery.item_name.toLowerCase()} ·{" "}
              <span className="text-muted">{delivery.place}</span>
            </p>
          </>
        ) : (
          <Waiting>
            Real names appear only here, for Santa, after delivery.
          </Waiting>
        )}
      </div>
    </div>
  );
}

function Stats({ view }: { view: DemoView }) {
  const s = view.stats;
  const items: { value: number | undefined; label: string; ok?: boolean }[] = [
    { value: s?.organisations, label: "organisations" },
    { value: s?.models, label: "models" },
    { value: s?.actions, label: "actions" },
    { value: s?.names_seen, label: "names seen by AI", ok: true },
  ];
  return (
    <div className="border-line bg-line grid grid-cols-4 gap-px overflow-hidden rounded-xs border">
      {items.map((item) => (
        <div
          key={item.label}
          className="bg-surface flex items-baseline gap-3 px-6 py-4"
        >
          <span
            className={`font-mono text-4xl font-medium tracking-tight ${
              item.ok && item.value === 0
                ? "text-ok"
                : item.ok && item.value
                  ? "text-[#ff6a62]"
                  : ""
            }`}
          >
            {item.value ?? "–"}
          </span>
          <span className="text-muted text-base">{item.label}</span>
        </div>
      ))}
    </div>
  );
}

function Waiting({ children }: { children: ReactNode }) {
  return <p className="text-muted text-lg">{children}</p>;
}
