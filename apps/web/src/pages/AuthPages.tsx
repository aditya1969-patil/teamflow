import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { toast } from 'sonner';
import { Loader2, MailCheck, ShieldCheck, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ThemeToggle } from '@/components/ThemeToggle';
import { Logo } from '@/components/Logo';
import { OtpInput } from '@/components/OtpInput';
import { loginSchema, registerSchema, type LoginValues, type RegisterValues } from '@/lib/schemas';
import { useLoginMutation, useRegisterMutation, useVerifyOtpMutation, useResendOtpMutation, useForgotPasswordMutation, useResetPasswordMutation, useVerifyEmailMutation, useAcceptInviteMutation } from '@/store/api';
import { useAppDispatch } from '@/store';
import { setCredentials } from '@/store/authSlice';
import { apiErrorCode, apiErrorMessage, apiRetryAfterSec } from '@/lib/utils';

export function AuthShell({ title, desc, children }: { title: string; desc: string; children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="flex h-16 items-center justify-between px-4"><Link to="/" aria-label="TeamFlow home"><Logo /></Link><ThemeToggle /></header>
      <main className="flex flex-1 items-center justify-center p-4">
        <Card className="w-full max-w-md"><CardHeader><CardTitle>{title}</CardTitle><CardDescription>{desc}</CardDescription></CardHeader><CardContent>{children}</CardContent></Card>
      </main>
    </div>
  );
}
function FieldError({ msg }: { msg?: string }) { return msg ? <p className="text-sm text-destructive" role="alert">{msg}</p> : null; }

export function LoginPage() {
  const navigate = useNavigate(); const dispatch = useAppDispatch();
  const [login, { isLoading }] = useLoginMutation();
  const [unverifiedEmail, setUnverifiedEmail] = useState<string | null>(null);
  const form = useForm<LoginValues>({ resolver: zodResolver(loginSchema), defaultValues: { email: '', password: '' } });
  const onSubmit = async (v: LoginValues) => {
    setUnverifiedEmail(null);
    try { const res = await login(v).unwrap(); dispatch(setCredentials(res)); toast.success('Welcome back'); navigate('/app/dashboard'); }
    catch (e) {
      if (apiErrorCode(e) === 'EMAIL_NOT_VERIFIED') {
        setUnverifiedEmail(v.email);
        toast.error('Please verify your email to continue.');
      } else {
        toast.error(apiErrorMessage(e, 'Invalid email or password'));
      }
    }
  };
  return (
    <AuthShell title="Log in" desc="Welcome back to TeamFlow.">
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
        <div className="space-y-2"><Label htmlFor="email">Email</Label><Input id="email" type="email" placeholder="you@company.com" autoComplete="email" {...form.register('email')} /><FieldError msg={form.formState.errors.email?.message} /></div>
        <div className="space-y-2"><Label htmlFor="password">Password</Label><PasswordInput id="password" placeholder="Your password" autoComplete="current-password" {...form.register('password')} /><FieldError msg={form.formState.errors.password?.message} /></div>
        {unverifiedEmail && (
          <div className="rounded-md border border-amber-300 bg-amber-50 p-3 dark:border-amber-800 dark:bg-amber-950/40" role="alert">
            <p className="text-sm font-medium text-amber-900 dark:text-amber-100">Your email is not verified yet.</p>
            <p className="mt-1 text-sm text-amber-800 dark:text-amber-200">Enter the 6-digit code we emailed to {unverifiedEmail}, or request a new one.</p>
            <Button type="button" size="sm" className="mt-3" onClick={() => navigate(`/verify-otp?email=${encodeURIComponent(unverifiedEmail)}`)}>
              <ShieldCheck className="h-4 w-4" /> Verify email with OTP
            </Button>
          </div>
        )}
        <div className="flex justify-end"><Link to="/forgot-password" className="text-sm text-primary hover:underline">Forgot password?</Link></div>
        <Button type="submit" className="w-full" disabled={isLoading}>{isLoading ? 'Logging in...' : 'Log in'}</Button>
      </form>
      <div className="mt-5 rounded-md border bg-accent/50 p-3">
        <p className="flex items-center gap-1.5 text-sm font-semibold"><Sparkles className="h-4 w-4 text-primary" /> Demo account</p>
        <p className="mt-1 text-sm text-muted-foreground">demo@teamflow.dev / Demo@12345</p>
        <Button variant="outline" size="sm" className="mt-2 w-full" onClick={() => { form.setValue('email', 'demo@teamflow.dev'); form.setValue('password', 'Demo@12345'); }}>Fill demo credentials</Button>
      </div>
      <p className="mt-4 text-center text-sm text-muted-foreground">No account? <Link to="/register" className="text-primary hover:underline">Create one</Link></p>
    </AuthShell>
  );
}

