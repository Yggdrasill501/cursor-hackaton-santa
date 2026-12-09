"use client";

import type { CSSProperties, ReactNode } from "react";
import { useEffect, useState } from "react";
import { MODELS } from "@repo/contract";
import Image from "next/image";
import { Real, Tok, TokenText } from "./chips";
import { StatusBadge } from "./demo/demo-slide";
import { PREVIEW_STEPS, previewView } from "./demo/preview";
import { useLive } from "./demo/use-live";
import { lastEvent, ORGS, orgState, type OrgState } from "./demo/view";
import { Mark } from "./mark";
import { BY, NAME } from "./slides";

/**
 * The whole pitch on one screen (#drone). The drone stays on stage and each
 * step adds the next beat of the script. Cues show in the corner.
 */
export const PITCH_CUES = [
  "BLINDER",
  "ELVES",
  "LAYOFF",
  "A DRONE FOR EVERYONE",
  "SCAN",
  "PRIVATE CLOUD",
  "BOTS",
  "AGENTIC FIRST",
  "HTTPS",
] as const;

const S = {
  hero: 0,
  elves: 1,
  layoff: 2,
  phone: 3,
  scan: 4,
  cloud: 5,
  bots: 6,
  anyone: 7,
  https: 8,
} as const;

/** Where the drone sits on each step: centre point and width. */
const DRONE: { x: string; y: string; w: number; o?: number }[] = [
  { x: "50%", y: "34%", w: 420 },
  { x: "76%", y: "44%", w: 380 },
  { x: "76%", y: "36%", w: 280 },
  { x: "71%", y: "46%", w: 320 },
  { x: "71%", y: "15%", w: 200 },
  { x: "8.5%", y: "50%", w: 190 },
  { x: "91%", y: "11%", w: 130 },
  { x: "91%", y: "11%", w: 130 },
  { x: "50%", y: "22%", w: 230 },
];

const PREVIEW_TICK_MS = 800;

export function PitchSlide({
  active,
  step,
}: {
  active: boolean;
  step: number;
}) {
  const [preview, setPreview] = useState(false);
  const [tick, setTick] = useState(0);
  // Poll only from the drone-scan step on, so the letter shows up live.
  const live = useLive(active && step >= S.phone && !preview);

  // P toggles the labelled sample run, for when the network dies on stage.
  useEffect(() => {
    if (!active) return;
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key !== "p" && e.key !== "P") return;
      setTick(0);
      setPreview((p) => !p);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active]);

  useEffect(() => {
    if (!preview) return;
    const id = setInterval(
      () => setTick((t) => Math.min(t + 1, PREVIEW_STEPS - 1)),
      PREVIEW_TICK_MS,
    );
    return () => clearInterval(id);
  }, [preview]);

  const view = preview ? previewView(tick) : live.view;
  const pos = DRONE[step] ?? DRONE[0]!;

  return (
    <div className="relative h-full overflow-hidden">
      {/* Live / preview badge, only where the screen shows pipeline data. */}
      <div
        className={`absolute top-8 right-10 z-20 transition-opacity duration-500 ${
          step >= S.phone && step <= S.bots ? "opacity-100" : "opacity-0"
        } ${step === S.bots ? "top-auto bottom-24" : ""}`}
      >
        <StatusBadge preview={preview} status={live.status} />
      </div>

      {/* Byline on every step but the hero, which says it big. */}
      <p
        className={`absolute top-9 left-10 z-20 flex items-center gap-3 text-xl font-semibold tracking-[-0.02em] transition-opacity duration-500 ${
          step === S.hero ? "opacity-0" : "opacity-100"
        }`}
      >
        <Mark className="w-10" />
        {NAME}
        <span className="text-muted font-normal">{BY}</span>
      </p>

      <Swarm show={step === S.layoff} />

      {/* The drone: one element that moves between steps. */}
      <div
        className="absolute z-10 -translate-x-1/2 -translate-y-1/2 transition-all duration-1000 ease-[cubic-bezier(0.22,1,0.36,1)]"
        style={{ left: pos.x, top: pos.y, width: pos.w, opacity: pos.o ?? 1 }}
      >
        <Mark className="w-full" title={`${NAME} drone`} />
        <Beam show={step === S.scan} />
      </div>

      <Layer show={step === S.hero}>
        <div className="absolute inset-x-0 top-[58%] flex flex-col items-center text-center">
          <h1 className="text-[120px] leading-none font-semibold tracking-[-0.05em]">
            {NAME}
          </h1>
          <p className="text-muted mt-4 text-3xl tracking-[-0.01em]">{BY}</p>
          <p className="mt-10 max-w-4xl text-[34px] leading-tight tracking-[-0.02em]">
            The platform where superintelligences collaborate.{" "}
            <span className="text-candle">Privately.</span>
          </p>
        </div>
      </Layer>

      <Layer show={step === S.elves || step === S.layoff}>
        <Elves layoff={step === S.layoff} />
      </Layer>

      <Layer show={step === S.phone || step === S.scan}>
        <Phone scanned={step === S.scan} hasLetter={view.request !== null} />
      </Layer>

      <Layer show={step === S.cloud}>
        <Cloud view={view} />
      </Layer>

      <Layer show={step === S.bots}>
        <Bots view={view} />
      </Layer>

      <Layer show={step === S.anyone}>
        <Anyone />
      </Layer>

      <Layer show={step === S.https}>
        <Https />
      </Layer>
    </div>
  );
}

