"use client";

import {
  useCallback,
  useEffect,
  useSyncExternalStore,
  type ComponentType,
} from "react";
import { DemoSlide } from "./demo/demo-slide";
import { Mark } from "./mark";
import { PITCH_CUES, PitchSlide } from "./pitch";
import { BY, FinalSlide, IdeaSlide, NAME, ProblemSlide } from "./slides";
import { Snow } from "./snow";

/** #drone is the pitch: one screen that builds step by step. The rest is backup. */
const SLIDES: {
  id: string;
  cues: readonly string[];
  Slide: ComponentType<{ active: boolean; step: number }>;
}[] = [
  { id: "drone", cues: PITCH_CUES, Slide: PitchSlide },
  { id: "2026", cues: ["2026"], Slide: ProblemSlide },
  { id: "idea", cues: ["BLIND"], Slide: IdeaSlide },
  { id: "demo", cues: ["WATCH"], Slide: DemoSlide },
  { id: "end", cues: ["PALANTIR"], Slide: FinalSlide },
];

/** Every step of every slide, in order. The hash is #drone, #drone/1, #drone/2, … */
const FRAMES = SLIDES.flatMap((s, slide) =>
  s.cues.map((cue, step) => ({
    slide,
    step,
    cue,
    hash: step === 0 ? s.id : `${s.id}/${step}`,
  })),
);

// The current frame lives in the URL hash, so a reload stays put.
function subscribe(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}
function frameIndex() {
  const hash = window.location.hash.slice(1);
  const exact = FRAMES.findIndex((f) => f.hash === hash);
  if (exact >= 0) return exact;
  const id = hash.split("/")[0];
  return Math.max(
    FRAMES.findIndex((f) => f.hash === id),
    0,
  );
}

export function Deck() {
  const frame = useSyncExternalStore(subscribe, frameIndex, () => 0);
  const current = FRAMES[frame] ?? FRAMES[0]!;
  const index = current.slide;

  const go = useCallback((i: number) => {
    const f = FRAMES[Math.min(Math.max(i, 0), FRAMES.length - 1)];
    if (f) window.location.hash = f.hash;
  }, []);
  const goSlide = useCallback(
    (slide: number) => go(FRAMES.findIndex((f) => f.slide === slide)),
    [go],
  );

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (
        e.target instanceof HTMLElement &&
        e.target.closest("input, textarea, select")
      )
        return;
      if (["ArrowRight", "PageDown", " "].includes(e.key)) go(frame + 1);
      else if (["ArrowLeft", "PageUp"].includes(e.key)) go(frame - 1);
      else if (e.key === "Home") go(0);
      else if (e.key === "End") go(FRAMES.length - 1);
      else return;
      e.preventDefault();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, frame]);

  return (
    <main className="fixed inset-0 overflow-hidden">
      <Snow />

      {SLIDES.map(({ id, Slide }, i) => (
        <section
          key={id}
          aria-roledescription="slide"
          aria-label={`${i + 1} of ${SLIDES.length}`}
          inert={i !== index}
          className="absolute inset-0 transition-[transform,opacity] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)]"
          style={{
            transform: `translateX(${(i - index) * 100}%)`,
            opacity: i === index ? 1 : 0,
          }}
        >
          <Slide
            active={i === index}
            step={
              i === index
                ? current.step
                : i < index
                  ? SLIDES[i]!.cues.length - 1
                  : 0
            }
          />
        </section>
      ))}

      {index > 0 && (
        <button
          type="button"
          onClick={() => go(0)}
          className="absolute top-8 left-10 flex items-center gap-3 text-xl font-semibold tracking-[-0.02em]"
        >
          <Mark className="w-11" />
          {NAME}
          <span className="text-muted font-normal">{BY}</span>
        </button>
      )}

      <nav
        className="absolute inset-x-10 bottom-7 flex items-center justify-between"
        aria-label="Slides"
      >
        <span className="text-muted w-64 font-mono text-sm tracking-widest">
          {current.cue}
        </span>
        <div className="flex items-center gap-2.5">
          {SLIDES.map((s, i) => (
            <button
              key={s.id}
              type="button"
              aria-label={`Go to slide ${i + 1}`}
              aria-current={i === index}
              onClick={() => goSlide(i)}
              className={`h-1 rounded-full transition-all ${i === index ? "bg-snow w-8" : "bg-line-strong hover:bg-muted w-4"}`}
            />
          ))}
        </div>
        <div className="flex w-64 items-center justify-end gap-2">
          {SLIDES[index]!.cues.length > 1 && (
            <span className="text-muted mr-2 font-mono text-sm">
              {current.step + 1}/{SLIDES[index]!.cues.length}
            </span>
          )}
          <ArrowButton
            label="Previous step"
            disabled={frame === 0}
            onClick={() => go(frame - 1)}
          >
            ←
          </ArrowButton>
          <ArrowButton
            label="Next step"
            disabled={frame === FRAMES.length - 1}
            onClick={() => go(frame + 1)}
          >
            →
          </ArrowButton>
        </div>
      </nav>
    </main>
  );
}

function ArrowButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled: boolean;
  onClick: () => void;
  children: string;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="border-line-strong hover:bg-surface-2 grid size-10 place-items-center rounded-xs border text-lg transition-colors disabled:opacity-25"
    >
      {children}
    </button>
  );
}
