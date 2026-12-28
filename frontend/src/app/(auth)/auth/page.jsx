'use client';

import { useState, useContext } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Loader2 } from 'lucide-react';
import { AuthContext } from '@/context/AuthContext';
import { authAPI, getApiErrorMessage } from '@/services/api';

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [keepSignedIn, setKeepSignedIn] = useState(true);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const { login } = useContext(AuthContext);
  const router = useRouter();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Please enter a valid email address.');
      return;
    }
    if (!password) {
      setError('Please enter your password.');
      return;
    }
    setLoading(true);
    try {
      const { data } = await authAPI.login(email.trim(), password);
      login(data.user);
      router.push('/dashboard');
    } catch (err) {
      setError(getApiErrorMessage(err, 'Authentication failed. Please verify your credentials.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-warm-bg text-ink-primary font-body">
      {/* Minimal top header */}
      <header className="max-w-6xl w-full mx-auto px-gutter-md md:px-gutter-lg h-16 flex items-center justify-between">
        <Link href="/" className="flex items-center gap-gutter-sm" aria-label="ResumeIQ home">
          <span className="w-8 h-8 rounded-sm bg-ink-primary text-white-panel border-2 border-border-ink flex items-center justify-center font-mono text-label-lg font-bold">IQ</span>
          <span className="font-headline text-title-md text-ink-primary">ResumeIQ</span>
        </Link>
        <div className="flex items-center gap-gutter-sm">
          <span className="hidden sm:inline font-body text-body-sm text-secondary-text">New here?</span>
          <Link href="/auth/signup" className="px-gutter-md py-1.5 rounded-sm bg-white-panel border border-border-ink offset-shadow-sm font-label text-label-sm text-ink-primary hover:bg-yellow-container">
            Create account
          </Link>
        </div>
      </header>

      <main className="max-w-6xl w-full mx-auto px-gutter-md md:px-gutter-lg py-gutter-lg flex-1 flex items-center">
        <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-gutter-xl items-center">
          {/* Left editorial column */}
          <section className="lg:col-span-6 flex flex-col gap-gutter-lg">
            <div>
              <span className="font-label text-label-sm uppercase text-on-orange-container bg-orange-container px-2 py-0.5 rounded-sm border border-orange-accent">
                ACCESS / RESUMEIQ
              </span>
              <h1 className="font-display text-display-md-mobile md:text-display-md text-ink-primary mt-gutter-sm text-balance">
                Welcome back to the desk.
              </h1>
              <p className="font-body text-body-lg text-secondary-text mt-gutter-sm max-w-prose">
                Your career deserves more than a keyword score. Pick up your latest resume versions, critique notes, and interview prep right where you left off.
              </p>
            </div>

            {/* Editorial signal card */}
            <div className="bg-white-panel border-2 border-border-ink rounded-md offset-shadow p-gutter-lg flex flex-col gap-gutter-md max-w-lg">
              <div className="flex items-center justify-between border-b border-light-outline-variant pb-gutter-sm">
                <span className="font-label text-label-sm uppercase text-secondary-text">Included in your workspace</span>
                <span className="px-2 py-0.5 rounded-sm bg-yellow-container border border-border-ink font-mono text-label-sm text-on-yellow-container">v3.2</span>
              </div>
              <ul className="flex flex-col gap-gutter-sm">
                {[
                  { n: '01', c: 'bg-orange-container border-orange-accent text-on-orange-container', t: '5-axis diagnostics with 6-second recruiter scan and plain-text ATS parser view.' },
                  { n: '02', c: 'bg-yellow-container border-border-ink text-on-yellow-container', t: 'Line-by-line STAR bullet rewrites with real metric prompts and version history.' },
                  { n: '03', c: 'bg-lavender-container border-lavender-accent text-on-lavender-container', t: 'Role-grounded interview practice across Staff, EM, and Recruiter personas.' },
                ].map((f) => (
                  <li key={f.n} className="flex items-start gap-gutter-sm">
                    <span className={`w-6 h-6 shrink-0 rounded-sm border flex items-center justify-center font-mono text-label-sm font-bold ${f.c}`}>{f.n}</span>
                    <p className="font-body text-body-sm text-ink-primary">{f.t}</p>
                  </li>
                ))}
              </ul>
            </div>
          </section>

          {/* Right auth card */}
          <section className="lg:col-span-6">
            <div className="bg-white-panel border-2 border-border-ink rounded-lg offset-shadow p-gutter-lg md:p-gutter-xl flex flex-col gap-gutter-md max-w-md mx-auto lg:ml-auto lg:mr-0 w-full">
              <div className="flex items-center justify-between border-b border-light-outline-variant pb-gutter-sm">
                <div>
                  <h2 className="font-headline text-headline-md text-ink-primary">Log in</h2>
                  <p className="font-body text-body-sm text-secondary-text">Sign in with your ResumeIQ account</p>
                </div>
                <span className="w-9 h-9 rounded-sm bg-yellow-accent border border-border-ink flex items-center justify-center" aria-hidden="true">
                  <span className="material-symbols-outlined text-[20px] text-ink-primary">lock_open</span>
                </span>
              </div>

              {error && (
                <div role="alert" className="bg-error-container border border-error rounded-sm p-gutter-sm flex items-center gap-gutter-xs text-on-error-container">
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">error</span>
                  <span className="font-body text-body-sm">{error}</span>
                </div>
              )}

              <form onSubmit={handleSubmit} className="flex flex-col gap-gutter-md" noValidate>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm uppercase text-ink-primary">Email address</span>
                  <input
                    type="email"
                    autoComplete="email"
                    placeholder="you@domain.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full rounded-sm border-2 border-border-ink bg-warm-bg px-gutter-sm py-2 font-body text-body-md text-ink-primary placeholder:text-secondary-text focus:bg-white-panel focus:border-ink-primary focus:ring-0"
                  />
                </label>

                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between">
                    <span className="font-label text-label-sm uppercase text-ink-primary">Password</span>
                    <button type="button" onClick={() => setForgotOpen((v) => !v)} className="font-label text-label-sm text-secondary-text underline hover:text-ink-primary">
                      Forgot password?
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      type={showPw ? 'text' : 'password'}
                      autoComplete="current-password"
                      placeholder="Enter your password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full rounded-sm border-2 border-border-ink bg-warm-bg px-gutter-sm py-2 pr-10 font-body text-body-md text-ink-primary placeholder:text-secondary-text focus:bg-white-panel focus:border-ink-primary focus:ring-0"
                    />
                    <button type="button" aria-label={showPw ? 'Hide password' : 'Show password'} onClick={() => setShowPw((v) => !v)} className="absolute right-2 top-1/2 -translate-y-1/2 text-secondary-text hover:text-ink-primary p-1">
                      <span className="material-symbols-outlined text-[18px]" aria-hidden="true">{showPw ? 'visibility_off' : 'visibility'}</span>
                    </button>
                  </div>
                </div>

                {forgotOpen && (
                  <div className="bg-lavender-container border border-lavender-accent rounded-sm p-gutter-sm flex items-center justify-between gap-gutter-sm">
                    <span className="font-body text-body-sm text-on-lavender-container">Password reset links are not enabled yet — contact support.</span>
                    <button type="button" onClick={() => setForgotOpen(false)} className="font-label text-label-sm text-on-lavender-container underline">Dismiss</button>
                  </div>
                )}

                <label className="inline-flex items-center gap-gutter-xs cursor-pointer">
                  <input type="checkbox" checked={keepSignedIn} onChange={(e) => setKeepSignedIn(e.target.checked)} className="rounded-sm border-2 border-border-ink accent-ink-primary" />
                  <span className="font-body text-body-sm text-secondary-text">Keep me signed in on this device</span>
                </label>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-gutter-md rounded-sm bg-ink-primary text-white-panel border-2 border-border-ink offset-shadow-sm font-label text-label-lg hover:opacity-90 flex items-center justify-center gap-gutter-xs disabled:opacity-60"
                >
                  {loading ? <Loader2 size={16} className="animate-spin" /> : <span>Sign in to Resume Desk</span>}
                  {!loading && <span className="material-symbols-outlined text-[18px]" aria-hidden="true">arrow_forward</span>}
                </button>
              </form>

              <div className="flex items-center gap-gutter-sm">
                <div className="h-px bg-light-outline-variant flex-1" />
                <span className="font-label text-label-sm uppercase text-secondary-text">or continue with</span>
                <div className="h-px bg-light-outline-variant flex-1" />
              </div>

              <div className="grid grid-cols-2 gap-gutter-sm">
                {['Google', 'GitHub'].map((p) => (
                  <button key={p} type="button" disabled title="OAuth sign-in coming soon" className="py-2 px-gutter-sm rounded-sm bg-warm-bg border border-border-ink font-label text-label-sm text-ink-primary hover:bg-light-grey text-center disabled:opacity-50 disabled:cursor-not-allowed">
                    {p}
                  </button>
                ))}
              </div>

              <p className="font-body text-body-sm text-secondary-text text-center pt-1">
                Don&apos;t have an account?{' '}
                <Link href="/auth/signup" className="font-label text-label-sm text-ink-primary underline hover:text-on-orange-container">Create one free →</Link>
              </p>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