type View = ReturnType<typeof previewView>;

function Layer({ show, children }: { show: boolean; children: ReactNode }) {
  return (
    <div
      aria-hidden={!show}
      className={`absolute inset-0 transition-[opacity,transform] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${
        show
          ? "translate-y-0 opacity-100"
          : "pointer-events-none translate-y-6 opacity-0"
      }`}
    >
      {children}
    </div>
  );
}

function Kicker({
  children,
  tone = "text-muted",
}: {
  children: ReactNode;
  tone?: string;
}) {
  return (
    <p
      className={`mb-5 text-base font-medium tracking-[0.14em] uppercase ${tone}`}
    >
      {children}
    </p>
  );
}

/* ---------- 1–2: elves, then the layoff ---------- */

const REASONS = [
  "Get sick",
  "Won't work the night shift",
  "Get blocked by morals",
];

function Elves({ layoff }: { layoff: boolean }) {
  return (
    <div className="absolute top-1/2 left-[7%] w-[52%] -translate-y-1/2">
      <Kicker>Santa&apos;s payroll today</Kicker>
      <div className="relative inline-block">
        <p
          className={`font-mono text-[150px] leading-none font-medium tracking-[-0.06em] transition-colors duration-700 ${
            layoff ? "text-line-strong" : ""
          }`}
        >
          1,000,000
        </p>
        <span
          className={`border-hat text-hat absolute top-[42%] left-1/2 rounded-xs border-[6px] px-8 py-2 text-[88px] leading-none font-bold tracking-[0.04em] whitespace-nowrap transition-all duration-500 ease-[cubic-bezier(0.34,1.56,0.64,1)] ${
            layoff
              ? "-translate-x-1/2 -translate-y-1/2 scale-100 -rotate-[9deg] opacity-100"
              : "-translate-x-1/2 -translate-y-1/2 scale-150 -rotate-[9deg] opacity-0"
          }`}
        >
          LAID OFF
        </span>
      </div>
      <p className="text-muted mt-2 text-4xl tracking-[-0.02em]">
        elves, and they&hellip;
      </p>

      <ul className="mt-10 space-y-4 text-[34px] tracking-[-0.02em]">
        {REASONS.map((r) => (
          <li
            key={r}
            className={`flex items-center gap-5 transition-opacity duration-700 ${layoff ? "opacity-30" : ""}`}
          >
            <span className="bg-hat h-1 w-8 shrink-0 rounded-full" />
            {r}
          </li>
        ))}
      </ul>

      <p
        className={`mt-12 text-[40px] leading-tight font-semibold tracking-[-0.03em] transition-all duration-700 ${
          layoff ? "translate-y-0 opacity-100" : "translate-y-4 opacity-0"
        }`}
      >
        Replaced by{" "}
        <span className="text-candle">superintelligent drones.</span>
      </p>
    </div>
  );
}

const SWARM: { x: string; y: string; w: number; d: number }[] = [
  { x: "60%", y: "16%", w: 110, d: 0 },
  { x: "91%", y: "18%", w: 90, d: 120 },
  { x: "62%", y: "62%", w: 120, d: 240 },
  { x: "90%", y: "60%", w: 100, d: 360 },
  { x: "68%", y: "84%", w: 80, d: 480 },
  { x: "86%", y: "84%", w: 95, d: 600 },
];

