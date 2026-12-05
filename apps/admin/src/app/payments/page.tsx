'use client';
import type { AdminPaymentRow } from '@eze/client';
import { formatPrice, locale, t } from '@eze/client';
import { PAY_STATUS_TEXT } from '@/lib/lang';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';

const PAYOUT_TEXT: Record<string, string> = {
  none: '—',
  waiting: 'Waiting for the technician to finish payout setup',
  done: 'Sent',
  failed: 'Failed',
};

/**
 * Card payments (Stripe). "Needs attention" lists charges that failed, payouts that failed or are waiting for the
 * technician's Stripe setup, and anything with an error. Everything is retried automatically every minute; the button
 * retries now. Card numbers and bank details are never here: they stay at Stripe.
 */
export default function Payments() {
  const [view, setView] = useState<'attention' | 'all'>('attention');
  const [rows, setRows] = useState<AdminPaymentRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setRows(await api.admin.payments(view));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [view]);
  useEffect(() => void load(), [load]);

  async function retry() {
    setBusy(true);
    try {
      const r = await api.admin.retryPayments();
      setNote(t('Charged {captured}, paid out {paid}, refunded {refunded}, released {released}.', r));
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main>
      <header>
        <h1><span className="brand" />{t('Payments')}</h1>
        <Link href="/" style={{ marginRight: 90 }}>{t('Back to dashboard')}</Link>
      </header>
      <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
        {(['attention', 'all'] as const).map((v) => (
          <button key={v} onClick={() => setView(v)} style={{ background: view === v ? 'var(--yellow)' : '#fff', border: '1px solid #ddd' }}>
            {v === 'attention' ? t('Needs attention') : t('All payments')}
          </button>
        ))}
        <button disabled={busy} onClick={retry}>{t('Retry now')}</button>
      </div>
      {note && <p className="muted">{note}</p>}
      {error && <p style={{ color: '#c2410c' }}>{error}</p>}
      {rows?.length === 0 && <p className="muted">{t('Nothing here.')}</p>}
      {rows && rows.length > 0 && (
        <table>
          <thead>
            <tr><th>{t('Job')}</th><th>{t('Customer')}</th><th>{t('Card')}</th><th>{t('Total')}</th><th>{t('Technician')}</th><th>{t('Payout')}</th><th>{t('Problem')}</th></tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.job_id}>
                <td><Link href={`/jobs/${p.job_id}`}>{p.title}</Link><div className="muted">{new Date(p.updated_at).toLocaleString(locale())}</div></td>
                <td>{p.customer_name ?? '—'}</td>
                <td>{t(PAY_STATUS_TEXT[p.status] ?? p.status)}</td>
                <td>
                  {formatPrice(p.amount_cents, p.currency)}
                  <div className="muted">{t('incl. {tax} tax', { tax: formatPrice(p.tax_cents, p.currency) })}{p.refunded_cents ? ` · ${t('{amount} refunded', { amount: formatPrice(p.refunded_cents, p.currency) })}` : ''}</div>
                </td>
                <td>{p.technician_name ?? '—'}{p.technician_name && p.payouts_ready === false ? <div className="muted">{t('payout setup not finished')}</div> : null}</td>
                <td>
                  {t(PAYOUT_TEXT[p.transfer_status] ?? p.transfer_status)}
                  {p.transfer_amount_cents != null && <div className="muted">{formatPrice(p.transfer_amount_cents, p.currency)}{p.transfer_reversed_cents ? ` (${t('−{amount} after refunds', { amount: formatPrice(p.transfer_reversed_cents, p.currency) })})` : ''}</div>}
                </td>
                <td style={{ color: p.last_error ? '#c2410c' : undefined }}>{p.last_error ?? ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </main>
  );
}
