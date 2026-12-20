import { lazy, Suspense } from 'react';
import { BrowserRouter, MemoryRouter, Navigate, Route, Routes } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { ThemeProvider, useTheme } from '@/contexts/ThemeContext';
import { AuthProvider, useAuth } from '@/contexts/AuthContext';
import { DataProvider, useData } from '@/contexts/DataContext';
import { PeriodProvider } from '@/contexts/PeriodContext';
import { QuickAddProvider } from '@/contexts/QuickAddContext';
import { AppLayout } from '@/components/layout/AppLayout';
import { useProfile } from '@/hooks/queries';
import { useAutoRecurring } from '@/hooks/useAutoRecurring';
import { ForgotPasswordPage, LoginPage, RegisterPage, ResetPasswordPage } from '@/pages/AuthPages';
import SetupPage from '@/pages/SetupPage';
import OverviewPage from '@/pages/OverviewPage';
import { Button, Skeleton } from '@/components/ui/primitives';
import { LogoMark } from '@/components/layout/Logo';

const TransactionsPage = lazy(() => import('@/pages/TransactionsPage'));
const BudgetsPage = lazy(() => import('@/pages/BudgetsPage'));
const InsightsPage = lazy(() => import('@/pages/InsightsPage'));
const ReportsPage = lazy(() => import('@/pages/ReportsPage'));
const AccountsPage = lazy(() => import('@/pages/AccountsPage'));
const CategoriesPage = lazy(() => import('@/pages/CategoriesPage'));
const SettingsPage = lazy(() => import('@/pages/SettingsPage'));
const OnboardingPage = lazy(() => import('@/pages/OnboardingPage'));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 15_000, retry: (n, e) => n < 2 && !/permission|expired/i.test((e as Error).message), refetchOnWindowFocus: false },
  },
});

function Splash() {
  return (
    <div className="flex min-h-dvh items-center justify-center">
      <LogoMark className="h-10 w-10 animate-pulse" />
    </div>
  );
}

function AppRoutes() {
  const auth = useAuth();
  const { repo, mode } = useData();

  if (auth.loading) return <Splash />;
  if (auth.recovery) return <ResetPasswordPage />;

  // Not signed in and not in demo
  if (!repo) {
    if (!auth.configured) return <SetupPage />;
    return (
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }
  return <SignedIn key={mode} />;
}

function SignedIn() {
  const profile = useProfile();
  const { mode } = useData();
  useAutoRecurring();
  if (profile.isLoading) return <Splash />;
  if (profile.error)
    return (
      <div className="mx-auto max-w-md px-4 py-20 text-center">
        <p className="font-semibold">Couldn't reach your Sailors Mtracker database</p>
        <p className="mt-2 text-[13.5px] text-fg-muted">{(profile.error as Error).message}</p>
        <p className="mt-2 text-[12.5px] text-fg-subtle">If this is a new Supabase project, make sure the SQL migrations have been run (see README).</p>
        <Button className="mt-4" onClick={() => profile.refetch()}>Try again</Button>
      </div>
    );
  if (mode === 'cloud' && profile.data && !profile.data.onboarding_completed) {
    return (
      <Suspense fallback={<Splash />}>
        <OnboardingPage />
      </Suspense>
    );
  }
  return (
    <PeriodProvider>
      <QuickAddProvider>
        <Routes>
          <Route element={<AppLayout />}>
            <Route index element={<OverviewPage />} />
            <Route path="transactions" element={<TransactionsPage />} />
            <Route path="budgets" element={<BudgetsPage />} />
            <Route path="insights" element={<InsightsPage />} />
            <Route path="reports" element={<ReportsPage />} />
            <Route path="accounts" element={<AccountsPage />} />
            <Route path="categories" element={<CategoriesPage />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="*" element={<NotFound />} />
          </Route>
          <Route path="/login" element={<Navigate to="/" replace />} />
          <Route path="/register" element={<Navigate to="/" replace />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
        </Routes>
      </QuickAddProvider>
    </PeriodProvider>
  );
}

function NotFound() {
  return (
    <div className="py-20 text-center">
      <p className="text-[18px] font-semibold">Page not found</p>
      <a href={import.meta.env.BASE_URL} className="mt-2 inline-block text-[14px] text-fg-muted hover:text-fg">Go to Overview</a>
    </div>
  );
}

/** In-memory routing is only used for the sandboxed demo build (VITE_ROUTER=memory). */
function Router({ children }: { children: React.ReactNode }) {
  if (import.meta.env.VITE_ROUTER === 'memory') return <MemoryRouter>{children}</MemoryRouter>;
  return <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '') || undefined}>{children}</BrowserRouter>;
}

function ThemedToaster() {
  const { resolved } = useTheme();
  return <Toaster theme={resolved} position="top-center" richColors closeButton toastOptions={{ className: 'text-[13.5px]' }} />;
}

export default function App() {
  return (
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <Router>
            <DataProvider>
              <Suspense fallback={<Skeleton className="m-6 h-40" />}>
                <AppRoutes />
              </Suspense>
            </DataProvider>
          </Router>
          <ThemedToaster />
        </AuthProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}