function Swarm({ show }: { show: boolean }) {
  return (
    <>
      {SWARM.map((d, i) => (
        <div
          key={i}
          aria-hidden
          className={`absolute -translate-x-1/2 -translate-y-1/2 transition-all duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            show ? "scale-100 opacity-80" : "scale-50 opacity-0"
          }`}
          style={{
            left: d.x,
            top: d.y,
            width: d.w,
            transitionDelay: show ? `${d.d}ms` : "0ms",
          }}
        >
          <Mark className="w-full" />
        </div>
      ))}
    </>
  );
}

/* ---------- 3: a drone for everyone ---------- */

function Beam({ show }: { show: boolean }) {
  return (
    <div
      aria-hidden
      className={`animate-beam absolute top-[78%] left-1/2 h-[300px] w-[420px] -translate-x-1/2 transition-opacity duration-700 ${
        show ? "opacity-100" : "opacity-0"
      }`}
      style={{
        clipPath: "polygon(46% 0, 54% 0, 100% 100%, 0 100%)",
        background:
          "linear-gradient(to bottom, #f4d58d66, #f4d58d14 70%, transparent)",
      }}
    />
  );
}

const WATCH = [
  "Watches every child",
  "Records every room",
  "Reads every letter",
];

/** Step "A drone for everyone" leaves the right side empty; "scan" brings in the letter. */
function Phone({
  scanned,
  hasLetter,
}: {
  scanned: boolean;
  hasLetter: boolean;
}) {
  return (
    <>
      <div className="absolute top-1/2 left-[7%] w-[44%] -translate-y-1/2">
        <Kicker tone="text-hat">New this Christmas</Kicker>
        <h2 className="text-[96px] leading-[0.98] font-semibold tracking-[-0.045em]">
          A drone for everyone.
        </h2>
        <ul className="mt-12 space-y-4 text-[34px] tracking-[-0.02em]">
          {WATCH.map((w) => (
            <li key={w} className="flex items-center gap-5">
              <span className="text-candle font-mono text-2xl">◉</span>
              {w}
            </li>
          ))}
        </ul>
      </div>

      <div
        className={`absolute top-[33%] left-[71%] w-[430px] -translate-x-1/2 transition-all delay-300 duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          scanned
            ? "translate-y-0 opacity-100"
            : "pointer-events-none translate-y-10 opacity-0"
        }`}
      >
        {/* The real prop letter, photographed on the phone (metadata stripped). */}
        <div
          className="relative overflow-hidden rounded-xs shadow-[0_30px_80px_-20px_#000]"
          style={{ rotate: "-2deg" } as CSSProperties}
        >
          <Image
            src="/prop-letter.jpg"
            alt="Peter's handwritten letter to Santa"
            width={751}
            height={900}
            priority
            className="block h-auto w-full"
          />
          <span
            aria-hidden
            className="animate-scan absolute inset-x-0 top-0 h-[3px] bg-[#e0262b] shadow-[0_0_24px_6px_#e0262b80]"
          />
        </div>
        <p
          className={`mt-6 flex items-center gap-3 font-mono text-xl whitespace-nowrap ${hasLetter ? "text-ok" : "text-muted"}`}
        >
          <span
            className={`size-2.5 rounded-full ${hasLetter ? "bg-ok" : "bg-muted animate-blink"}`}
          />
          {hasLetter
            ? "Received by Santa's private cloud"
            : "Waiting for the drone…"}
        </p>
      </div>
    </>
  );
}

/* ---------- 4: Santa's private cloud ---------- */

const SWAPS: [string, string][] = [
  ["Peter Theil", "Child_7"],
  ["west st.", "Address_1"],
  ["NY", "City_5"],
];

