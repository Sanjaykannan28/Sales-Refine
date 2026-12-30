import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  MailCheck,
  RefreshCw,
} from 'lucide-react';
import { SalesLiftLogo } from '../components/Logo';
import { useAuth } from '../context/AuthContext';

export type AuthMode = 'signin' | 'signup' | 'forgot';

interface LoginFormContentProps {
  initialMode?: AuthMode;
  headingId?: string;
  headingTag?: 'h1' | 'h2';
}

export function LoginFormContent({
  initialMode = 'signin',
  headingId,
  headingTag = 'h1',
}: LoginFormContentProps) {
  const {
    user,
    needsEmailVerification,
    firebaseEnabled,
    signingIn,
    authProviderBusy,
    pendingLink,
    clearPendingLink,
    authError,
    authNotice,
    clearAuthError,
    clearAuthNotice,
    signInWithGoogle,
    signInWithMicrosoft,
    signInWithEmail,
    signUpWithEmail,
    sendPasswordReset,
    resendVerificationEmail,
    refreshEmailVerification,
    signOutUser,
  } = useAuth();

  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    setMode(initialMode);
    setLocalError(null);
  }, [initialMode]);

  // Sign in / shared fields
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Sign up fields
  const [fullName, setFullName] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // Resend cooldown timer (seconds)
  const [resendCooldown, setResendCooldown] = useState(0);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = window.setTimeout(() => setResendCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [resendCooldown]);

  useEffect(() => {
    if (pendingLink?.email && !email) {
      setEmail(pendingLink.email);
    }
  }, [pendingLink, email]);

  function switchMode(next: AuthMode) {
    setMode(next);
    setLocalError(null);
    clearAuthError();
    clearAuthNotice();
  }

  async function handleSignInSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLocalError(null);
    if (!email.trim() || !password) {
      setLocalError('Please enter both your email and password.');
      return;
    }
    await signInWithEmail(email, password);
  }

  async function handleSignUpSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLocalError(null);
    clearAuthError();
    clearAuthNotice();

    if (!fullName.trim()) {
      setLocalError('Please enter your full name.');
      return;
    }
    if (!email.trim()) {
      setLocalError('Please enter your email address.');
      return;
    }
    if (password.length < 8) {
      setLocalError('Password must be at least 8 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setLocalError('Passwords do not match. Please re-enter both passwords.');
      return;
    }

    const ok = await signUpWithEmail(fullName, email, password);
    if (ok) {
      setPassword('');
      setConfirmPassword('');
      setResendCooldown(30);
    }
  }

  async function handleForgotSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLocalError(null);
    if (!email.trim()) {
      setLocalError('Please enter the email address for your account.');
      return;
    }
    await sendPasswordReset(email);
  }

  async function handleResendClick() {
    if (resendCooldown > 0) return;
    const ok = await resendVerificationEmail();
    if (ok) {
      setResendCooldown(30);
    }
  }

  const displayedError = localError || authError;

  const HeadingTag = headingTag;

  // Email verification gate screen
  if (user && needsEmailVerification) {
    return (
      <div className="w-full">
        <div className="flex flex-col items-center text-center">
          <SalesLiftLogo size={34} />
          <div className="mt-5 w-11 h-11 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
            <MailCheck className="w-5 h-5" />
          </div>
          <HeadingTag id={headingId} className="mt-3 text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Verify your email
          </HeadingTag>
            <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
              We sent a verification link to{' '}
              <span className="font-medium text-slate-900 dark:text-slate-100 break-all">
                {user.email || 'your email address'}
              </span>
              . Click the link in that email (check spam/junk too) before entering SalesLift.
            </p>
          </div>

          {displayedError && (
            <div
              role="alert"
              className="mt-5 p-3 rounded-lg border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300 flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="flex-1 space-y-1">
                <p className="leading-relaxed">{displayedError}</p>
                <button
                  type="button"
                  onClick={() => {
                    setLocalError(null);
                    clearAuthError();
                  }}
                  className="font-medium underline cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {authNotice && (
            <div
              role="status"
              className="mt-5 p-3 rounded-lg border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-700 dark:text-emerald-300 flex items-start gap-2"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <p className="leading-relaxed flex-1">{authNotice}</p>
            </div>
          )}

          <div className="mt-6 space-y-2.5">
            <button
              type="button"
              onClick={refreshEmailVerification}
              disabled={signingIn}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium accent-btn cursor-pointer disabled:opacity-60"
            >
              {authProviderBusy === 'verify' ? (
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              ) : (
                <RefreshCw className="w-4 h-4 shrink-0" />
              )}
              <span>I&apos;ve verified my email</span>
            </button>

            <button
              type="button"
              onClick={handleResendClick}
              disabled={signingIn || resendCooldown > 0}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/80 transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {resendCooldown > 0 ? `Resend email (${resendCooldown}s)` : 'Resend email'}
            </button>

            <button
              type="button"
              onClick={signOutUser}
              className="w-full px-4 py-2 text-xs font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100 cursor-pointer"
            >
              Sign out
            </button>
          </div>
        </div>
    );
  }

  return (
    <div className="w-full">
        <div className="flex flex-col items-center text-center">
          <SalesLiftLogo size={36} />
          <HeadingTag id={headingId} className="mt-4 text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {mode === 'signup'
              ? 'Create your account'
              : mode === 'forgot'
                ? 'Reset your password'
                : 'Sign in to SalesLift'}
          </HeadingTag>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {mode === 'signup'
              ? 'Create your account to start modeling'
              : mode === 'forgot'
                ? 'Reset your password'
                : 'Marketing Mix Modeling & Budget Optimization'}
          </p>
        </div>

        {pendingLink && (
          <div
            role="status"
            className="mt-5 p-3 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/40 text-xs text-indigo-800 dark:text-indigo-200 space-y-1"
          >
            <p className="leading-relaxed">
              Sign in with your original method
              {pendingLink.email ? ` for ${pendingLink.email}` : ''} and we&apos;ll automatically link your{' '}
              <span className="font-semibold">{pendingLink.providerLabel}</span> account so your projects stay together.
            </p>
            <button
              type="button"
              onClick={clearPendingLink}
              className="font-medium underline cursor-pointer"
            >
              Cancel linking
            </button>
          </div>
        )}

        {displayedError && (
          <div
            role="alert"
            className="mt-5 p-3 rounded-lg border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300 flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="flex-1 space-y-1">
              <p className="leading-relaxed">{displayedError}</p>
              <button
                type="button"
                onClick={() => {
                  setLocalError(null);
                  clearAuthError();
                }}
                className="font-medium underline cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {authNotice && (
          <div
            role="status"
            className="mt-5 p-3 rounded-lg border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-700 dark:text-emerald-300 flex items-start gap-2"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <p className="leading-relaxed flex-1">{authNotice}</p>
          </div>
        )}

        {!firebaseEnabled ? (
          <div
            role="alert"
            className="mt-6 p-3 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-xs text-amber-800 dark:text-amber-200"
          >
            Firebase Authentication is not configured for this deployment. Add your Firebase environment settings and reload.
          </div>
        ) : mode === 'forgot' ? (
          <form onSubmit={handleForgotSubmit} className="mt-6 space-y-4">
            <div>
              <label htmlFor="reset-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Email address
              </label>
              <input
                id="reset-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
                disabled={signingIn}
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 disabled:opacity-60"
              />
            </div>

            <button
              type="submit"
              disabled={signingIn}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium accent-btn cursor-pointer disabled:opacity-60"
            >
              {authProviderBusy === 'reset' && <Loader2 className="w-4 h-4 animate-spin shrink-0" />}
              <span>{authProviderBusy === 'reset' ? 'Sending...' : 'Send reset link'}</span>
            </button>

            <p className="text-center text-xs text-slate-500 dark:text-slate-400">
              <button
                type="button"
                onClick={() => switchMode('signin')}
                className="font-medium accent-text hover:underline cursor-pointer"
              >
                Back to sign in
              </button>
            </p>
          </form>
        ) : (
          <div className="mt-6 space-y-5">
            {mode === 'signin' ? (
              <form onSubmit={handleSignInSubmit} className="space-y-4">
                <div>
                  <label htmlFor="login-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Email address
                  </label>
                  <input
                    id="login-email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@company.com"
                    disabled={signingIn}
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 disabled:opacity-60"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label htmlFor="login-password" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Password
                    </label>
                    <button
                      type="button"
                      onClick={() => switchMode('forgot')}
                      className="text-xs font-medium accent-text hover:underline cursor-pointer"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      disabled={signingIn}
                      className="w-full pl-3.5 pr-10 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 disabled:opacity-60"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={signingIn}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium accent-btn cursor-pointer disabled:opacity-60"
                >
                  {authProviderBusy === 'email' && <Loader2 className="w-4 h-4 animate-spin shrink-0" />}
                  <span>{authProviderBusy === 'email' ? 'Signing in...' : 'Sign in'}</span>
                </button>
              </form>
            ) : (
              <form onSubmit={handleSignUpSubmit} className="space-y-3.5">
                <div>
                  <label htmlFor="signup-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Full name
                  </label>
                  <input
                    id="signup-name"
                    type="text"
                    autoComplete="name"
                    required
                    maxLength={120}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Your name"
                    disabled={signingIn}
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 disabled:opacity-60"
                  />
                </div>

                <div>
                  <label htmlFor="signup-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Email address
                  </label>
                  <input
                    id="signup-email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@company.com"
                    disabled={signingIn}
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 disabled:opacity-60"
                  />
                </div>

                <div>
                  <label htmlFor="signup-password" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Password <span className="text-slate-400 font-normal">(min. 8 characters)</span>
                  </label>
                  <div className="relative">
                    <input
                      id="signup-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      required
                      minLength={8}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Create a password"
                      disabled={signingIn}
                      className="w-full pl-3.5 pr-10 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 disabled:opacity-60"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label htmlFor="signup-confirm" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Confirm password
                  </label>
                  <div className="relative">
                    <input
                      id="signup-confirm"
                      type={showConfirmPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      required
                      minLength={8}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter your password"
                      disabled={signingIn}
                      className="w-full pl-3.5 pr-10 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 disabled:opacity-60"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword((v) => !v)}
                      aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                    >
                      {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={signingIn}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium accent-btn cursor-pointer disabled:opacity-60"
                >
                  {authProviderBusy === 'email' && <Loader2 className="w-4 h-4 animate-spin shrink-0" />}
                  <span>{authProviderBusy === 'email' ? 'Creating account...' : 'Sign up'}</span>
                </button>
              </form>
            )}

            <div className="relative">
              <div className="absolute inset-0 flex items-center" aria-hidden="true">
                <div className="w-full border-t border-slate-200 dark:border-slate-800" />
              </div>
              <div className="relative flex justify-center text-xs">
                <span className="px-2.5 bg-white dark:bg-slate-900 text-slate-400">or</span>
              </div>
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={signInWithGoogle}
                disabled={signingIn}
                className="w-full inline-flex items-center justify-center gap-3 px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700/80 transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed shadow-xs"
              >
                {authProviderBusy === 'google' ? (
                  <Loader2 className="w-4 h-4 animate-spin text-slate-500 shrink-0" />
                ) : (
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                    />
                  </svg>
                )}
                <span>{authProviderBusy === 'google' ? 'Connecting Google...' : 'Continue with Google'}</span>
              </button>

              <button
                type="button"
                onClick={signInWithMicrosoft}
                disabled={signingIn}
                className="w-full inline-flex items-center justify-center gap-3 px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700/80 transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed shadow-xs"
              >
                {authProviderBusy === 'microsoft' ? (
                  <Loader2 className="w-4 h-4 animate-spin text-slate-500 shrink-0" />
                ) : (
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 21 21" aria-hidden="true">
                    <rect x="1" y="1" width="9" height="9" fill="#F25022" />
                    <rect x="11" y="1" width="9" height="9" fill="#7FBA00" />
                    <rect x="1" y="11" width="9" height="9" fill="#00A4EF" />
                    <rect x="11" y="11" width="9" height="9" fill="#FFB900" />
                  </svg>
                )}
                <span>{authProviderBusy === 'microsoft' ? 'Connecting Microsoft...' : 'Continue with Microsoft'}</span>
              </button>
            </div>

            <p className="text-center text-xs text-slate-500 dark:text-slate-400">
              {mode === 'signin' ? (
                <>
                  Don&apos;t have an account?{' '}
                  <button
                    type="button"
                    onClick={() => switchMode('signup')}
                    className="font-medium accent-text hover:underline cursor-pointer"
                  >
                    Sign up
                  </button>
                </>
              ) : (
                <>
                  Already have an account?{' '}
                  <button
                    type="button"
                    onClick={() => switchMode('signin')}
                    className="font-medium accent-text hover:underline cursor-pointer"
                  >
                    Sign in
                  </button>
                </>
              )}
            </p>
          </div>
        )}

        <p className="mt-5 text-center text-[11px] text-slate-500 dark:text-slate-400">
          Your projects, datasets, scenarios, and chats are stored privately under your account.
        </p>
    </div>
  );
}

export function LoginPage() {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 dark:bg-slate-950 px-4 py-10 text-slate-900 dark:text-slate-100">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm p-7 sm:p-8">
        <LoginFormContent />
      </div>
    </div>
  );
}

