'use client';
import type { AdminDispute, DisputeOutcome } from '@eze/client';
import { DISPUTE_REASONS, formatPrice } from '@eze/client';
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
        <h1><span className="brand" />Problems reported</h1>
        <Link href="/">Back to dashboard</Link>
      </header>
      <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
        {(['open', 'resolved'] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)} style={{ background: tab === t ? 'var(--yellow)' : '#fff', border: '1px solid #ddd' }}>
            {t === 'open' ? 'Waiting for a decision' : 'Resolved'}
          </button>
        ))}
      </div>
      {error && <p style={{ color: '#c2410c' }}>{error}</p>}
      {rows?.length === 0 && <p className="muted">Nothing here.</p>}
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
    if (note.trim().length < 3) return alert('Write a short note: the customer and technician will see it.');
    let refundCents: number | undefined;
    if (outcome === 'refund_partial') {
      refundCents = Math.round(Number(amount) * 100);
      if (!Number.isFinite(refundCents) || refundCents <= 0) return alert('Enter the refund amount');
    }
    const what = outcome === 'refund_full' ? `a full refund of ${formatPrice(d.price_cents, d.currency)}` : outcome === 'refund_partial' ? `a refund of ${formatPrice(refundCents!, d.currency)}` : 'no refund';
    if (!confirm(`Resolve with ${what}? This can't be changed afterwards.`)) return;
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
        <span className="muted">{new Date(d.created_at).toLocaleString()}</span>
      </div>
      <div>
        <span className="pill">{DISPUTE_REASONS[d.reason]}</span>{' '}
        <span className="muted">reported by the {d.opener_role} {d.opened_by_name ?? ''} · job {d.job_status} · {formatPrice(d.price_cents, d.currency)}</span>
      </div>
      <div>“{d.details}”</div>
      {d.status === 'resolved' ? (
        <div className="muted">
          {OUTCOMES.find((o) => o.value === d.outcome)?.label}
          {d.refund_cents ? ` · ${formatPrice(d.refund_cents, d.currency)} before tax (${REFUND_TEXT[d.refund_status] ?? d.refund_status})` : ''}
          {d.refund_error ? ` · ${d.refund_error}` : ''}
          {' · '}by {d.resolved_by_name ?? 'admin'}: {d.resolution_note}
        </div>
      ) : (
        <div style={{ display: 'grid', gap: 8 }}>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            {OUTCOMES.map((o) => (
              <label key={o.value} style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                <input type="radio" name={`o-${d.id}`} checked={outcome === o.value} onChange={() => setOutcome(o.value)} /> {o.label}
              </label>
            ))}
            {outcome === 'refund_partial' && (
              <input type="number" min={1} step="0.01" placeholder={`Amount (${d.currency.toUpperCase()})`} value={amount} onChange={(e) => setAmount(e.target.value)} style={{ width: 160 }} />
            )}
          </div>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="Decision note (the customer and technician see this)"
            style={{ font: 'inherit', padding: 10, borderRadius: 10, border: '1px solid #ddd' }} />
          <div><button disabled={busy} onClick={resolve}>Resolve</button></div>
        </div>
      )}
    </section>
  );
}
