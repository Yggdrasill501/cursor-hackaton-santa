import type { ReactNode } from "react";
import { Real, Tok } from "./chips";
import { Mark } from "./mark";

/** Change the name here once it's decided. */
export const NAME = "Blinder";
export const BY = "by Agentic North Pole";
export const TAGLINE =
  "Superintelligence that works for you without knowing who you are.";

function Kicker({ children }: { children: ReactNode }) {
  return (
    <p className="text-muted mb-6 text-sm font-medium tracking-[0.14em] uppercase">
      {children}
    </p>
  );
}

function Centered({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto flex h-full max-w-6xl flex-col justify-center px-14 pb-16">
      {children}
    </div>
  );
}

export function HeroSlide() {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-10 pb-10">
      <Mark
        className="w-[min(440px,60vw)]"
        title={`${NAME} logo: a drone wearing an elf hat`}
      />
      <h1 className="text-[96px] leading-none font-semibold tracking-[-0.045em]">
        {NAME}
      </h1>
      <p className="text-muted -mt-4 text-3xl">{BY}</p>
    </div>
  );
}

export function ProblemSlide() {
  return (
    <Centered>
      <Kicker>2026</Kicker>
      <h2 className="max-w-5xl text-[72px] leading-[1.02] font-semibold tracking-[-0.04em]">
        Everyone has superintelligence.{" "}
        <span className="text-muted">Nobody trusts it with their data.</span>
      </h2>
      <div className="border-line bg-line mt-16 grid grid-cols-2 gap-px overflow-hidden rounded-xs border">
        <div className="bg-surface p-8">
          <p className="text-muted mb-3 text-sm font-medium tracking-[0.14em] uppercase">
            Then
          </p>
          <p className="text-2xl leading-snug tracking-[-0.01em]">
            HTTPS let you type your card number into a website you don&apos;t
            trust.
          </p>
        </div>
        <div className="bg-surface p-8">
          <p className="text-hat mb-3 text-sm font-medium tracking-[0.14em] uppercase">
            Now
          </p>
          <p className="text-2xl leading-snug tracking-[-0.01em]">
            {NAME} lets you give superintelligence a job without giving it your
            data.
          </p>
        </div>
      </div>
    </Centered>
  );
}

export function IdeaSlide() {
  return (
    <Centered>
      <Kicker>The idea</Kicker>
      <h2 className="max-w-5xl text-[56px] leading-[1.05] font-semibold tracking-[-0.035em]">
        {TAGLINE}
      </h2>
      <div className="mt-14 grid grid-cols-[1fr_64px_1fr] items-stretch">
        <div className="border-line bg-surface rounded-xs border p-8">
          <p className="text-muted mb-4 text-sm font-medium tracking-[0.14em] uppercase">
            What superintelligence sees
          </p>
          <p className="text-[26px] leading-normal tracking-[-0.01em]">
            &ldquo;Dear Santa, my name is <Tok>Child_7</Tok>. Please can I get
            Robotic toy army? I live on the <Tok>Address_1</Tok>{" "}
            <Tok>City_5</Tok>.&rdquo;
          </p>
        </div>
        <div
          className="text-muted grid place-items-center text-3xl"
          aria-hidden
        >
          →
        </div>
        <div className="bg-surface rounded-xs border border-[#f4d58d59] p-8">
          <p className="text-candle mb-4 text-sm font-medium tracking-[0.14em] uppercase">
            What really happens
          </p>
          <p className="text-[26px] leading-normal tracking-[-0.01em]">
            A robotic toy army is under <Real>Peter Theil</Real>&apos;s tree in{" "}
            <Real>New York</Real>.
          </p>
        </div>
      </div>
      <p className="text-muted mt-10 text-center text-2xl">
        Superintelligence only knew <Tok>Child_7</Tok>.
      </p>
    </Centered>
  );
}

export function FinalSlide() {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-10 px-14 pb-16 text-center">
      <Mark className="w-40" />
      <h2 className="max-w-5xl text-[64px] leading-[1.05] font-semibold tracking-[-0.04em]">
        {TAGLINE}
      </h2>
      <p className="text-muted text-2xl">
        Workers: swappable. <span className="text-snow">Data: never seen.</span>
      </p>
      <p className="text-muted text-xl">
        {NAME} {BY}
      </p>
    </div>
  );
}
