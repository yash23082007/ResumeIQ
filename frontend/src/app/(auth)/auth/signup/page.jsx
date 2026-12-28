'use client';

import { useState, useContext } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Loader2 } from 'lucide-react';
import { AuthContext } from '@/context/AuthContext';
import { authAPI, getApiErrorMessage } from '@/services/api';

const TARGET_ROLES = [
  'Staff / Senior Software Engineer',
  'Engineering Manager',
  'Principal / Senior Product Designer',
  'Product Manager',
  'Data / ML Engineer',
];

const STRENGTH_LABELS = ['Too weak', 'Fair', 'Good', 'Strong', 'Excellent'];
const STRENGTH_COLORS = ['bg-error', 'bg-orange-accent', 'bg-yellow-accent', 'bg-lavender-accent', 'bg-success'];

function passwordScore(pw) {
  let s = 0;
  if (pw.length >= 8) s++;
  if (pw.length >= 12) s++;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) s++;
  if (/\d/.test(pw)) s++;
  if (/[^A-Za-z0-9]/.test(pw)) s++;
  return Math.min(s, 4); // 0–4
}

export default function SignupPage() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [targetRole, setTargetRole] = useState(TARGET_ROLES[0]);
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [agreed, setAgreed] = useState(true);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const { login } = useContext(AuthContext);
  const router = useRouter();

  const pwScore = passwordScore(password);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!name.trim()) {
      setError('Please enter your full name.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Please enter a valid email address.');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (!agreed) {
      setError('Please confirm your workspace privacy terms.');
      return;
    }
    setLoading(true);
    try {
      const { data } = await authAPI.register(email.trim(), password);
      login(data.user);
      router.push('/dashboard');
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not create your account.'));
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
          <span className="hidden sm:inline font-body text-body-sm text-secondary-text">Already have an account?</span>
          <Link href="/auth" className="px-gutter-md py-1.5 rounded-sm bg-white-panel border border-border-ink offset-shadow-sm font-label text-label-sm text-ink-primary hover:bg-yellow-container">
            Log in
          </Link>
        </div>
      </header>

      <main className="max-w-6xl w-full mx-auto px-gutter-md md:px-gutter-lg py-gutter-lg flex-1 flex items-center">
        <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-gutter-xl items-center">
          {/* Left editorial column */}
          <section className="lg:col-span-6 flex flex-col gap-gutter-lg">
            <div>
              <span className="font-label text-label-sm uppercase text-on-yellow-container bg-yellow-container px-2 py-0.5 rounded-sm border border-border-ink">
                START / NEW ACCOUNT
              </span>
              <h1 className="font-display text-display-md-mobile md:text-display-md text-ink-primary mt-gutter-sm text-balance">
                Build a sharper career signal.
              </h1>
              <p className="font-body text-body-lg text-secondary-text mt-gutter-sm max-w-prose">
                Upload your resume in PDF, DOCX, or TXT and get deterministic diagnostics, STAR-format bullet rewrites, and role-grounded interview practice in minutes.
              </p>
            </div>

            {/* 3-step flow strip */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-gutter-sm max-w-lg">
              {[
                { s: 'STEP 01', c: 'bg-orange-container border-orange-accent text-on-orange-container', t: 'Upload & Roast', d: 'Spot weak verbs and ATS gaps fast.' },
                { s: 'STEP 02', c: 'bg-yellow-container border-border-ink text-on-yellow-container', t: 'Rewrite & Diff', d: 'Accept or reject every line edit.' },
                { s: 'STEP 03', c: 'bg-lavender-container border-lavender-accent text-on-lavender-container', t: 'Practice Live', d: 'Rehearse with real-role prompts.' },
              ].map((f) => (
                <div key={f.s} className="bg-white-panel border-2 border-border-ink rounded-md p-gutter-md offset-shadow-sm">
                  <span className={`font-mono text-label-sm font-bold px-1.5 py-0.5 rounded-sm border ${f.c}`}>{f.s}</span>
                  <p className="font-label text-label-lg text-ink-primary mt-2">{f.t}</p>
                  <p className="font-body text-body-sm text-secondary-text mt-0.5">{f.d}</p>
                </div>
              ))}
            </div>
          </section>

          {/* Right sign up card */}
          <section className="lg:col-span-6">
            <div className="bg-white-panel border-2 border-border-ink rounded-lg offset-shadow p-gutter-lg md:p-gutter-xl flex flex-col gap-gutter-md max-w-md mx-auto lg:ml-auto lg:mr-0 w-full">
              <div className="flex items-center justify-between border-b border-light-outline-variant pb-gutter-sm">
                <div>
                  <h2 className="font-headline text-headline-md text-ink-primary">Create account</h2>
                  <p className="font-body text-body-sm text-secondary-text">Free workspace · Private by default</p>
                </div>
                <span className="w-9 h-9 rounded-sm bg-lavender-container border border-lavender-accent flex items-center justify-center" aria-hidden="true">
                  <span className="material-symbols-outlined text-[20px] text-on-lavender-container" aria-hidden="true">person_add</span>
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
                  <span className="font-label text-label-sm uppercase text-ink-primary">Full name</span>
                  <input
                    type="text"
                    autoComplete="name"
                    placeholder="Elena Rostova"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full rounded-sm border-2 border-border-ink bg-warm-bg px-gutter-sm py-2 font-body text-body-md text-ink-primary placeholder:text-secondary-text focus:bg-white-panel focus:border-ink-primary focus:ring-0"
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm uppercase text-ink-primary">Email address</span>
                  <input
                    type="email"
                    autoComplete="email"
                    placeholder="elena@domain.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full rounded-sm border-2 border-border-ink bg-warm-bg px-gutter-sm py-2 font-body text-body-md text-ink-primary placeholder:text-secondary-text focus:bg-white-panel focus:border-ink-primary focus:ring-0"
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm uppercase text-ink-primary">Target role</span>
                  <select
                    value={targetRole}
                    onChange={(e) => setTargetRole(e.target.value)}
                    className="w-full rounded-sm border-2 border-border-ink bg-warm-bg px-gutter-sm py-2 font-body text-body-md text-ink-primary focus:bg-white-panel focus:border-ink-primary focus:ring-0"
                  >
                    {TARGET_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                  </select>
                </label>

                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between">
                    <span className="font-label text-label-sm uppercase text-ink-primary">Password</span>
                    <span className="font-mono text-label-sm text-secondary-text">
                      {password ? STRENGTH_LABELS[pwScore] : '8+ characters'}
                    </span>
                  </div>
                  <div className="relative">
                    <input
                      type={showPw ? 'text' : 'password'}
                      autoComplete="new-password"
                      placeholder="Create a strong password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full rounded-sm border-2 border-border-ink bg-warm-bg px-gutter-sm py-2 pr-10 font-body text-body-md text-ink-primary placeholder:text-secondary-text focus:bg-white-panel focus:border-ink-primary focus:ring-0"
                    />
                    <button type="button" aria-label={showPw ? 'Hide password' : 'Show password'} onClick={() => setShowPw((v) => !v)} className="absolute right-2 top-1/2 -translate-y-1/2 text-secondary-text hover:text-ink-primary p-1">
                      <span className="material-symbols-outlined text-[18px]" aria-hidden="true">{showPw ? 'visibility_off' : 'visibility'}</span>
                    </button>
                  </div>
                  {/* 4-segment strength meter */}
                  <div className="grid grid-cols-4 gap-1 pt-1" role="meter" aria-valuenow={pwScore + 1} aria-valuemin={1} aria-valuemax={5} aria-label="Password strength">
                    {[0, 1, 2, 3].map((i) => (
                      <div key={i} className={`h-1.5 rounded-sm border border-border-ink ${i <= pwScore ? STRENGTH_COLORS[pwScore] : 'bg-light-grey'}`} />
                    ))}
                  </div>
                </div>

                <label className="inline-flex items-start gap-gutter-xs cursor-pointer">
                  <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-0.5 rounded-sm border-2 border-border-ink accent-ink-primary" />
                  <span className="font-body text-body-sm text-secondary-text">Keep my uploaded resumes private to my workspace and agree to standard terms.</span>
                </label>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-gutter-md rounded-sm bg-ink-primary text-white-panel border-2 border-border-ink offset-shadow-sm font-label text-label-lg hover:opacity-90 flex items-center justify-center gap-gutter-xs disabled:opacity-60"
                >
                  {loading ? <Loader2 size={16} className="animate-spin" /> : <span>Create account &amp; open desk</span>}
                  {!loading && <span className="material-symbols-outlined text-[18px]" aria-hidden="true">arrow_forward</span>}
                </button>
              </form>

              <div className="flex items-center gap-gutter-sm">
                <div className="h-px bg-light-outline-variant flex-1" />
                <span className="font-label text-label-sm uppercase text-secondary-text">or sign up with</span>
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
                Already have an account?{' '}
                <Link href="/auth" className="font-label text-label-sm text-ink-primary underline hover:text-on-orange-container">Log in →</Link>
              </p>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
