interface NovaLogoProps {
  compact?: boolean;
  className?: string;
}

export function NovaLogo({ compact = false, className = '' }: NovaLogoProps) {
  return (
    <div className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <svg
        width={compact ? 26 : 30}
        height={compact ? 26 : 30}
        viewBox="0 0 36 36"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <defs>
          <linearGradient id="nova-ring-grad" x1="4" y1="4" x2="32" y2="32" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#60A5FA" />
            <stop offset="52%" stopColor="#3B82F6" />
            <stop offset="100%" stopColor="#8B5CF6" />
          </linearGradient>
          <radialGradient id="nova-core-grad" cx="50%" cy="45%" r="55%">
            <stop offset="0%" stopColor="#E0F2FE" stopOpacity="0.95" />
            <stop offset="55%" stopColor="#60A5FA" stopOpacity="0.7" />
            <stop offset="100%" stopColor="#7C3AED" stopOpacity="0.1" />
          </radialGradient>
        </defs>
        <circle cx="18" cy="18" r="15.5" stroke="url(#nova-ring-grad)" strokeWidth="1.6" strokeOpacity="0.9" />
        <ellipse
          cx="18"
          cy="18"
          rx="14"
          ry="6.5"
          transform="rotate(-28 18 18)"
          stroke="url(#nova-ring-grad)"
          strokeWidth="1.2"
          strokeOpacity="0.65"
        />
        <ellipse
          cx="18"
          cy="18"
          rx="14"
          ry="6.5"
          transform="rotate(34 18 18)"
          stroke="#A78BFA"
          strokeWidth="1.0"
          strokeOpacity="0.45"
        />
        <circle cx="18" cy="18" r="6" fill="url(#nova-core-grad)" />
        <circle cx="18" cy="18" r="2.2" fill="#FFFFFF" />
      </svg>
      {!compact && (
        <span
          className="font-semibold tracking-[0.14em] text-[15px] text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          NOVA <span className="font-normal text-slate-500 dark:text-slate-400">AI</span>
        </span>
      )}
    </div>
  );
}
