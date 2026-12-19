import { Suspense } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import {
  ArrowLeftRight, ChartPie, FileBarChart, Landmark, LayoutDashboard, LogOut, Moon, Plus, Settings, Shapes, Sun, Target, MoreHorizontal, FlaskConical, RotateCcw, Monitor,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { useData } from '@/contexts/DataContext';
import { useTheme } from '@/contexts/ThemeContext';
import { useQuickAdd } from '@/contexts/QuickAddContext';
import { useBrowserNotifications } from '@/hooks/useBrowserNotifications';
import { Button, Skeleton } from '@/components/ui/primitives';
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@/components/ui/overlays';
import { MonthPicker } from '@/components/common/MonthPicker';
import { NotificationBell } from './NotificationCenter';
import { SyncIndicator } from './SyncIndicator';
import { Logo } from './Logo';
import { cn } from '@/utils/cn';
import { UpdatePrompt } from './UpdatePrompt';

const NAV = [
  { to: '/', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/transactions', label: 'Transactions', icon: ArrowLeftRight },
  { to: '/budgets', label: 'Budgets', icon: Target },
  { to: '/insights', label: 'Insights', icon: ChartPie },
  { to: '/reports', label: 'Reports', icon: FileBarChart },
  { to: '/accounts', label: 'Accounts', icon: Landmark },
  { to: '/categories', label: 'Categories', icon: Shapes },
  { to: '/settings', label: 'Settings', icon: Settings },
];

const PERIOD_PAGES = ['/', '/insights', '/reports', '/budgets'];

export function AppLayout() {
  const { mode, exitDemo, resetDemo } = useData();
  const { signOut, user } = useAuth();
  const { open } = useQuickAdd();
  const loc = useLocation();
  useBrowserNotifications();
  const showPeriod = PERIOD_PAGES.includes(loc.pathname);

  return (
    <div className="min-h-dvh">

      {/* Desktop sidebar */}
      <aside className="no-print fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-border bg-surface/60 px-3 py-4 backdrop-blur lg:flex">
        <div className="px-2 pb-5">
          <Logo />
        </div>
        <Button variant="primary" className="mb-4 w-full justify-start" onClick={() => open()}>
          <Plus /> Add transaction
          <kbd className="ml-auto rounded border border-white/25 px-1.5 text-[11px] opacity-70">N</kbd>
        </Button>
        <nav className="flex flex-1 flex-col gap-0.5">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                cn('flex items-center gap-3 rounded-xl px-3 py-2 text-[14px] font-medium transition-colors', isActive ? 'bg-surface-2 text-fg' : 'text-fg-muted hover:bg-surface-2/70 hover:text-fg')
              }
            >
              <Icon className="size-[18px]" />
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="border-t border-border pt-3">
          <UserMenu email={mode === 'demo' ? 'Demo user' : user?.email ?? ''} onSignOut={mode === 'demo' ? exitDemo : signOut} demo={mode === 'demo'} />
        </div>
      </aside>

      <div className="lg:pl-60">
        {mode === 'demo' && (
          <div className="no-print flex items-center justify-center gap-3 bg-info-soft px-4 py-1.5 text-center text-[12.5px] text-info">
            <FlaskConical className="size-3.5 shrink-0" />
            <span>
              <strong>Demo mode</strong> — illustrative sample data stored only in this browser. Not your real finances.
            </span>
            <button className="hidden font-medium underline-offset-2 hover:underline sm:inline" onClick={() => { resetDemo(); toast.success('Demo data reset'); }}>
              Reset
            </button>
            <button className="font-medium underline-offset-2 hover:underline" onClick={exitDemo}>
              Exit
            </button>
          </div>
        )}
        <header className="no-print sticky top-0 z-20 flex h-14 items-center gap-2 border-b border-border bg-bg/85 px-3 backdrop-blur sm:px-5">
          <div className="lg:hidden">
            <Logo compact />
          </div>
          <div className="flex flex-1 justify-center lg:justify-start">{showPeriod && <MonthPicker allowCustom={loc.pathname !== '/budgets'} />}</div>
          <SyncIndicator />
          <ThemeToggle />
          <NotificationBell />
        </header>

        <main className="mx-auto w-full max-w-6xl px-3 pt-4 pb-28 sm:px-5 lg:pb-12">
          <Suspense fallback={<PageSkeleton />}>
            <Outlet />
          </Suspense>
        </main>
      </div>

      <MobileNav onAdd={() => open()} />
      <UpdatePrompt />
    </div>
  );
}

function PageSkeleton() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-8 w-48" />
      <div className="grid gap-3 sm:grid-cols-3">
        <Skeleton className="h-28" />
        <Skeleton className="h-28" />
        <Skeleton className="h-28" />
      </div>
      <Skeleton className="h-72" />
    </div>
  );
}

