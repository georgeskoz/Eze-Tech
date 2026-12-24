'use client';
import type { Session } from '@supabase/supabase-js';
import { t } from '@eze/client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { type ReactNode, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { supabase } from '@/lib/supabase';
import { Brand, Icon, LangSwitch, type IconName } from '@/lib/ui';

type CountKey = 'technicians' | 'disputes' | 'payments' | 'repeat';
const NAV: { href: string; label: string; icon: IconName; count?: CountKey }[] = [
  { href: '/', label: 'Dashboard', icon: 'grid' },
  { href: '/jobs', label: 'Jobs', icon: 'briefcase' },
  { href: '/customers', label: 'Customers', icon: 'person' },
  { href: '/technicians', label: 'Technicians', icon: 'shield', count: 'technicians' },
  { href: '/repeat-accounts', label: 'Repeat accounts', icon: 'people', count: 'repeat' },
  { href: '/disputes', label: 'Problems', icon: 'flag', count: 'disputes' },
  { href: '/payments', label: 'Payments', icon: 'card', count: 'payments' },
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

  if (session === undefined) return null;
  if (!session) return <SignIn />;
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

function SignIn() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  return (
    <div className="signin">
      <div className="card">
        <Brand />
        <h1>{t('Sign in')}</h1>
        {sent ? (
          <p>{t('Check your inbox.')}</p>
        ) : (
          <form style={{ display: 'grid', gap: 16 }} onSubmit={async (e) => { e.preventDefault(); await supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: false } }); setSent(true); }}>
            <p className="muted">{t('Sign in with your admin email. We will send you a link.')}</p>
            <label className="field">{t('Admin email')}<input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
            <button type="submit">{t('Send link')}</button>
          </form>
        )}
        <div className="between">
          <span className="row muted small"><Icon name="lock" size={18} />{t('Admins only')}</span>
          <LangSwitch />
        </div>
      </div>
    </div>
  );
}
