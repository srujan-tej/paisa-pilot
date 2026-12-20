export function LogoMark({ className = 'h-7 w-7' }: { className?: string }) {
  return <img src={`${import.meta.env.BASE_URL}icons/logo-mark.png`} alt="" aria-hidden="true" className={`${className} rounded-lg shadow-card ring-1 ring-black/5`} draggable={false} />;
}

export function Logo({ compact }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <LogoMark />
      {!compact && <span className="text-[16px] font-semibold tracking-tight">Sailors Mtracker</span>}
    </div>
  );
}
