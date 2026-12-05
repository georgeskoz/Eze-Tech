'use client';
import type { AdminPaymentRow } from '@eze/client';
import { formatPrice } from '@eze/client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';

const STATUS: Record<string, string> = {
  requires_payment: 'Card not added yet',
  authorized: 'Held on card',
  captured: 'Charged',
  released: 'Hold released (nothing charged)',
  failed: 'Charge failed',
  refunded: 'Refunded',
  partially_refunded: 'Partly refunded',
};
const PAYOUT: Record<string, string> = {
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
      setNote(`Charged ${r.captured}, paid out ${r.paid}, refunded ${r.refunded}, released ${r.released}.`);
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
        <h1><span className="brand" />Payments</h1>
        <Link href="/">Back to dashboard</Link>
      </header>
      <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
        {(['attention', 'all'] as const).map((v) => (
          <button key={v} onClick={() => setView(v)} style={{ background: view === v ? 'var(--yellow)' : '#fff', border: '1px solid #ddd' }}>
            {v === 'attention' ? 'Needs attention' : 'All payments'}
          </button>
        ))}
        <button disabled={busy} onClick={retry}>Retry now</button>
      </div>
      {note && <p className="muted">{note}</p>}
      {error && <p style={{ color: '#c2410c' }}>{error}</p>}
      {rows?.length === 0 && <p className="muted">Nothing here.</p>}
      {rows && rows.length > 0 && (
        <table>
          <thead>
            <tr><th>Job</th><th>Customer</th><th>Card</th><th>Total</th><th>Technician</th><th>Payout</th><th>Problem</th></tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.job_id}>
                <td><Link href={`/jobs/${p.job_id}`}>{p.title}</Link><div className="muted">{new Date(p.updated_at).toLocaleString()}</div></td>
                <td>{p.customer_name ?? '—'}</td>
                <td>{STATUS[p.status] ?? p.status}</td>
                <td>
                  {formatPrice(p.amount_cents, p.currency)}
                  <div className="muted">incl. {formatPrice(p.tax_cents, p.currency)} tax{p.refunded_cents ? ` · ${formatPrice(p.refunded_cents, p.currency)} refunded` : ''}</div>
                </td>
                <td>{p.technician_name ?? '—'}{p.technician_name && p.payouts_ready === false ? <div className="muted">payout setup not finished</div> : null}</td>
                <td>
                  {PAYOUT[p.transfer_status] ?? p.transfer_status}
                  {p.transfer_amount_cents != null && <div className="muted">{formatPrice(p.transfer_amount_cents, p.currency)}{p.transfer_reversed_cents ? ` (−${formatPrice(p.transfer_reversed_cents, p.currency)} after refunds)` : ''}</div>}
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
