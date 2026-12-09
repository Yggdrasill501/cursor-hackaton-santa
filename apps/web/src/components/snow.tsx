import type { CSSProperties } from "react";

// Deterministic, so server and client render the same flakes.
function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

const random = rng(24);
const SIZES = [2, 2, 3, 3, 4, 5];

const FLAKES = Array.from({ length: 90 }, () => {
  const size = SIZES[Math.floor(random() * SIZES.length)] ?? 2;
  const duration = 12 + Math.floor(random() * 19);
  return {
    "--x": `${(random() * 100).toFixed(1)}%`,
    "--s": `${size}px`,
    "--d": `${duration}s`,
    "--t": `${-Math.floor(random() * duration)}s`,
    "--o": (size >= 3 ? 0.3 + random() * 0.55 : 0.2 + random() * 0.3).toFixed(
      2,
    ),
  } as CSSProperties;
});

export function Snow() {
  return (
    <div
      className="pointer-events-none fixed inset-0 overflow-hidden"
      aria-hidden
    >
      {FLAKES.map((style, i) => (
        <i key={i} className="flake" style={style} />
      ))}
    </div>
  );
}
