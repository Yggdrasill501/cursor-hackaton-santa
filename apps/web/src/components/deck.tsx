"use client";

import {
  useCallback,
  useEffect,
  useSyncExternalStore,
  type ComponentType,
} from "react";
import { DemoSlide } from "./demo/demo-slide";
import { Mark } from "./mark";
import { FinalSlide, HeroSlide, IdeaSlide, NAME, ProblemSlide } from "./slides";
import { Snow } from "./snow";

/** Cue words match the pitch script in docs/plan.md. */
const SLIDES: {
  id: string;
  cue: string;
  Slide: ComponentType<{ active: boolean }>;
}[] = [
  { id: "drone", cue: "ELVES", Slide: HeroSlide },
  { id: "2026", cue: "2026", Slide: ProblemSlide },
  { id: "idea", cue: "BLIND", Slide: IdeaSlide },
  { id: "demo", cue: "WATCH", Slide: DemoSlide },
  { id: "end", cue: "PALANTIR", Slide: FinalSlide },
];

// The current slide lives in the URL hash (#demo), so a reload stays put.
function subscribe(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}
function hashIndex() {
  const i = SLIDES.findIndex((s) => `#${s.id}` === window.location.hash);
  return Math.max(i, 0);
}

export function Deck() {
  const index = useSyncExternalStore(subscribe, hashIndex, () => 0);

  const go = useCallback((i: number) => {
    const slide = SLIDES[Math.min(Math.max(i, 0), SLIDES.length - 1)];
    if (slide) window.location.hash = slide.id;
  }, []);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (
        e.target instanceof HTMLElement &&
        e.target.closest("input, textarea, select")
      )
        return;
      if (["ArrowRight", "PageDown", " "].includes(e.key)) go(index + 1);
      else if (["ArrowLeft", "PageUp"].includes(e.key)) go(index - 1);
      else if (e.key === "Home") go(0);
      else if (e.key === "End") go(SLIDES.length - 1);
      else return;
      e.preventDefault();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, index]);

  const current = SLIDES[index];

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
          <Slide active={i === index} />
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
        </button>
      )}

      <nav
        className="absolute inset-x-10 bottom-7 flex items-center justify-between"
        aria-label="Slides"
      >
        <span className="text-muted w-40 font-mono text-sm tracking-widest">
          {current?.cue}
        </span>
        <div className="flex items-center gap-2.5">
          {SLIDES.map((s, i) => (
            <button
              key={s.id}
              type="button"
              aria-label={`Go to slide ${i + 1}`}
              aria-current={i === index}
              onClick={() => go(i)}
              className={`h-1 rounded-full transition-all ${i === index ? "bg-snow w-8" : "bg-line-strong hover:bg-muted w-4"}`}
            />
          ))}
        </div>
        <div className="flex w-40 justify-end gap-2">
          <ArrowButton
            label="Previous slide"
            disabled={index === 0}
            onClick={() => go(index - 1)}
          >
            ←
          </ArrowButton>
          <ArrowButton
            label="Next slide"
            disabled={index === SLIDES.length - 1}
            onClick={() => go(index + 1)}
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
