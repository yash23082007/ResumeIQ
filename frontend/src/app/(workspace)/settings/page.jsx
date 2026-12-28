'use client';

import { useState, useContext } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { AuthContext } from '@/context/AuthContext';
import api, { getApiErrorMessage } from '@/services/api';

export default function SettingsPage() {
  const router = useRouter();
  const { user, login, logout } = useContext(AuthContext);
  const [name, setName] = useState('');
  const [email, setEmail] = useState(null); // null = untouched, show account email
  const [reminders, setReminders] = useState(true);
  const [profileNotice, setProfileNotice] = useState('');
  const [pwNotice, setPwNotice] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSaveProfile() {
    setProfileNotice('Profile updates are not enabled yet — your email remains your sign-in identity.');
  }

  async function handleUpdatePassword() {
    setPwNotice('Password changes are not enabled yet.');
  }

  async function handleToggleReminders(next) {
    setReminders(next);
    try {
      await api.patch('/auth/privacy', { settings: { weeklyReminders: next } });
    } catch {
      setReminders(!next);
    }
  }

  async function handleDeleteAccount() {
    if (deleteConfirm !== 'DELETE') return;
    try {
      setLoading(true);
      await api.delete('/auth/account');
      logout?.();
      router.push('/auth');
    } catch (err) {
      setPwNotice(getApiErrorMessage(err, 'Failed to delete account. Please try again.'));
      setLoading(false);
    }
  }

  async function handleLogout() {
    try { await api.post('/auth/logout'); } catch {}
    logout?.();
    router.push('/auth');
  }

  const initials = (user?.email || '?').slice(0, 2).toUpperCase();
  const displayName = name || user?.email?.split('@')[0] || 'You';

  return (
    <div className="min-h-screen bg-warm-bg text-ink-primary font-body pb-20 md:pb-0">
      {/* Minimal top navigation */}
      <header className="max-w-6xl w-full mx-auto px-gutter-md md:px-gutter-lg h-16 flex items-center justify-between">
        <div className="flex items-center gap-gutter-lg">
          <Link href="/" className="flex items-center gap-gutter-sm" aria-label="ResumeIQ home">
            <span className="w-8 h-8 rounded-sm bg-ink-primary text-white-panel border-2 border-border-ink flex items-center justify-center font-mono text-label-lg font-bold">IQ</span>
            <span className="font-headline text-title-md text-ink-primary">ResumeIQ</span>
          </Link>
          <nav aria-label="Primary" className="hidden md:flex items-center gap-gutter-md">
            <Link href="/" className="px-gutter-sm py-1.5 rounded-sm font-label text-label-sm text-secondary-text hover:text-ink-primary">Home</Link>
            <Link href="/dashboard" className="px-gutter-sm py-1.5 rounded-sm font-label text-label-sm text-secondary-text hover:text-ink-primary">My Resumes</Link>
          </nav>
        </div>
        <Link href="/settings" aria-label="Account menu" aria-current="page" className="flex items-center gap-gutter-xs px-2 py-1 rounded-full bg-white-panel border-2 border-border-ink offset-shadow-sm">
          <span className="w-7 h-7 rounded-full bg-lavender-container text-on-lavender-container border border-lavender-accent flex items-center justify-center font-mono text-label-sm font-bold">{initials}</span>
          <span className="hidden sm:inline font-label text-label-sm text-ink-primary pr-1">{displayName}</span>
        </Link>
      </header>

      <main className="max-w-3xl w-full mx-auto px-gutter-md md:px-gutter-lg py-gutter-lg flex-1 flex flex-col gap-gutter-lg">
        <section className="border-b-2 border-border-ink pb-gutter-md">
          <h1 className="font-display text-display-md-mobile md:text-display-md text-ink-primary">Your account.</h1>
          <p className="font-body text-body-md text-secondary-text mt-1">Manage your profile, password, notifications, and privacy preferences.</p>
        </section>

        {profileNotice && <p role="status" className="bg-lavender-container border border-lavender-accent text-on-lavender-container rounded-sm px-gutter-md py-2 font-body text-body-sm w-fit">{profileNotice}</p>}
        {pwNotice && <p role="alert" className="bg-error-container border border-error text-on-error-container rounded-sm px-gutter-md py-2 font-body text-body-sm w-fit">{pwNotice}</p>}

        {/* Profile Information */}
        <section className="bg-white-panel border-2 border-border-ink rounded-md offset-shadow p-gutter-lg flex flex-col gap-gutter-md">
          <h2 className="font-headline text-headline-md text-ink-primary">Profile</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-md">
            <div className="flex flex-col gap-1">
              <label htmlFor="profile-name" className="font-label text-label-sm text-secondary-text">Full name</label>
              <input id="profile-name" type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder={user?.email?.split('@')[0]} className="rounded-sm border-2 border-border-ink bg-warm-bg px-gutter-sm py-2 font-body text-body-md text-ink-primary focus:ring-0" />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="profile-email" className="font-label text-label-sm text-secondary-text">Email address</label>
              <input id="profile-email" type="email" value={email ?? user?.email ?? ''} onChange={(e) => setEmail(e.target.value)} className="rounded-sm border-2 border-border-ink bg-warm-bg px-gutter-sm py-2 font-body text-body-md text-ink-primary focus:ring-0" />
            </div>
          </div>
          <div className="flex justify-end">
            <button type="button" onClick={handleSaveProfile} className="px-gutter-md py-2 rounded-sm bg-ink-primary text-white-panel border border-border-ink offset-shadow-sm font-label text-label-sm">Save profile</button>
          </div>
        </section>

        {/* Password Management */}
        <section className="bg-white-panel border-2 border-border-ink rounded-md offset-shadow p-gutter-lg flex flex-col gap-gutter-md">
          <h2 className="font-headline text-headline-md text-ink-primary">Password</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-md">
            <div className="flex flex-col gap-1">
              <label htmlFor="current-pw" className="font-label text-label-sm text-secondary-text">Current password</label>
              <input id="current-pw" type="password" autoComplete="current-password" className="rounded-sm border-2 border-border-ink bg-warm-bg px-gutter-sm py-2 font-body text-body-md text-ink-primary focus:ring-0" />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="new-pw" className="font-label text-label-sm text-secondary-text">New password</label>
              <input id="new-pw" type="password" autoComplete="new-password" placeholder="At least 12 characters" className="rounded-sm border-2 border-border-ink bg-warm-bg px-gutter-sm py-2 font-body text-body-md text-ink-primary focus:ring-0" />
            </div>
          </div>
          <div className="flex justify-end">
            <button type="button" onClick={handleUpdatePassword} className="px-gutter-md py-2 rounded-sm bg-white-panel text-ink-primary border border-border-ink font-label text-label-sm hover:bg-light-grey">Update password</button>
          </div>
        </section>

        {/* Notifications & Privacy */}
        <section className="bg-white-panel border-2 border-border-ink rounded-md offset-shadow p-gutter-lg flex flex-col gap-gutter-md">
          <h2 className="font-headline text-headline-md text-ink-primary">Notifications &amp; Privacy</h2>
          <label className="flex items-center justify-between gap-gutter-md cursor-pointer">
            <div>
              <p className="font-body text-body-md text-ink-primary">Weekly resume check-in reminders</p>
              <p className="font-body text-body-sm text-secondary-text">Receive a digest when you have unreviewed suggestions.</p>
            </div>
            <input type="checkbox" checked={reminders} onChange={(e) => handleToggleReminders(e.target.checked)} className="w-5 h-5 rounded-sm border-2 border-border-ink text-ink-primary focus:ring-0" />
          </label>
          <div className="border-t border-light-outline-variant pt-gutter-md">
            <p className="font-body text-body-sm text-secondary-text">
              Your uploaded resumes and saved versions remain private to your account and are never shared publicly unless you export them.
            </p>
          </div>
        </section>

        {/* Sign Out & Account Deletion */}
        <section className="bg-white-panel border-2 border-border-ink rounded-md p-gutter-lg flex flex-wrap items-center justify-between gap-gutter-md">
          <button type="button" onClick={handleLogout} className="px-gutter-md py-2 rounded-sm bg-white-panel text-ink-primary border border-border-ink font-label text-label-sm hover:bg-light-grey">Sign out</button>
          <button type="button" onClick={() => setConfirmDelete((v) => !v)} className="px-gutter-md py-2 rounded-sm bg-error-container text-on-error-container border border-error font-label text-label-sm hover:bg-error hover:text-on-error">Delete account</button>
          {confirmDelete && (
            <div className="basis-full border-t border-light-outline-variant pt-gutter-md flex flex-col sm:flex-row gap-gutter-sm">
              <label htmlFor="delete-confirm" className="sr-only">Type DELETE to confirm</label>
              <input id="delete-confirm" type="text" value={deleteConfirm} onChange={(e) => setDeleteConfirm(e.target.value)} placeholder="Type DELETE to confirm"
                className="flex-1 rounded-sm border-2 border-error bg-warm-bg px-gutter-sm py-2 font-body text-body-md text-ink-primary" />
              <button type="button" disabled={deleteConfirm !== 'DELETE' || loading} onClick={handleDeleteAccount}
                className="px-gutter-md py-2 rounded-sm bg-error text-on-error border border-error font-label text-label-sm disabled:opacity-50 disabled:cursor-not-allowed">
                {loading ? 'Deleting…' : 'Permanently delete'}
              </button>
            </div>
          )}
        </section>
      </main>

      {/* Mobile Bottom Navigation */}
      <nav aria-label="Mobile navigation" className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white-panel border-t-2 border-border-ink h-16 px-gutter-lg flex items-center justify-around">
        <Link href="/" className="flex flex-col items-center gap-0.5 text-secondary-text"><span className="material-symbols-outlined text-[22px]" aria-hidden="true">home</span><span className="font-label text-label-sm">Home</span></Link>
        <Link href="/dashboard" className="flex flex-col items-center gap-0.5 text-secondary-text"><span className="material-symbols-outlined text-[22px]" aria-hidden="true">folder</span><span className="font-label text-label-sm">My Resumes</span></Link>
      </nav>
    </div>
  );
}
