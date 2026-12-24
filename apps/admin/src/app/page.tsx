'use client';
import type { Session } from '@supabase/supabase-js';
import { formatPrice, locale, t } from '@eze/client';
import { jobStatus, techStatus } from '@/lib/lang';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { supabase } from '@/lib/supabase';

interface JobRow {
  id: string;
  title: string;
  status: string;
  match_mode: string;
  delivery_mode: string;
  price_cents: number | null;
  currency: string;
  markets: { name: string } | null;
  created_at: string;
  offer_attempts: number;
}
interface TechRow {
  id: string;
  status: string;
  is_online: boolean;
  rating_avg: number | null;
  jobs_completed: number;
}

/**
 * Phase 1 admin: sign in by email link, live jobs board, technicians list.
 * Only profiles with role 'admin' see data (enforced by database row-level security, not by this page).
 * Prices per city/country: /prices.
 * Technician approval queue: /technicians. TODO: customers, disputes, markets editor.
 */
export default function AdminHome() {
  const [session, setSession] = useState<Session | null>(null);
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [jobs, setJobs] = useState<JobRow[]>([]);
  const [techs, setTechs] = useState<TechRow[]>([]);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session) return;
    const load = async () => {
      const [j, tq] = await Promise.all([
        supabase.from('jobs').select('id,title,status,match_mode,delivery_mode,price_cents,currency,markets(name),created_at,offer_attempts').order('created_at', { ascending: false }).limit(50),
        supabase.from('technicians').select('id,status,is_online,rating_avg,jobs_completed').order('created_at', { ascending: false }).limit(50),
      ]);
      setJobs((j.data as unknown as JobRow[]) ?? []);
      setTechs((tq.data as TechRow[]) ?? []);
    };
    void load();
    const ch = supabase.channel('admin-jobs').on('postgres_changes', { event: '*', schema: 'public', table: 'jobs' }, () => void load()).subscribe();
    return () => void supabase.removeChannel(ch);
  }, [session]);

  if (!session) {
    return (
      <main>
        <h1><span className="brand" />{t('Eze Tech Admin')}</h1>
        <p className="muted">{t('Sign in with your admin email. We will send you a link.')}</p>
        {sent ? (
          <p>{t('Check your inbox.')}</p>
        ) : (
          <form onSubmit={async (e) => { e.preventDefault(); await supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: false } }); setSent(true); }} style={{ display: 'flex', gap: 8 }}>
            <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@eze-tech.net" />
            <button type="submit">{t('Send link')}</button>
          </form>
        )}
      </main>
    );
  }

  return (
    <main>
      <header>
        <h1><span className="brand" />{t('Eze Tech Admin')}</h1>
        <span style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', marginRight: 90 }}>
          <Link href="/jobs">{t('Jobs')}</Link>
          <Link href="/packages">{t('Packages')}</Link>
          <Link href="/customers">{t('Customers')}</Link>
          <Link href="/disputes">{t('Problems')}</Link>
          <Link href="/payments">{t('Payments')}</Link>
          <Link href="/technicians">{t('Technicians')}</Link>
          <RepeatLink />
          <Link href="/prices">{t('Services & prices')}</Link>
          <Link href="/issues">{t('Issues & suggested fixes')}</Link>
          <Link href="/invoices">{t('Invoices')}</Link>
          <button onClick={() => supabase.auth.signOut()}>{t('Sign out')}</button>
        </span>
      </header>
      <h2>{t('Live jobs')} <Link href="/jobs" style={{ fontSize: 14, fontWeight: 400 }}>{t('open the jobs board')}</Link></h2>
      <table>
        <thead><tr><th>{t('Created')}</th><th>{t('Title')}</th><th>{t('Status')}</th><th>{t('City')}</th><th>{t('Type')}</th><th>{t('Price')}</th><th>{t('Mode')}</th><th>{t('Rings')}</th></tr></thead>
        <tbody>
          {jobs.map((j) => (
            <tr key={j.id}>
              <td>{new Date(j.created_at).toLocaleString(locale())}</td>
              <td><Link href={`/jobs/${j.id}`}>{j.title}</Link></td>
              <td><span className="pill">{jobStatus(j.status)}</span></td>
              <td>{j.markets?.name ?? ''}</td>
              <td>{j.delivery_mode === 'remote' ? t('Remote') : t('On site')}</td>
              <td>{formatPrice(j.price_cents, j.currency)}</td>
              <td>{j.match_mode === 'auto' ? t('Auto-match') : t('Customer picks')}</td>
              <td>{j.offer_attempts}</td>
            </tr>
          ))}
          {jobs.length === 0 && <tr><td colSpan={8} className="muted">{t('No jobs yet.')}</td></tr>}
        </tbody>
      </table>
      <h2>{t('Technicians')}</h2>
      <table>
        <thead><tr><th>{t('Id')}</th><th>{t('Status')}</th><th>{t('Online')}</th><th>{t('Rating')}</th><th>{t('Jobs done')}</th></tr></thead>
        <tbody>
          {techs.map((tech) => (
            <tr key={tech.id}>
              <td className="muted">{tech.id.slice(0, 8)}</td>
              <td><span className="pill">{techStatus(tech.status)}</span></td>
              <td>{tech.is_online ? t('Yes') : t('No')}</td>
              <td>{tech.rating_avg ?? t('New')}</td>
              <td>{tech.jobs_completed}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}

/** "Repeat accounts" link, with how many possible repeat accounts are waiting for a look. */
function RepeatLink() {
  const [open, setOpen] = useState(0);
  useEffect(() => {
    api.admin.repeatAccountsOpen().then((r) => setOpen(r.open)).catch(() => {});
  }, []);
  return (
    <Link href="/repeat-accounts">
      {t('Repeat accounts')}
      {open > 0 && <span className="pill" style={{ background: '#fdecec', color: '#c2410c', marginLeft: 4 }}>{open}</span>}
    </Link>
  );
}