export function RegisterPage() {
  const navigate = useNavigate();
  const [register, { isLoading }] = useRegisterMutation();
  const form = useForm<RegisterValues>({ resolver: zodResolver(registerSchema), defaultValues: { name: '', email: '', password: '', workspaceName: '' } });
  const onSubmit = async (v: RegisterValues) => {
    try {
      const res = await register({ name: v.name, email: v.email, password: v.password, workspaceName: v.workspaceName || undefined }).unwrap();
      toast.success('OTP sent', { description: `We emailed a 6-digit verification code to ${res.email ?? v.email}.` });
      navigate(`/verify-otp?email=${encodeURIComponent(res.email ?? v.email)}&sent=1`);
    } catch (e) { toast.error(apiErrorMessage(e)); }
  };
  return (
    <AuthShell title="Create your account" desc="Start managing projects with your team. We will email you a 6-digit OTP to verify your account.">
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
        <div className="space-y-2"><Label htmlFor="name">Full name</Label><Input id="name" placeholder="Alex Rivera" autoComplete="name" {...form.register('name')} /><FieldError msg={form.formState.errors.name?.message} /></div>
        <div className="space-y-2"><Label htmlFor="email">Email</Label><Input id="email" type="email" placeholder="you@company.com" autoComplete="email" {...form.register('email')} /><FieldError msg={form.formState.errors.email?.message} /></div>
        <div className="space-y-2"><Label htmlFor="password">Password</Label><PasswordInput id="password" placeholder="At least 8 characters" autoComplete="new-password" {...form.register('password')} /><FieldError msg={form.formState.errors.password?.message} /></div>
        <div className="space-y-2"><Label htmlFor="workspaceName">Workspace name (optional)</Label><Input id="workspaceName" placeholder="Acme Inc." {...form.register('workspaceName')} /></div>
        <Button type="submit" className="w-full" disabled={isLoading}>{isLoading ? 'Sending OTP...' : 'Create account'}</Button>
        <p className="text-center text-xs text-muted-foreground">After creating your account, enter the OTP sent to your email to finish signing up.</p>
      </form>
      <p className="mt-4 text-center text-sm text-muted-foreground">Already have an account? <Link to="/login" className="text-primary hover:underline">Log in</Link></p>
    </AuthShell>
  );
}

const RESEND_COOLDOWN_SEC = 60;

