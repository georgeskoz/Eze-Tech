'use client';
import type { AdminDispute, DisputeOutcome } from '@eze/client';
import { DISPUTE_REASONS, formatPrice, locale, t } from '@eze/client';
import { jobStatus } from '@/lib/lang';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';

const OUTCOMES: { value: DisputeOutcome; label: string }[] = [
  { value: 'refund_full', label: 'Full refund' },
  { value: 'refund_partial', label: 'Partial refund' },
  { value: 'no_refund', label: 'No refund' },
  { value: 'other', label: 'Other (no money moves)' },
];

const REFUND_TEXT: Record<string, string> = {
  done: 'refunded to the card, with its sales tax; the technician payout was reduced in proportion',
  pending: 'refund being sent to the card',
  failed: 'refund failed, see Payments',
  none: 'nothing to refund',
};

/**
 * Problems reported after a job (up to 14 days). The decision and note are shown to the customer and technician in
 * the app. A refund goes back to the customer's card through Stripe right away (with its sales tax), and the
 * technician's payout is reduced in the same proportion.
 */
export default function Disputes() {
  const [tab, setTab] = useState<'open' | 'resolved'>('open');
  const [rows, setRows] = useState<AdminDispute[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setRows(await api.admin.disputes(tab));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [tab]);
  useEffect(() => void load(), [load]);

  return (
    <main>
      <header>
        <h1><span className="brand" />{t('Problems reported')}</h1>
        <Link href="/" style={{ marginRight: 90 }}>{t('Back to dashboard')}</Link>
      </header>
      <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
        {(['open', 'resolved'] as const).map((x) => (
          <button key={x} onClick={() => setTab(x)} style={{ background: tab === x ? 'var(--yellow)' : '#fff', border: '1px solid #ddd' }}>
            {x === 'open' ? t('Waiting for a decision') : t('Resolved')}
          </button>
        ))}
      </div>
      {error && <p style={{ color: '#c2410c' }}>{error}</p>}
      {rows?.length === 0 && <p className="muted">{t('Nothing here.')}</p>}
      <div style={{ display: 'grid', gap: 14 }}>
        {rows?.map((d) => <DisputeCard key={d.id} d={d} onDone={load} />)}
      </div>
    </main>
  );
}

function DisputeCard({ d, onDone }: { d: AdminDispute; onDone: () => Promise<void> }) {
  const [outcome, setOutcome] = useState<DisputeOutcome>('no_refund');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  async function resolve() {
    if (note.trim().length < 3) return alert(t('Write a short note: the customer and technician will see it.'));
    let refundCents: number | undefined;
    if (outcome === 'refund_partial') {
      refundCents = Math.round(Number(amount) * 100);
      if (!Number.isFinite(refundCents) || refundCents <= 0) return alert(t('Enter the refund amount'));
    }
    const what = outcome === 'refund_full' ? t('a full refund of {amount} plus its tax', { amount: formatPrice(d.price_cents, d.currency) })
      : outcome === 'refund_partial' ? t('a refund of {amount} plus its tax', { amount: formatPrice(refundCents!, d.currency) }) : t('no refund');
    if (!confirm(t('Resolve with {what}? The money goes back to the card right away. This cannot be changed afterwards.', { what }))) return;
    setBusy(true);
    try {
      await api.admin.resolveDispute(d.id, { outcome, refundCents, note: note.trim() });
      await onDone();
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section style={{ background: '#fff', borderRadius: 12, padding: 18, display: 'grid', gap: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <strong><Link href={`/jobs/${d.job_id}`}>{d.job_title}</Link></strong>
        <span className="muted">{new Date(d.created_at).toLocaleString(locale())}</span>
      </div>
      <div>
        <span className="pill">{t(DISPUTE_REASONS[d.reason])}</span>{' '}
        <span className="muted">{d.opener_role === 'customer' ? t('reported by the customer {name}', { name: d.opened_by_name ?? '' }) : t('reported by the technician {name}', { name: d.opened_by_name ?? '' })} · {jobStatus(d.job_status)} · {formatPrice(d.price_cents, d.currency)}</span>
      </div>
      <div>“{d.details}”</div>
      {d.status === 'resolved' ? (
        <div className="muted">
          {t(OUTCOMES.find((o) => o.value === d.outcome)?.label ?? '')}
          {d.refund_cents ? ` · ${t('{amount} before tax', { amount: formatPrice(d.refund_cents, d.currency) })} (${t(REFUND_TEXT[d.refund_status] ?? d.refund_status)})` : ''}
          {d.refund_error ? ` · ${d.refund_error}` : ''}
          {' · '}{t('by {name}', { name: d.resolved_by_name ?? t('admin') })}: {d.resolution_note}
        </div>
      ) : (
        <div style={{ display: 'grid', gap: 8 }}>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            {OUTCOMES.map((o) => (
              <label key={o.value} style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                <input type="radio" name={`o-${d.id}`} checked={outcome === o.value} onChange={() => setOutcome(o.value)} /> {t(o.label)}
              </label>
            ))}
            {outcome === 'refund_partial' && (
              <input type="number" min={1} step="0.01" placeholder={t('Amount before tax ({currency})', { currency: d.currency.toUpperCase() })} value={amount} onChange={(e) => setAmount(e.target.value)} style={{ width: 160 }} />
            )}
          </div>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder={t('Decision note (the customer and technician see this)')}
            style={{ font: 'inherit', padding: 10, borderRadius: 10, border: '1px solid #ddd' }} />
          <div><button disabled={busy} onClick={resolve}>{t('Resolve')}</button></div>
        </div>
      )}
    </section>
  );
}