function Cloud({ view }: { view: View }) {
  const did = (a: string) => view.events.some((e) => e.action === a);
  const text =
    view.request?.text_with_tokens ??
    previewView(PREVIEW_STEPS - 1).request?.text_with_tokens ??
    "";
  return (
    <div className="absolute inset-y-0 right-[5%] left-[17%] flex flex-col justify-center">
      <h2 className="text-[64px] leading-none font-semibold tracking-[-0.04em]">
        Into Santa&apos;s private cloud.
      </h2>
      <p className="text-muted mt-4 text-3xl tracking-[-0.02em]">
        Local models read the letter. Real names never leave.
      </p>

      <div className="mt-12 grid grid-cols-[1.1fr_90px_1fr] items-stretch">
        <section className="bg-surface/90 rounded-xs border-2 border-dashed border-[#f4d58d80] p-8">
          <p className="text-candle text-base font-medium tracking-[0.14em] uppercase">
            Santa&apos;s walls · Better Stack Cloud, Prague
          </p>
          <div className="mt-5 flex flex-wrap gap-2.5 font-mono text-base">
            <Chip>Qwen2.5-VL · local</Chip>
            <Chip>GLiNER · local</Chip>
            <Chip>Vault</Chip>
          </div>
          <ul className="mt-7 space-y-3.5 text-[26px]">
            {SWAPS.map(([real, tok]) => (
              <li key={tok} className="flex items-center gap-4">
                <Real>{real}</Real>
                <span className="text-muted">→</span>
                <Tok>{tok}</Tok>
              </li>
            ))}
          </ul>
          <ul className="mt-7 space-y-2 text-lg">
            <Check done={did("anonymised")}>Names swapped for tokens</Check>
            <Check done={did("raw_deleted")}>Raw photo deleted</Check>
          </ul>
        </section>

        <div className="text-muted flex flex-col items-center justify-center gap-2">
          <span className="text-4xl">→</span>
          <span className="font-mono text-xs tracking-widest uppercase">
            tokens
          </span>
        </div>

        <section className="border-line bg-surface/90 rounded-xs border p-8">
          <p className="text-muted mb-5 text-base font-medium tracking-[0.14em] uppercase">
            What leaves the cloud{view.request ? "" : " · sample"}
          </p>
          <p className="text-[24px] leading-relaxed">
            <TokenText text={text} />
          </p>
        </section>
      </div>
    </div>
  );
}

function Chip({ children }: { children: ReactNode }) {
  return (
    <span className="bg-surface-2 text-snow rounded-xs px-3 py-1 shadow-[inset_0_0_0_1px_#222c42]">
      {children}
    </span>
  );
}

function Check({ done, children }: { done: boolean; children: ReactNode }) {
  return (
    <li className={`flex items-center gap-3 ${done ? "" : "text-muted/60"}`}>
      <span className={`font-mono ${done ? "text-ok" : ""}`}>
        {done ? "✓" : "·"}
      </span>
      {children}
    </li>
  );
}

/* ---------- 5: the bots never see the naughty list ---------- */

const DOT: Record<OrgState, string> = {
  idle: "bg-line-strong",
  working: "bg-snow animate-blink",
  done: "bg-ok",
  alert: "bg-hat animate-blink",
};

const LIST_ROWS = [62, 48, 70, 54, 40, 66];

