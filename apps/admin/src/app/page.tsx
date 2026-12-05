'use client';
import type { Session } from '@supabase/supabase-js';
import { formatPrice } from '@eze/client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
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
      const [j, t] = await Promise.all([
        supabase.from('jobs').select('id,title,status,match_mode,delivery_mode,price_cents,currency,markets(name),created_at,offer_attempts').order('created_at', { ascending: false }).limit(50),
        supabase.from('technicians').select('id,status,is_online,rating_avg,jobs_completed').order('created_at', { ascending: false }).limit(50),
      ]);
      setJobs((j.data as unknown as JobRow[]) ?? []);
      setTechs((t.data as TechRow[]) ?? []);
    };
    void load();
    const ch = supabase.channel('admin-jobs').on('postgres_changes', { event: '*', schema: 'public', table: 'jobs' }, () => void load()).subscribe();
    return () => void supabase.removeChannel(ch);
  }, [session]);

  if (!session) {
    return (
      <main>
        <h1><span className="brand" />Eze Tech Admin</h1>
        <p className="muted">Sign in with your admin email. We will send you a link.</p>
        {sent ? (
          <p>Check your inbox.</p>
        ) : (
          <form onSubmit={async (e) => { e.preventDefault(); await supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: false } }); setSent(true); }} style={{ display: 'flex', gap: 8 }}>
            <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@eze-tech.net" />
            <button type="submit">Send link</button>
          </form>
        )}
      </main>
    );
  }

  return (
    <main>
      <header>
        <h1><span className="brand" />Eze Tech Admin</h1>
        <span style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <Link href="/jobs">Jobs</Link>
          <Link href="/customers">Customers</Link>
          <Link href="/disputes">Problems</Link>
          <Link href="/payments">Payments</Link>
          <Link href="/technicians">Technicians</Link>
          <Link href="/prices">Services & prices</Link>
          <Link href="/invoices">Invoices</Link>
          <button onClick={() => supabase.auth.signOut()}>Sign out</button>
        </span>
      </header>
      <h2>Live jobs <Link href="/jobs" style={{ fontSize: 14, fontWeight: 400 }}>open the jobs board</Link></h2>
      <table>
        <thead><tr><th>Created</th><th>Title</th><th>Status</th><th>City</th><th>Type</th><th>Price</th><th>Mode</th><th>Rings</th></tr></thead>
        <tbody>
          {jobs.map((j) => (
            <tr key={j.id}>
              <td>{new Date(j.created_at).toLocaleString()}</td>
              <td><Link href={`/jobs/${j.id}`}>{j.title}</Link></td>
              <td><span className="pill">{j.status}</span></td>
              <td>{j.markets?.name ?? ''}</td>
              <td>{j.delivery_mode === 'remote' ? 'Remote' : 'On site'}</td>
              <td>{formatPrice(j.price_cents, j.currency)}</td>
              <td>{j.match_mode === 'auto' ? 'Auto-match' : 'Customer picks'}</td>
              <td>{j.offer_attempts}</td>
            </tr>
          ))}
          {jobs.length === 0 && <tr><td colSpan={8} className="muted">No jobs yet.</td></tr>}
        </tbody>
      </table>
      <h2>Technicians</h2>
      <table>
        <thead><tr><th>Id</th><th>Status</th><th>Online</th><th>Rating</th><th>Jobs done</th></tr></thead>
        <tbody>
          {techs.map((t) => (
            <tr key={t.id}>
              <td className="muted">{t.id.slice(0, 8)}</td>
              <td><span className="pill">{t.status}</span></td>
              <td>{t.is_online ? 'Yes' : 'No'}</td>
              <td>{t.rating_avg ?? 'New'}</td>
              <td>{t.jobs_completed}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}
