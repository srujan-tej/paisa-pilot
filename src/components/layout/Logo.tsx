export function LogoMark({ className = 'h-7 w-7' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <rect width="32" height="32" rx="9" className="fill-fg" />
      <path d="M9 22.5 15.2 9.5c.3-.6 1.2-.6 1.5 0L23 22.5" fill="none" className="stroke-bg" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M11.6 17.4h8.8" className="stroke-bg" strokeWidth="2.4" strokeLinecap="round" />
      <circle cx="16" cy="24.2" r="1.6" className="fill-positive" />
    </svg>
  );
}

export function Logo({ compact }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <LogoMark />
      {!compact && <span className="text-[16px] font-semibold tracking-tight">Sailors Mtracker</span>}
    </div>
  );
}
