export function BayangLogo({
  size = 44,
  showWordmark = true,
  wordmarkClassName = 'text-2xl',
}: {
  size?: number;
  showWordmark?: boolean;
  wordmarkClassName?: string;
}) {
  return (
    <div className="inline-flex items-center gap-3 select-none">
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="shrink-0"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="bayangGrad" x1="8" y1="6" x2="56" y2="58" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#3B82F6" />
            <stop offset="58%" stopColor="#4F46E5" />
            <stop offset="100%" stopColor="#7C3AED" />
          </linearGradient>
          <linearGradient id="bayangSlice" x1="18" y1="12" x2="48" y2="52" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#E0F2FE" />
            <stop offset="100%" stopColor="#93C5FD" stopOpacity="0.4" />
          </linearGradient>
        </defs>
        <rect x="4" y="4" width="56" height="56" rx="16" fill="#0F172A" stroke="url(#bayangGrad)" strokeWidth="2" />
        {/* Dual split diamond card silhouette representing hidden identity & shadow */}
        <path
          d="M32 13L49 32L32 51V13Z"
          fill="url(#bayangGrad)"
        />
        <path
          d="M32 13L15 32L32 51V13Z"
          fill="#1E293B"
          stroke="#60A5FA"
          strokeWidth="1.5"
          strokeOpacity="0.6"
        />
        {/* Subtle eye-aperture center line */}
        <circle cx="32" cy="32" r="5.5" fill="#0B0F17" stroke="url(#bayangSlice)" strokeWidth="2" />
        <circle cx="32" cy="32" r="2" fill="#60A5FA" />
      </svg>
      {showWordmark && (
        <span
          className={`font-display font-bold tracking-[0.14em] text-slate-900 dark:text-slate-50 whitespace-nowrap ${wordmarkClassName}`}
        >
          BAYANG
        </span>
      )}
    </div>
  );
}