function ThemeToggle() {
  const { theme, resolved, setTheme } = useTheme();
  return (
    <Menu>
      <MenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Theme">
          {resolved === 'dark' ? <Moon /> : <Sun />}
        </Button>
      </MenuTrigger>
      <MenuContent>
        <MenuItem icon={<Sun />} onSelect={() => setTheme('light')}>
          Light {theme === 'light' && '✓'}
        </MenuItem>
        <MenuItem icon={<Moon />} onSelect={() => setTheme('dark')}>
          Dark {theme === 'dark' && '✓'}
        </MenuItem>
        <MenuItem icon={<Monitor />} onSelect={() => setTheme('system')}>
          System {theme === 'system' && '✓'}
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}

function UserMenu({ email, onSignOut, demo }: { email: string; onSignOut: () => void; demo: boolean }) {
  const { resetDemo } = useData();
  return (
    <Menu>
      <MenuTrigger asChild>
        <button className="flex w-full items-center gap-2.5 rounded-xl px-2 py-2 text-left hover:bg-surface-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-surface-2 text-[13px] font-semibold uppercase">{email.slice(0, 1) || '?'}</span>
          <span className="min-w-0 flex-1 truncate text-[13px] text-fg-muted">{email}</span>
        </button>
      </MenuTrigger>
      <MenuContent align="start">
        {demo && (
          <MenuItem icon={<RotateCcw />} onSelect={() => { resetDemo(); toast.success('Demo data reset'); }}>
            Reset demo data
          </MenuItem>
        )}
        {demo && <MenuSeparator />}
        <MenuItem icon={<LogOut />} onSelect={onSignOut}>
          {demo ? 'Exit demo' : 'Sign out'}
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}

function MobileNav({ onAdd }: { onAdd: () => void }) {
  const items = [NAV[0], NAV[1], null, NAV[2]];
  const more = [NAV[3], NAV[4], NAV[5], NAV[6], NAV[7]];
  const loc = useLocation();
  const nav = useNavigate();
  const moreActive = more.some((m) => loc.pathname.startsWith(m.to));
  return (
    <nav className="no-print safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface/95 backdrop-blur lg:hidden" aria-label="Primary">
      <div className="mx-auto grid max-w-lg grid-cols-5 items-end px-2 pt-1.5 pb-1.5">
        {items.map((item, i) =>
          item ? (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => cn('flex flex-col items-center gap-0.5 rounded-xl py-1 text-[10.5px] font-medium', isActive ? 'text-fg' : 'text-fg-subtle')}
            >
              <item.icon className="size-[22px]" />
              {item.label}
            </NavLink>
          ) : (
            <div key={`add-${i}`} className="flex justify-center">
              <button onClick={onAdd} aria-label="Add transaction" className="-mt-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-accent text-accent-fg shadow-pop active:scale-95">
                <Plus className="size-7" />
              </button>
            </div>
          ),
        )}
        <Menu>
          <MenuTrigger asChild>
            <button className={cn('flex flex-col items-center gap-0.5 rounded-xl py-1 text-[10.5px] font-medium', moreActive ? 'text-fg' : 'text-fg-subtle')}>
              <MoreHorizontal className="size-[22px]" />
              More
            </button>
          </MenuTrigger>
          <MenuContent align="end">
            {more.map((m) => (
              <MenuItem key={m.to} icon={<m.icon />} onSelect={() => nav(m.to)}>
                {m.label}
              </MenuItem>
            ))}
          </MenuContent>
        </Menu>
      </div>
    </nav>
  );
}
