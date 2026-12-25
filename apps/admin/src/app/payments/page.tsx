'use client';
import type { AdminPaymentRow } from '@eze/client';
import { formatPrice, locale, t } from '@eze/client';
import { PAY_STATUS_TEXT } from '@/lib/lang';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { refreshCounts } from '@/lib/Shell';
import { Icon, PageHead, Pill, Tabs, toneOf } from '@/lib/ui';

const PAYOUT_TEXT: Record<string, string> = {
  none: '—',
  waiting: 'Waiting for the technician to finish payout setup',
  done: 'Sent',
  failed: 'Failed',
};

/**
 * Card payments (Stripe). "Needs attention" lists charges that failed, payouts that failed or are waiting for the
 * technician's Stripe setup, and anything with an error. Charges and waiting payouts are retried every minute; the button
 * retries now. Refused payouts are retried from the Payouts page. Card numbers and bank details are never here: they stay at Stripe.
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
      refreshCounts();
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main>
      <PageHead title={t('Payments')} sub={t('Card holds, charges and technician payouts')}>
        <button disabled={busy} onClick={retry}><Icon name="retry" size={19} />{t('Retry now')}</button>
      </PageHead>
      <Tabs value={view} onChange={setView} options={[{ value: 'attention', text: t('Needs attention') }, { value: 'all', text: t('All payments') }]} />
      {note && <p className="muted">{note}</p>}
      {error && <p className="error">{error}</p>}
      <section className="card">
        <div className="scroll">
          <table>
            <thead>
              <tr><th>{t('Job')}</th><th>{t('Customer')}</th><th>{t('Card')}</th><th className="num">{t('Total')}</th><th>{t('Technician')}</th><th>{t('Payout')}</th></tr>
            </thead>
            <tbody>
              {rows?.map((p) => (
                <tr key={p.job_id}>
                  <td>
                    <Link href={`/jobs/${p.job_id}`}>{p.title}</Link>
                    <div className="muted small">{new Date(p.updated_at).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' })}</div>
                    {p.last_error && <div className="error small">{p.last_error}</div>}
                  </td>
                  <td>{p.customer_name ?? '—'}</td>
                  <td><Pill tone={toneOf(p.status)}>{t(PAY_STATUS_TEXT[p.status] ?? p.status)}</Pill></td>
                  <td className="num">
                    <strong>{formatPrice(p.amount_cents, p.currency)}</strong>
                    <div className="muted small">{t('incl. {tax} tax', { tax: formatPrice(p.tax_cents, p.currency) })}</div>
                    {p.refunded_cents ? <div className="muted small">{t('{amount} refunded', { amount: formatPrice(p.refunded_cents, p.currency) })}</div> : null}
                  </td>
                  <td>{p.technician_name ?? '—'}{p.technician_name && p.payouts_ready === false ? <div className="muted small">{t('payout setup not finished')}</div> : null}</td>
                  <td className="wrap">
                    {p.transfer_status === 'none' ? '—' : <Pill tone={toneOf(p.transfer_status)}>{t(PAYOUT_TEXT[p.transfer_status] ?? p.transfer_status)}</Pill>}
                    {p.transfer_amount_cents != null && <div className="muted small">{formatPrice(p.transfer_amount_cents, p.currency)}{p.transfer_reversed_cents ? ` (${t('−{amount} after refunds', { amount: formatPrice(p.transfer_reversed_cents, p.currency) })})` : ''}</div>}
                  </td>
                </tr>
              ))}
              {rows?.length === 0 && <tr><td colSpan={6} className="muted">{t('Nothing here.')}</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
      <p className="muted small">{t('Charges and waiting payouts are tried again by themselves every minute. For a payout Stripe refused, use Try again on the Payouts page.')}</p>
    </main>
  );
}
