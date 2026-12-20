import { CloudCog, FlaskConical, ShieldCheck, Wallet } from 'lucide-react';
import { useData } from '@/contexts/DataContext';
import { Button, Card } from '@/components/ui/primitives';
import { Logo } from '@/components/layout/Logo';

/** Shown when Supabase environment variables are missing. */
export default function SetupPage() {
  const { enterDemo } = useData();
  return (
    <div className="mx-auto flex min-h-dvh max-w-2xl flex-col justify-center px-4 py-10">
      <Logo />
      <h1 className="mt-8 text-[30px] leading-tight font-semibold tracking-tight">Know where every rupee goes.</h1>
      <p className="mt-2 text-[15px] text-fg-muted">Sailors Mtracker tracks income, spending, budgets and accounts — and tells you, mid-month, exactly where you stand.</p>

      <div className="mt-8 grid gap-3 sm:grid-cols-2">
        <Card className="flex flex-col p-5">
          <FlaskConical className="size-5 text-info" />
          <p className="mt-3 font-semibold">Try the demo</p>
          <p className="mt-1 flex-1 text-[13.5px] text-fg-muted">Explore with clearly labelled sample data. Everything stays in this browser.</p>
          <Button variant="primary" className="mt-4" onClick={enterDemo}>Open demo</Button>
        </Card>
        <Card className="flex flex-col p-5">
          <CloudCog className="size-5 text-positive" />
          <p className="mt-3 font-semibold">Connect Supabase</p>
          <p className="mt-1 flex-1 text-[13.5px] text-fg-muted">For your real data and sync across devices, add your project's keys and redeploy.</p>
          <pre className="mt-3 overflow-x-auto rounded-lg bg-surface-2 p-3 text-[12px] leading-relaxed">
{`VITE_SUPABASE_URL=https://xxxx.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_…`}
          </pre>
          <p className="mt-2 text-[12px] text-fg-subtle">Then run the SQL migrations. Full steps are in README.md.</p>
        </Card>
      </div>
      <div className="mt-6 flex flex-wrap gap-x-6 gap-y-2 text-[12.5px] text-fg-muted">
        <span className="flex items-center gap-1.5"><ShieldCheck className="size-4" />Row-level security per user</span>
        <span className="flex items-center gap-1.5"><Wallet className="size-4" />Money stored as exact paise</span>
      </div>
    </div>
  );
}
