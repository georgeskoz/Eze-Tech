'use client';
import type { Session } from '@supabase/supabase-js';
import { t } from '@eze/client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { type FormEvent, type ReactNode, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { supabase } from '@/lib/supabase';
import { Brand, Icon, LangSwitch, type IconName } from '@/lib/ui';

type CountKey = 'technicians' | 'disputes' | 'payments' | 'repeat' | 'cases';
const NAV: { href: string; label: string; icon: IconName; count?: CountKey }[] = [
  { href: '/', label: 'Dashboard', icon: 'grid' },
  { href: '/jobs', label: 'Jobs', icon: 'briefcase' },
  { href: '/customers', label: 'Customers', icon: 'person' },
  { href: '/technicians', label: 'Technicians', icon: 'shield', count: 'technicians' },
  { href: '/repeat-accounts', label: 'Repeat accounts', icon: 'people', count: 'repeat' },
  { href: '/disputes', label: 'Disputes', icon: 'flag', count: 'disputes' },
  { href: '/cases', label: 'Support cases', icon: 'chat', count: 'cases' },
  { href: '/payments', label: 'Payments', icon: 'card', count: 'payments' },
  { href: '/payouts', label: 'Payouts', icon: 'send' },
  { href: '/accounting', label: 'Accounting', icon: 'chart' },
  { href: '/prices', label: 'Services & prices', icon: 'tag' },
  { href: '/issues', label: 'Suggested fixes', icon: 'bulb' },
  { href: '/invoices', label: 'Invoices', icon: 'doc' },
];

const COUNTS_EVENT = 'eze:counts';
/** Call after a decision (approve, resolve, retry...) so the numbers in the side menu follow. */
export const refreshCounts = () => window.dispatchEvent(new Event(COUNTS_EVENT));

/**
 * Side menu around every page, and the sign-in screen when nobody is signed in.
 * Only profiles with role 'admin' see data (enforced by the API and database row-level security, not by this page).
 */
export function Shell({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  // Someone signed in with a customer or technician account gets a clear message instead of empty pages.
  const userId = session?.user.id;
  const [access, setAccess] = useState<'admin' | 'other' | 'unknown' | null>(null);
  useEffect(() => {
    setAccess(null);
    if (!userId) return;
    let live = true;
    void supabase.rpc('is_admin').then(({ data, error }) => { if (live) setAccess(error ? 'unknown' : data === true ? 'admin' : 'other'); });
    return () => { live = false; };
  }, [userId]);

  if (session === undefined) return null;
  if (!session) return <SignIn />;
  if (access === null) return null;
  if (access !== 'admin') return <NotAdmin email={session.user.email} failed={access === 'unknown'} />;
  return (
    <div className="shell">
      <SideMenu />
      {children}
    </div>
  );
}

function SideMenu() {
  const path = usePathname();
  const [counts, setCounts] = useState<Partial<Record<CountKey, number>>>({});

  useEffect(() => {
    let live = true;
    const load = () => {
      const put = (key: CountKey, n: Promise<number>) => void n.then((v) => live && setCounts((c) => ({ ...c, [key]: v }))).catch(() => {});
      put('technicians', api.admin.technicians('pending_review').then((l) => l.filter((x) => x.submitted_at).length));
      put('disputes', api.admin.disputes('open').then((l) => l.length));
      put('cases', api.admin.casesOpen().then((r) => r.open));
      put('payments', api.admin.payments('attention').then((l) => l.length));
      put('repeat', api.admin.repeatAccountsOpen().then((r) => r.open));
    };
    load();
    const timer = setInterval(load, 60_000);
    window.addEventListener(COUNTS_EVENT, load);
    return () => {
      live = false;
      clearInterval(timer);
      window.removeEventListener(COUNTS_EVENT, load);
    };
  }, []);

  // On a phone the menu is a strip that scrolls sideways: keep the current page in view.
  useEffect(() => { document.querySelector('.nav [aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' }); }, [path]);

  return (
    <aside className="side">
      <Brand />
      <nav className="nav" aria-label={t('Menu')}>
        {NAV.map((n) => {
          const count = n.count ? counts[n.count] ?? 0 : 0;
          const here = n.href === '/' ? path === '/' : path.startsWith(n.href);
          return (
            <Link key={n.href} href={n.href} aria-current={here ? 'page' : undefined}>
              <Icon name={n.icon} />
              {t(n.label)}
              {count > 0 && <span className="n">{count}</span>}
            </Link>
          );
        })}
        <hr />
        <button onClick={() => supabase.auth.signOut()}><Icon name="out" />{t('Sign out')}</button>
      </nav>
    </aside>
  );
}

function SignInCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="signin">
      <div className="card">
        <Brand />
        <h1>{title}</h1>
        {children}
        <div className="between">
          <span className="row muted small"><Icon name="lock" size={18} />{t('Admins only')}</span>
          <LangSwitch />
        </div>
      </div>
    </div>
  );
}

function SignIn() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (!err) return;
    setError(
      err.code === 'invalid_credentials' ? t('Wrong email or password.')
        : err.status === 429 ? t('Too many tries. Wait a few minutes, then try again.')
        : t('Could not sign in: {error}', { error: err.message }),
    );
  }

  return (
    <SignInCard title={t('Sign in')}>
      <form style={{ display: 'grid', gap: 16 }} onSubmit={submit}>
        <label className="field">{t('Admin email')}<input type="email" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <label className="field">{t('Password')}<input type={show ? 'text' : 'password'} required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        <label className="row small"><input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} />{t('Show password')}</label>
        {error && <p className="error" role="alert">{error}</p>}
        <button type="submit" disabled={busy}>{busy ? t('Signing in…') : t('Sign in')}</button>
      </form>
    </SignInCard>
  );
}

function NotAdmin({ email, failed }: { email: string | undefined; failed: boolean }) {
  return (
    <SignInCard title={failed ? t('Could not check your account') : t('Not an admin account')}>
      <p>{failed ? t('Check your internet connection, then try again.') : t('{email} is signed in, but it is not an admin account.', { email: email ?? t('this account') })}</p>
      <div className="row">
        {failed && <button onClick={() => location.reload()}>{t('Try again')}</button>}
        <button className="ghost" onClick={() => supabase.auth.signOut()}>{t('Sign out')}</button>
      </div>
    </SignInCard>
  );
}
