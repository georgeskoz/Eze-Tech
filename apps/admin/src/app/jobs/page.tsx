'use client';
import type { AdminJobRow, AdminJobsView } from '@eze/client';
import { formatPrice } from '@eze/client';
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
    const t = setInterval(() => void load(), 10_000);
    return () => clearInterval(t);
  }, [load]);

  return (
    <main>
      <header>
        <h1><span className="brand" />Jobs</h1>
        <Link href="/">Back to dashboard</Link>
      </header>
      <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
        {TABS.map((t) => (
          <button key={t.view} onClick={() => setView(t.view)} style={{ background: view === t.view ? 'var(--yellow)' : '#fff', border: '1px solid #ddd' }}>
            {t.label}
          </button>
        ))}
        <input placeholder="Search title, customer, technician, email or job id" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: 1, minWidth: 240 }} />
      </div>
      {error && <p style={{ color: '#c2410c' }}>{error}</p>}
      <table>
        <thead>
          <tr><th>Updated</th><th>Job</th><th>Status</th><th>Customer</th><th>Technician</th><th>City</th><th>Type</th><th>Price</th><th>Chat</th></tr>
        </thead>
        <tbody>
          {rows?.map((j) => (
            <tr key={j.id}>
              <td>{new Date(j.updated_at).toLocaleString()}</td>
              <td><Link href={`/jobs/${j.id}`}>{j.title}</Link></td>
              <td>
                <span className="pill">{j.status}</span>
                {j.stuck && <span className="pill" style={{ background: '#fdecec', color: '#c2410c', marginLeft: 4 }}>no tech 10+ min</span>}
              </td>
              <td>{j.customer_name ?? ''}</td>
              <td>{j.technician_name ?? <span className="muted">none yet</span>}</td>
              <td>{j.market ?? ''}</td>
              <td>{j.delivery_mode === 'remote' ? 'Remote' : 'On site'}</td>
              <td>{formatPrice(j.price_cents, j.currency)}</td>
              <td>{j.message_count || ''}</td>
            </tr>
          ))}
          {rows?.length === 0 && <tr><td colSpan={9} className="muted">Nothing here.</td></tr>}
        </tbody>
      </table>
    </main>
  );
}
