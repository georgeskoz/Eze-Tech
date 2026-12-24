'use client';
import type { AdminDispute, AdminJobRow } from '@eze/client';
import { DISPUTE_REASONS, formatPrice, locale, t } from '@eze/client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { jobStatus } from '@/lib/lang';
import { supabase } from '@/lib/supabase';
import { Icon, PageHead, Pill, Stat, toneOf } from '@/lib/ui';

interface Numbers { online: number; approved: number; today: number; rung: number; firstRing: number }

/** Live dispatch: today's numbers, the jobs going on now, and what needs a person to look at it. */
export default function Dashboard() {
  const [live, setLive] = useState<AdminJobRow[] | null>(null);
  const [attention, setAttention] = useState<AdminJobRow[]>([]);
  const [disputes, setDisputes] = useState<AdminDispute[]>([]);
  const [n, setN] = useState<Numbers | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const load = async () => {
      const midnight = new Date();
      midnight.setHours(0, 0, 0, 0);
      const weekAgo = new Date(Date.now() - 7 * 86_400_000).toISOString();
      const count = (table: string) => supabase.from(table).select('id', { count: 'exact', head: true });
      try {
        const [j, a, d, online, approved, today, rung, firstRing] = await Promise.all([
          api.admin.jobs('active'),
          api.admin.jobs('attention'),
          api.admin.disputes('open'),
          count('technicians').eq('is_online', true),
          count('technicians').eq('status', 'approved'),
          count('jobs').gte('created_at', midnight.toISOString()).neq('status', 'draft'),
          count('jobs').gte('accepted_at', weekAgo),
          count('jobs').gte('accepted_at', weekAgo).eq('offer_attempts', 1),
        ]);
        setLive(j);
        setAttention(a);
        setDisputes(d);
        setN({ online: online.count ?? 0, approved: approved.count ?? 0, today: today.count ?? 0, rung: rung.count ?? 0, firstRing: firstRing.count ?? 0 });
        setError(null);
      } catch (e) {
        setError((e as Error).message);
      }
    };
    void load();
    const timer = setInterval(() => void load(), 30_000);
    const ch = supabase.channel('admin-jobs').on('postgres_changes', { event: '*', schema: 'public', table: 'jobs' }, () => void load()).subscribe();
    return () => {
      clearInterval(timer);
      void supabase.removeChannel(ch);
    };
  }, []);

  return (
    <main>
      <PageHead title={t('Live dispatch')} sub={new Date().toLocaleDateString(locale(), { weekday: 'long', month: 'long', day: 'numeric' })} />
      {error && <p className="error">{error}</p>}
      <div className="stats">
        <Stat label={t('Technicians online')} value={n?.online ?? '–'} note={n ? t('of {n} approved', { n: n.approved }) : ' '} />
        <Stat label={t('Jobs today')} value={n?.today ?? '–'} note={live ? t('{n} live now', { n: live.length }) : ' '} />
        <Stat label={t('Looking for a technician')} value={live ? live.filter((x) => x.status === 'searching' || x.status === 'offered').length : '–'} note={t('Right now')} />
        <Stat label={t('First-ring accepts')} value={n?.rung ? new Intl.NumberFormat(locale(), { style: 'percent' }).format(n.firstRing / n.rung) : '–'} note={t('Last 7 days')} />
      </div>
      <div className="split">
        <section className="card">
          <div className="between"><h2>{t('Live jobs')}</h2><Link href="/jobs">{t('Open the jobs board')}</Link></div>
          <div className="scroll">
            <table>
              <thead><tr><th>{t('Job')}</th><th>{t('Status')}</th><th>{t('Type')}</th><th className="num">{t('Price')}</th></tr></thead>
              <tbody>
                {live?.slice(0, 12).map((j) => (
                  <tr key={j.id}>
                    <td><Link href={`/jobs/${j.id}`}>{j.title}</Link><div className="muted small">{[new Date(j.created_at).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' }), j.market].filter(Boolean).join(' · ')}</div></td>
                    <td><Pill tone={toneOf(j.status)}>{jobStatus(j.status)}</Pill></td>
                    <td>{j.delivery_mode === 'remote' ? t('Remote') : t('On site')}</td>
                    <td className="num">{formatPrice(j.price_cents, j.currency)}</td>
                  </tr>
                ))}
                {live?.length === 0 && <tr><td colSpan={4} className="muted">{t('No live jobs right now.')}</td></tr>}
              </tbody>
            </table>
          </div>
        </section>
        <section className="card">
          <h2>{t('Needs attention')}</h2>
          {attention.slice(0, 5).map((j) => (
            <div key={j.id} className="quote person" style={{ alignItems: 'flex-start' }}>
              <span style={{ color: 'var(--red)' }}><Icon name="warning" /></span>
              <div>
                <Link href={`/jobs/${j.id}`}>{j.title}</Link>
                <div className="muted small">{[j.stuck ? t('no tech 10+ min') : jobStatus(j.status), j.market, j.customer_name].filter(Boolean).join(' · ')}</div>
              </div>
            </div>
          ))}
          {disputes.slice(0, 5).map((d) => (
            <div key={d.id} className="quote person" style={{ alignItems: 'flex-start' }}>
              <span style={{ color: '#1b4a7a' }}><Icon name="flag" /></span>
              <div>
                <Link href="/disputes">{d.job_title}</Link>
                <div className="muted small">{t('Problem reported')} · {t(DISPUTE_REASONS[d.reason])}</div>
              </div>
            </div>
          ))}
          {live && attention.length + disputes.length === 0 && <p className="muted">{t('All good. Nothing is waiting for you.')}</p>}
        </section>
      </div>
    </main>
  );
}
