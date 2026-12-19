import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { getSupabase, isSupabaseConfigured } from '@/services/supabaseClient';

interface AuthCtx {
  configured: boolean;
  loading: boolean;
  session: Session | null;
  user: User | null;
  /** true after following a password-recovery link */
  recovery: boolean;
  clearRecovery: () => void;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string, fullName: string) => Promise<{ needsConfirmation: boolean }>;
  signInWithGoogle: () => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  updatePassword: (password: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const Ctx = createContext<AuthCtx | null>(null);

const redirectBase = () => `${window.location.origin}${import.meta.env.BASE_URL}`;

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(isSupabaseConfigured);
  const [recovery, setRecovery] = useState(false);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    const sb = getSupabase();
    sb.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setLoading(false);
    });
    const { data } = sb.auth.onAuthStateChange((event, s) => {
      setSession(s);
      if (event === 'PASSWORD_RECOVERY') setRecovery(true);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const value: AuthCtx = {
    configured: isSupabaseConfigured,
    loading,
    session,
    user: session?.user ?? null,
    recovery,
    clearRecovery: () => setRecovery(false),
    async signIn(email, password) {
      const { error } = await getSupabase().auth.signInWithPassword({ email, password });
      if (error) throw new Error(error.message === 'Invalid login credentials' ? 'Incorrect email or password.' : error.message);
    },
    async signUp(email, password, fullName) {
      const { data, error } = await getSupabase().auth.signUp({
        email,
        password,
        options: { data: { full_name: fullName }, emailRedirectTo: redirectBase() },
      });
      if (error) throw error;
      return { needsConfirmation: !data.session };
    },
    async signInWithGoogle() {
      const { error } = await getSupabase().auth.signInWithOAuth({ provider: 'google', options: { redirectTo: redirectBase() } });
      if (error) throw error;
    },
    async sendPasswordReset(email) {
      const { error } = await getSupabase().auth.resetPasswordForEmail(email, { redirectTo: `${redirectBase()}reset-password` });
      if (error) throw error;
    },
    async updatePassword(password) {
      const { error } = await getSupabase().auth.updateUser({ password });
      if (error) throw error;
      setRecovery(false);
    },
    async signOut() {
      await getSupabase().auth.signOut();
    },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useAuth outside AuthProvider');
  return c;
}
