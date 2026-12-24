'use client';
import type { AdminJobRow, AdminJobsView } from '@eze/client';
import { formatPrice, locale, t } from '@eze/client';
import { jobStatus } from '@/lib/lang';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { PageHead, Pill, Search, Tabs, toneOf } from '@/lib/ui';

const TABS: { view: AdminJobsView; label: string }[] = [
  { view: 'active', label: 'Live now' },
  { view: 'attention', label: 'Needs attention' },
  { view: 'all', label: 'All jobs' },
];

/** Jobs board: live jobs refresh every 10 seconds. "Needs attention" = stuck searching, cancelled by the tech, expired, or reopened by the customer. */
export default function JobsBoard() {
  const [view, setView] = useState<AdminJobsView>('active');
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<AdminJobRow[] | null>(null);
  const [type, setType] = useState('');
  const [city, setCity] = useState('');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setRows(await api.admin.jobs(view, q.trim() || undefined));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [view, q]);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 10_000);
    return () => clearInterval(timer);
  }, [load]);

  const cities = [...new Set(rows?.map((j) => j.market).filter((m): m is string => !!m))].sort();
  const shown = rows?.filter((j) => (!type || j.delivery_mode === type) && (!city || j.market === city));

  return (
    <main>
      <PageHead title={t('Jobs')} sub={rows ? t('{n} shown · prices before tax', { n: shown!.length }) : ' '} />
      <Tabs value={view} onChange={setView} options={TABS.map((x) => ({ value: x.view, text: t(x.label) }))} />
      {error && <p className="error">{error}</p>}
      <section className="card">
        <div className="row">
          <Search value={q} onChange={setQ} placeholder={t('Search title, customer, technician, email or job id')} />
          <select value={type} onChange={(e) => setType(e.target.value)} aria-label={t('Type')}>
            <option value="">{t('All types')}</option>
            <option value="onsite">{t('On site')}</option>
            <option value="remote">{t('Remote')}</option>
          </select>
          <select value={city} onChange={(e) => setCity(e.target.value)} aria-label={t('City')}>
            <option value="">{t('All cities')}</option>
            {[...new Set([...cities, ...(city ? [city] : [])])].map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
        <div className="scroll">
          <table>
            <thead>
              <tr><th>{t('Job')}</th><th>{t('Status')}</th><th>{t('Customer')}</th><th>{t('Technician')}</th><th>{t('City')}</th><th>{t('Type')}</th><th className="num">{t('Price')}</th></tr>
            </thead>
            <tbody>
              {shown?.map((j) => (
                <tr key={j.id}>
                  <td>
                    <Link href={`/jobs/${j.id}`}>{j.title}</Link>
                    <div className="muted small">{new Date(j.updated_at).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' })}{j.message_count ? ` · ${t('Chat')} ${j.message_count}` : ''}</div>
                  </td>
                  <td><div className="row"><Pill tone={toneOf(j.status)}>{jobStatus(j.status)}</Pill>{j.stuck && <Pill tone="red">{t('no tech 10+ min')}</Pill>}</div></td>
                  <td>{j.customer_name ?? ''}</td>
                  <td>{j.technician_name ?? <span className="muted">{t('none yet')}</span>}</td>
                  <td>{j.market ?? ''}</td>
                  <td>{j.delivery_mode === 'remote' ? t('Remote') : t('On site')}</td>
                  <td className="num"><strong>{formatPrice(j.price_cents, j.currency)}</strong></td>
                </tr>
              ))}
              {shown?.length === 0 && <tr><td colSpan={7} className="muted">{t('Nothing here.')}</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