export function VerifyOtpPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate(); const dispatch = useAppDispatch();
  const emailParam = params.get('email') ?? '';
  const justSent = params.get('sent') === '1';
  const [email, setEmail] = useState(emailParam);
  const [otp, setOtp] = useState('');
  const [error, setError] = useState<string | null>(null);
  // Arriving straight from registration means a code was just emailed, so
  // the resend cooldown starts immediately; from a blocked login the user
  // can request a fresh code right away.
  const [cooldown, setCooldown] = useState(justSent ? RESEND_COOLDOWN_SEC : 0);
  const [verifyOtp, { isLoading: verifying }] = useVerifyOtpMutation();
  const [resendOtp, { isLoading: resending }] = useResendOtpMutation();
  const verifyingRef = useRef(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setTimeout(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [cooldown]);

  const verify = async (code: string) => {
    if (verifyingRef.current) return;
    if (!email.trim()) { setError('Enter your email address first.'); return; }
    if (code.length !== 6) { setError('Enter the 6-digit code from your email.'); return; }
    verifyingRef.current = true;
    setError(null);
    try {
      const res = await verifyOtp({ email: email.trim(), otp: code }).unwrap();
      dispatch(setCredentials(res));
      toast.success('Email verified', { description: 'Welcome to TeamFlow.' });
      navigate('/app/dashboard');
    } catch (e) {
      const message = apiErrorMessage(e, 'That code is incorrect or has expired. Request a new one and try again.');
      setError(message);
      toast.error(message);
      setOtp('');
    } finally {
      verifyingRef.current = false;
    }
  };

  const handleResend = async () => {
    if (!email.trim()) { setError('Enter your email address first.'); return; }
    setError(null);
    try {
      await resendOtp({ email: email.trim() }).unwrap();
      setCooldown(RESEND_COOLDOWN_SEC);
      setOtp('');
      toast.success('New OTP sent', { description: `Check ${email.trim()} for your 6-digit code.` });
    } catch (e) {
      const retryAfter = apiRetryAfterSec(e);
      if (retryAfter) setCooldown(retryAfter);
      const message = apiErrorMessage(e, 'Could not resend the code. Please try again.');
      setError(message);
      toast.error(message);
    }
  };

  return (
    <AuthShell title="Verify your email" desc={emailParam ? `Enter the 6-digit OTP sent to ${emailParam}.` : 'Enter the 6-digit OTP sent to your email.'}>
      <div className="space-y-4">
        <div className="flex justify-center"><span className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary"><ShieldCheck className="h-6 w-6" /></span></div>
        {!emailParam && (
          <div className="space-y-2"><Label htmlFor="otp-email">Email</Label><Input id="otp-email" type="email" placeholder="you@company.com" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
        )}
        <div className="space-y-2">
          <Label>Verification code</Label>
          <OtpInput
            value={otp}
            onChange={(v) => { setOtp(v); if (error) setError(null); }}
            onComplete={(code) => { void verify(code); }}
            disabled={verifying}
            invalid={!!error}
          />
          <FieldError msg={error ?? undefined} />
        </div>
        <Button type="button" className="w-full" disabled={verifying || otp.length !== 6} onClick={() => { void verify(otp); }}>
          {verifying ? <><Loader2 className="h-4 w-4 animate-spin" /> Verifying...</> : 'Verify and continue'}
        </Button>
        <div className="text-center text-sm text-muted-foreground">
          {cooldown > 0 ? (
            <p>Did not get the code? Resend available in <span className="font-medium text-foreground">{cooldown}s</span></p>
          ) : (
            <p>Did not get the code?{' '}
              <button type="button" className="font-medium text-primary hover:underline disabled:opacity-50" disabled={resending} onClick={() => { void handleResend(); }}>
                {resending ? 'Sending...' : 'Resend OTP'}
              </button>
            </p>
          )}
          <p className="mt-3">Wrong email? <Link to="/register" className="text-primary hover:underline">Register again</Link> or <Link to="/login" className="text-primary hover:underline">log in</Link></p>
        </div>
      </div>
    </AuthShell>
  );
}

