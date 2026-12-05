interface UsupLogoProps {
  size?: number;
  showWordmark?: boolean;
  className?: string;
}

export function UsupLogo({ size = 28, showWordmark = true, className = '' }: UsupLogoProps) {
  return (
    <span className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 36 36"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect
          x="1.5"
          y="1.5"
          width="33"
          height="33"
          rx="9.5"
          className="fill-slate-900 dark:fill-white"
        />
        <path
          d="M11.5 11V19.2C11.5 22.8 14.3 25.5 18 25.5C21.7 25.5 24.5 22.8 24.5 19.2V11"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          className="text-white dark:text-slate-900"
        />
        <path
          d="M18 10.5L20.1 15.2L24.8 17.3L20.1 19.4L18 24.1L15.9 19.4L11.2 17.3L15.9 15.2L18 10.5Z"
          style={{ fill: 'var(--usup-accent)' }}
        />
      </svg>
      {showWordmark && (
        <span className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0">
          USUP AI
        </span>
      )}
    </span>
  );
}
