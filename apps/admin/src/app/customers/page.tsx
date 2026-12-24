'use client';
import type { AdminCustomerRow } from '@eze/client';
import { locale, t } from '@eze/client';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { downloadCsv, Icon, PageHead, Pill, Search } from '@/lib/ui';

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

  const day = (d: string) => new Date(d).toLocaleDateString(locale(), { dateStyle: 'medium' });

  function exportCsv() {
    downloadCsv('eze-tech-customers', [
      [t('Name'), t('Email'), t('Phone'), t('Joined'), t('Jobs'), t('Completed'), t('Cancelled'), t('Last job'), t('Blocked')],
      ...(rows ?? []).map((c) => [c.full_name, c.email, c.phone, c.created_at.slice(0, 10), c.jobs, c.completed, c.cancelled, c.last_job_at?.slice(0, 10), c.is_blocked ? t('Yes') : t('No')]),
    ]);
  }

  return (
    <main>
      <PageHead title={t('Customers')} sub={rows ? t('{n} customers · {blocked} blocked', { n: rows.length, blocked: rows.filter((c) => c.is_blocked).length }) : ' '}>
        <button className="ghost" disabled={!rows?.length} onClick={exportCsv}><Icon name="upload" size={19} />{t('Export CSV')}</button>
      </PageHead>
      {error && <p className="error">{error}</p>}
      <section className="card">
        <div className="row"><Search value={q} onChange={setQ} placeholder={t('Search name, email or phone')} /></div>
        <div className="scroll">
          <table>
            <thead>
              <tr><th>{t('Name')}</th><th>{t('Contact')}</th><th>{t('Joined')}</th><th className="num">{t('Jobs')}</th><th className="num">{t('Completed')}</th><th className="num">{t('Cancelled')}</th><th>{t('Last job')}</th><th><span className="sr">{t('Block')}</span></th></tr>
            </thead>
            <tbody>
              {rows?.map((c) => (
                <tr key={c.id}>
                  <td>
                    <strong>{c.full_name ?? <span className="muted">{t('No name')}</span>}</strong>{' '}
                    {c.is_blocked && <Pill tone="red">{t('blocked')}</Pill>}
                  </td>
                  <td>{c.email}<div className="muted small">{c.phone}</div></td>
                  <td>{day(c.created_at)}</td>
                  <td className="num">{c.jobs}</td>
                  <td className="num">{c.completed}</td>
                  <td className="num">{c.cancelled}</td>
                  <td>{c.last_job_at ? day(c.last_job_at) : ''}</td>
                  <td className="num">
                    <button className={`${c.is_blocked ? 'ghost' : 'danger'} slim`} disabled={busy === c.id} onClick={() => toggle(c)}>
                      {c.is_blocked ? t('Unblock') : t('Block')}
                    </button>
                  </td>
                </tr>
              ))}
              {rows?.length === 0 && <tr><td colSpan={8} className="muted">{t('No customers found.')}</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
