'use client';
import type { AdminJobRow, AdminJobsView } from '@eze/client';
import { formatPrice, locale, t } from '@eze/client';
import { jobStatus } from '@/lib/lang';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';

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

  return (
    <main>
      <header>
        <h1><span className="brand" />{t('Jobs')}</h1>
        <Link href="/" style={{ marginRight: 90 }}>{t('Back to dashboard')}</Link>
      </header>
      <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
        {TABS.map((tab) => (
          <button key={tab.view} onClick={() => setView(tab.view)} style={{ background: view === tab.view ? 'var(--yellow)' : '#fff', border: '1px solid #ddd' }}>
            {t(tab.label)}
          </button>
        ))}
        <input placeholder={t('Search title, customer, technician, email or job id')} value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: 1, minWidth: 240 }} />
      </div>
      {error && <p style={{ color: '#c2410c' }}>{error}</p>}
      <table>
        <thead>
          <tr><th>{t('Updated')}</th><th>{t('Job')}</th><th>{t('Status')}</th><th>{t('Customer')}</th><th>{t('Technician')}</th><th>{t('City')}</th><th>{t('Type')}</th><th>{t('Price')}</th><th>{t('Chat')}</th></tr>
        </thead>
        <tbody>
          {rows?.map((j) => (
            <tr key={j.id}>
              <td>{new Date(j.updated_at).toLocaleString(locale())}</td>
              <td><Link href={`/jobs/${j.id}`}>{j.kind === 'package' ? t('Package delivery') : j.title}</Link></td>
              <td>
                <span className="pill">{jobStatus(j.status)}</span>
                {j.stuck && <span className="pill" style={{ background: '#fdecec', color: '#c2410c', marginLeft: 4 }}>{t('no tech 10+ min')}</span>}
              </td>
              <td>{j.customer_name ?? ''}</td>
              <td>{j.technician_name ?? <span className="muted">{t('none yet')}</span>}</td>
              <td>{j.market ?? ''}</td>
              <td>{j.kind === 'package' ? t('Package') : j.delivery_mode === 'remote' ? t('Remote') : t('On site')}</td>
              <td>{formatPrice(j.price_cents, j.currency)}</td>
              <td>{j.message_count || ''}</td>
            </tr>
          ))}
          {rows?.length === 0 && <tr><td colSpan={9} className="muted">{t('Nothing here.')}</td></tr>}
        </tbody>
      </table>
    </main>
  );
}
