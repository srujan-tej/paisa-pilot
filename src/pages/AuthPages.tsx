import { useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { FlaskConical, MailCheck } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useData } from '@/contexts/DataContext';
import { Button, Card, Field, Input } from '@/components/ui/primitives';
import { Logo } from '@/components/layout/Logo';

export function AuthShell({ title, subtitle, children, footer }: { title: string; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center px-4 py-10">
      <div className="mb-6">
        <Logo />
      </div>
      <Card className="w-full max-w-sm p-6">
        <h1 className="text-[20px] font-semibold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-1 text-[13.5px] text-fg-muted">{subtitle}</p>}
        <div className="mt-5">{children}</div>
      </Card>
      {footer && <div className="mt-4 text-center text-[13.5px] text-fg-muted">{footer}</div>}
    </div>
  );
}

function DemoLink() {
  const { enterDemo } = useData();
  return (
    <button onClick={enterDemo} className="mt-3 inline-flex items-center gap-1.5 text-[13px] font-medium text-fg-muted hover:text-fg">
      <FlaskConical className="size-3.5" /> Explore the demo with sample data
    </button>
  );
}

const loginSchema = z.object({ email: z.string().email('Enter a valid email'), password: z.string().min(1, 'Enter your password') });

export function LoginPage() {
  const { signIn, signInWithGoogle } = useAuth();
  const nav = useNavigate();
  const f = useForm<z.infer<typeof loginSchema>>({ resolver: zodResolver(loginSchema) });
  const [err, setErr] = useState<string | null>(null);
  return (
    <AuthShell
      title="Sign in"
      subtitle="Know where every rupee goes — on every device."
      footer={
        <>
          New here? <Link to="/register" className="font-medium text-fg hover:underline">Create an account</Link>
          <br />
          <DemoLink />
        </>
      }
    >
      <form
        className="space-y-3"
        onSubmit={f.handleSubmit(async (v) => {
          setErr(null);
          try {
            await signIn(v.email, v.password);
            nav('/', { replace: true });
          } catch (e) {
            setErr((e as Error).message);
          }
        })}
      >
        {err && <p className="rounded-lg bg-danger-soft px-3 py-2 text-[13px] text-danger">{err}</p>}
        <Field label="Email" error={f.formState.errors.email?.message}>
          <Input type="email" autoComplete="email" {...f.register('email')} />
        </Field>
        <Field label="Password" error={f.formState.errors.password?.message}>
          <Input type="password" autoComplete="current-password" {...f.register('password')} />
        </Field>
        <div className="flex justify-end">
          <Link to="/forgot-password" className="text-[12.5px] text-fg-muted hover:text-fg">Forgot password?</Link>
        </div>
        <Button type="submit" variant="primary" className="w-full" loading={f.formState.isSubmitting}>Sign in</Button>
        <Button
          className="w-full"
          onClick={async () => {
            try {
              await signInWithGoogle();
            } catch (e) {
              toast.error(`Google sign-in isn't available: ${(e as Error).message}`);
            }
          }}
        >
          Continue with Google
        </Button>
      </form>
    </AuthShell>
  );
}

const registerSchema = z
  .object({
    name: z.string().trim().min(1, 'Enter your name').max(120),
    email: z.string().email('Enter a valid email'),
    password: z.string().min(8, 'Use at least 8 characters'),
    confirm: z.string(),
  })
  .refine((v) => v.password === v.confirm, { path: ['confirm'], message: "Passwords don't match" });

export function RegisterPage() {
  const { signUp } = useAuth();
  const nav = useNavigate();
  const [sent, setSent] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const f = useForm<z.infer<typeof registerSchema>>({ resolver: zodResolver(registerSchema) });
  if (sent)
    return (
      <AuthShell title="Check your email" footer={<Link to="/login" className="font-medium text-fg hover:underline">Back to sign in</Link>}>
        <div className="flex gap-3 text-[14px] text-fg-muted">
          <MailCheck className="size-5 shrink-0 text-positive" />
          <p>We sent a confirmation link to <strong className="text-fg">{sent}</strong>. Open it on this device to finish creating your account.</p>
        </div>
      </AuthShell>
    );
  return (
    <AuthShell title="Create your account" subtitle="Your data syncs securely across your devices." footer={<>Already have an account? <Link to="/login" className="font-medium text-fg hover:underline">Sign in</Link></>}>
      <form
        className="space-y-3"
        onSubmit={f.handleSubmit(async (v) => {
          setErr(null);
          try {
            const r = await signUp(v.email, v.password, v.name);
            if (r.needsConfirmation) setSent(v.email);
            else nav('/', { replace: true });
          } catch (e) {
            setErr((e as Error).message);
          }
        })}
      >
        {err && <p className="rounded-lg bg-danger-soft px-3 py-2 text-[13px] text-danger">{err}</p>}
        <Field label="Name" error={f.formState.errors.name?.message}>
          <Input autoComplete="name" {...f.register('name')} />
        </Field>
        <Field label="Email" error={f.formState.errors.email?.message}>
          <Input type="email" autoComplete="email" {...f.register('email')} />
        </Field>
        <Field label="Password" error={f.formState.errors.password?.message}>
          <Input type="password" autoComplete="new-password" {...f.register('password')} />
        </Field>
        <Field label="Confirm password" error={f.formState.errors.confirm?.message}>
          <Input type="password" autoComplete="new-password" {...f.register('confirm')} />
        </Field>
        <Button type="submit" variant="primary" className="w-full" loading={f.formState.isSubmitting}>Create account</Button>
      </form>
    </AuthShell>
  );
}

export function ForgotPasswordPage() {
  const { sendPasswordReset } = useAuth();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <AuthShell title="Reset your password" subtitle="We'll email you a link to set a new password." footer={<Link to="/login" className="font-medium text-fg hover:underline">Back to sign in</Link>}>
      {sent ? (
        <p className="text-[14px] text-fg-muted">If an account exists for <strong className="text-fg">{email}</strong>, a reset link is on its way.</p>
      ) : (
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            try {
              await sendPasswordReset(email);
              setSent(true);
            } catch (er) {
              toast.error((er as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <Field label="Email">
            <Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Button type="submit" variant="primary" className="w-full" loading={busy}>Send reset link</Button>
        </form>
      )}
    </AuthShell>
  );
}

export function ResetPasswordPage() {
  const { updatePassword } = useAuth();
  const nav = useNavigate();
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <AuthShell title="Choose a new password">
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          if (pw.length < 8) return toast.error('Use at least 8 characters');
          if (pw !== pw2) return toast.error("Passwords don't match");
          setBusy(true);
          try {
            await updatePassword(pw);
            toast.success('Password updated');
            nav('/', { replace: true });
          } catch (er) {
            toast.error((er as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <Field label="New password">
          <Input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} />
        </Field>
        <Field label="Confirm new password">
          <Input type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} />
        </Field>
        <Button type="submit" variant="primary" className="w-full" loading={busy}>Update password</Button>
      </form>
    </AuthShell>
  );
}