function Bots({ view }: { view: View }) {
  const r = view.request;
  const wish =
    r && typeof r.attrs.wish === "string" ? r.attrs.wish : "robotic toy army";
  return (
    <div className="absolute inset-x-[7%] inset-y-0 flex flex-col justify-center">
      <h2 className="max-w-6xl text-[60px] leading-[1.02] font-semibold tracking-[-0.04em]">
        The bots do the work.{" "}
        <span className="text-muted">None of them sees the naughty list.</span>
      </h2>

      <div className="mt-12 grid grid-cols-[360px_1fr] gap-8">
        <section className="bg-surface/90 relative overflow-hidden rounded-xs border border-[#f4d58d59] p-7">
          <p className="text-candle mb-6 text-base font-medium tracking-[0.14em] uppercase">
            The naughty list
          </p>
          <ul className="space-y-4">
            {LIST_ROWS.map((w, i) => (
              <li key={i} className="flex items-center gap-4">
                <span
                  className="bg-line-strong h-4 rounded-xs blur-[2px]"
                  style={{ width: `${w}%` }}
                />
                <span
                  className={`ml-auto font-mono text-sm blur-[2px] ${i % 3 === 1 ? "text-hat" : "text-ok"}`}
                >
                  {i % 3 === 1 ? "NAUGHTY" : "NICE"}
                </span>
              </li>
            ))}
          </ul>
          <p className="text-candle mt-7 flex items-center gap-3 text-lg font-medium">
            <span aria-hidden>🔒</span> Stays in Santa&apos;s vault
          </p>
        </section>

        <div className="flex flex-col gap-5">
          <ul className="grid grid-cols-3 gap-4">
            {ORGS.map((org) => {
              const state = orgState(view, org.id);
              const event = lastEvent(view, org.id);
              const model = MODELS[event?.model ?? org.model];
              return (
                <li
                  key={org.id}
                  className={`bg-surface/90 rounded-xs border p-5 transition-opacity ${
                    org.model === "grok" ? "border-[#eef2f840]" : "border-line"
                  } ${state === "idle" && r ? "opacity-50" : ""}`}
                >
                  <div className="flex items-center gap-3">
                    <span
                      className={`size-2.5 shrink-0 rounded-full ${DOT[state]}`}
                    />
                    <p className="text-xl leading-tight font-medium">
                      {org.name}
                    </p>
                  </div>
                  <p className="text-muted mt-2 text-base">
                    {model.label}
                    {model.local ? " · local" : ""}
                  </p>
                  <p
                    className={`mt-3 truncate font-mono text-sm ${state === "alert" ? "text-[#ff6a62]" : "text-muted"}`}
                  >
                    {state === "alert"
                      ? "out of stock"
                      : (event?.action ?? " ")}
                  </p>
                </li>
              );
            })}
          </ul>

          <div className="border-line bg-surface/90 flex items-center gap-5 rounded-xs border px-6 py-5 text-2xl">
            <span className="text-muted text-base font-medium tracking-[0.14em] uppercase">
              What the bots see
            </span>
            <span>
              <Tok>Child_7</Tok> <span className="text-muted">·</span>{" "}
              {r?.verdict ?? "nice"} <span className="text-muted">·</span>{" "}
              {wish} <span className="text-muted">→</span>{" "}
              {r?.zone ?? "US-East"}
            </span>
            {view.stats && (
              <span className="ml-auto flex items-baseline gap-3">
                <span
                  className={`font-mono text-4xl font-medium ${view.stats.names_seen === 0 ? "text-ok" : "text-[#ff6a62]"}`}
                >
                  {view.stats.names_seen}
                </span>
                <span className="text-muted text-base">names seen by AI</span>
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------- 6: anyone can be agentic first ---------- */

const CAUTIOUS = ["Banks", "Hospitals", "Governments", "Law firms"];

function Anyone() {
  return (
    <div className="absolute inset-x-[7%] inset-y-0 flex flex-col justify-center">
      <h2 className="max-w-6xl text-[72px] leading-[1.02] font-semibold tracking-[-0.04em]">
        Companies that would never let Grok near their data{" "}
        <span className="text-candle">can now put it to work.</span>
      </h2>
      <div className="mt-14 flex flex-wrap items-center gap-4 text-3xl">
        {CAUTIOUS.map((c) => (
          <span
            key={c}
            className="border-line-strong text-muted rounded-xs border px-6 py-3"
          >
            {c}
          </span>
        ))}
        <span className="text-candle rounded-xs bg-[#f4d58d1a] px-6 py-3 font-medium shadow-[inset_0_0_0_1px_#f4d58d66]">
          The North Pole
        </span>
      </div>
      <p className="mt-14 text-[40px] tracking-[-0.03em]">
        Even the most conservative company on Earth is now{" "}
        <span className="font-semibold">agentic first.</span>
      </p>
    </div>
  );
}

/* ---------- 7: HTTPS for agents ---------- */

function Https() {
  return (
    <div className="absolute inset-x-[7%] top-[40%] bottom-24 flex flex-col">
      <div className="border-line bg-line grid grid-cols-2 gap-px overflow-hidden rounded-xs border">
        <div className="bg-surface p-10">
          <p className="text-muted font-mono text-2xl">2000</p>
          <p className="mt-4 text-[52px] leading-none font-semibold tracking-[-0.04em]">
            HTTPS
          </p>
          <p className="text-muted mt-5 text-[30px] leading-snug tracking-[-0.02em]">
            Your credit card, safe on the internet.
          </p>
        </div>
        <div className="bg-surface p-10">
          <p className="text-hat font-mono text-2xl">2026</p>
          <p className="mt-4 text-[52px] leading-none font-semibold tracking-[-0.04em]">
            {NAME}
          </p>
          <p className="mt-5 text-[30px] leading-snug tracking-[-0.02em]">
            The security layer for agents.
          </p>
        </div>
      </div>
      <p className="text-muted mt-auto text-center text-2xl">
        {NAME} {BY}
      </p>
    </div>
  );
}
