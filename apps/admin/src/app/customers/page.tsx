'use client';
import type { AdminCustomerRow } from '@eze/client';
import { locale, t } from '@eze/client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';

/** Customers with their job counts. Blocking stops the account from using the apps; it is recorded in the audit log. */
export default function Customers() {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<AdminCustomerRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setRows(await api.admin.customers(q.trim() || undefined));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [q]);
  useEffect(() => void load(), [load]);

  async function toggle(c: AdminCustomerRow) {
    let note: string | undefined;
    if (!c.is_blocked) {
      note = prompt(t('Block {name}? They will not be able to use the app. Reason:', { name: c.full_name ?? t('this customer') }))?.trim();
      if (!note) return;
    } else if (!confirm(t('Unblock {name}?', { name: c.full_name ?? t('this customer') }))) return;
    setBusy(c.id);
    try {
      await api.admin.blockCustomer(c.id, !c.is_blocked, note);
      await load();
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <main>
      <header>
        <h1><span className="brand" />{t('Customers')}</h1>
        <Link href="/" style={{ marginRight: 90 }}>{t('Back to dashboard')}</Link>
      </header>
      <div style={{ display: 'flex', marginBottom: 16 }}>
        <input placeholder={t('Search name, email or phone')} value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: 1 }} />
      </div>
      {error && <p style={{ color: '#c2410c' }}>{error}</p>}
      <table>
        <thead>
          <tr><th>{t('Name')}</th><th>{t('Contact')}</th><th>{t('Joined')}</th><th>{t('Jobs')}</th><th>{t('Completed')}</th><th>{t('Cancelled')}</th><th>{t('Last job')}</th><th></th></tr>
        </thead>
        <tbody>
          {rows?.map((c) => (
            <tr key={c.id}>
              <td>
                {c.full_name ?? <span className="muted">{t('No name')}</span>}{' '}
                {c.is_blocked && <span className="pill" style={{ background: '#fdecec', color: '#c2410c' }}>{t('blocked')}</span>}
              </td>
              <td className="muted">{[c.email, c.phone].filter(Boolean).join(' · ')}</td>
              <td>{new Date(c.created_at).toLocaleDateString(locale())}</td>
              <td>{c.jobs}</td>
              <td>{c.completed}</td>
              <td>{c.cancelled}</td>
              <td>{c.last_job_at ? new Date(c.last_job_at).toLocaleDateString(locale()) : ''}</td>
              <td>
                <button disabled={busy === c.id} onClick={() => toggle(c)} style={c.is_blocked ? { background: '#fff', border: '1px solid #ddd' } : { background: '#fff', border: '1px solid #c2410c', color: '#c2410c' }}>
                  {c.is_blocked ? t('Unblock') : t('Block')}
                </button>
              </td>
            </tr>
          ))}
          {rows?.length === 0 && <tr><td colSpan={8} className="muted">{t('No customers found.')}</td></tr>}
        </tbody>
      </table>
    </main>
  );
}