export function ForgotPasswordPage() {
  const [forgot, { isLoading }] = useForgotPasswordMutation(); const [sent, setSent] = useState(false);
  const form = useForm<{ email: string }>({ defaultValues: { email: '' } });
  const onSubmit = async (v: { email: string }) => { try { await forgot(v).unwrap(); setSent(true); } catch (e) { toast.error(apiErrorMessage(e)); } };
  return (
    <AuthShell title="Forgot password" desc="We will email you a reset link.">
      {sent ? <div className="text-center space-y-3"><MailCheck className="mx-auto h-10 w-10 text-primary" /><p className="text-sm text-muted-foreground">If an account exists for that email, a reset link is on its way. Check your inbox.</p><Button variant="outline" asChild><Link to="/login">Back to login</Link></Button></div>
        : <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4"><div className="space-y-2"><Label htmlFor="email">Email</Label><Input id="email" type="email" required {...form.register('email')} /></div><Button type="submit" className="w-full" disabled={isLoading}>Send reset link</Button><p className="text-center text-sm"><Link to="/login" className="text-primary hover:underline">Back to login</Link></p></form>}
    </AuthShell>
  );
}

export function ResetPasswordPage() {
  const [params] = useSearchParams(); const navigate = useNavigate();
  const token = params.get('token') ?? '';
  const [reset, { isLoading }] = useResetPasswordMutation();
  const form = useForm<{ password: string; confirm: string }>({ defaultValues: { password: '', confirm: '' } });
  const onSubmit = async (v: { password: string; confirm: string }) => {
    if (v.password.length < 8) { toast.error('Password must be at least 8 characters'); return; }
    if (v.password !== v.confirm) { toast.error('Passwords do not match'); return; }
    try { await reset({ token, password: v.password }).unwrap(); toast.success('Password reset. Please log in.'); navigate('/login'); } catch (e) { toast.error(apiErrorMessage(e)); }
  };
  return (
    <AuthShell title="Reset password" desc="Choose a new password for your account.">
      {!token ? <p className="text-sm text-destructive">This reset link is missing its token. Request a new one from the forgot-password page.</p>
        : <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4"><div className="space-y-2"><Label htmlFor="password">New password</Label><PasswordInput id="password" autoComplete="new-password" {...form.register('password')} /></div><div className="space-y-2"><Label htmlFor="confirm">Confirm password</Label><PasswordInput id="confirm" autoComplete="new-password" {...form.register('confirm')} /></div><Button type="submit" className="w-full" disabled={isLoading}>Reset password</Button></form>}
    </AuthShell>
  );
}

export function VerifyEmailPage() {
  const [params] = useSearchParams(); const [verify] = useVerifyEmailMutation(); const [state, setState] = useState<'pending' | 'ok' | 'error'>('pending');
  useEffect(() => { const token = params.get('token'); if (!token) { setState('error'); return; } verify({ token }).unwrap().then(() => setState('ok')).catch(() => setState('error')); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <AuthShell title="Verify email" desc="Confirming your email address.">
      {state === 'pending' && <p className="text-sm text-muted-foreground">Verifying...</p>}
      {state === 'ok' && <div className="space-y-3 text-center"><MailCheck className="mx-auto h-10 w-10 text-emerald-500" /><p className="text-sm">Your email is verified.</p><Button asChild><Link to="/login">Continue to login</Link></Button></div>}
      {state === 'error' && <p className="text-sm text-destructive">This verification link is invalid or expired.</p>}
    </AuthShell>
  );
}

export function AcceptInvitePage() {
  const [params] = useSearchParams(); const navigate = useNavigate();
  const token = params.get('token') ?? '';
  const [accept, { isLoading }] = useAcceptInviteMutation();
  const handle = async () => { try { await accept({ token }).unwrap(); toast.success('Invite accepted. Welcome to the workspace.'); navigate('/app/dashboard'); } catch (e) { toast.error(apiErrorMessage(e)); } };
  return (
    <AuthShell title="Accept invitation" desc="You have been invited to join a TeamFlow workspace.">
      {!token ? <p className="text-sm text-destructive">This invite link is missing its token.</p> : <div className="space-y-3"><Button className="w-full" onClick={handle} disabled={isLoading}>Accept invitation</Button><p className="text-center text-sm text-muted-foreground">Make sure you are logged in with the invited email first. <Link to="/login" className="text-primary hover:underline">Log in</Link></p></div>}
    </AuthShell>
  );
}
