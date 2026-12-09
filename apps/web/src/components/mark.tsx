/** The elf-drone (specs/logo/mark-animated.svg), cropped. Ink follows currentColor; the hat stays red. */
export function Mark({
  className,
  title,
}: {
  className?: string;
  title?: string;
}) {
  return (
    <svg
      viewBox="24 96 464 324"
      className={className}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <g transform="translate(0 62)">
        <g className="mark-craft">
          <g fill="currentColor">
            <rect
              className="mark-rotor"
              x="31"
              y="205"
              width="128"
              height="18"
            />
            <rect
              className="mark-rotor mark-rotor--r"
              x="353"
              y="205"
              width="128"
              height="18"
            />
          </g>
          <g
            fill="none"
            stroke="currentColor"
            strokeWidth="18"
            strokeLinecap="square"
          >
            <polyline points="95,214 95,318 188,318" />
            <polyline points="417,214 417,318 324,318" />
          </g>
          <g fill="currentColor">
            <polygon points="190,262 128,226 190,306" />
            <polygon points="322,262 384,226 322,306" />
            <path
              fillRule="evenodd"
              d="M188 254 H324 V344 H188 Z M234 299 a22 22 0 1 0 44 0 a22 22 0 1 0 -44 0 Z"
            />
            <circle cx="256" cy="299" r="9" />
          </g>
          <polygon points="256,44 320,232 192,232" fill="var(--color-hat)" />
          <rect x="172" y="228" width="168" height="18" fill="currentColor" />
        </g>
      </g>
    </svg>
  );
}
