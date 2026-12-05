'use client';
import type { AdminJobDetail } from '@eze/client';
import { formatPrice } from '@eze/client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';

const ENDED = ['completed', 'paid', 'cancelled', 'expired'];
const card = { background: '#fff', borderRadius: 12, padding: 18, display: 'grid', gap: 6 } as const;

/** One job: who, what, price, timeline, rings and the chat. Support can cancel it or confirm it on the customer's behalf. */
export default function JobDetail() {
  const { id } = useParams<{ id: string }>();
  const [job, setJob] = useState<AdminJobDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setJob(await api.admin.job(id));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [id]);
  useEffect(() => void load(), [load]);

  async function act(fn: () => Promise<unknown>) {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setBusy(false);
      await load();
    }
  }

  function cancel() {
    const reason = prompt('Why are you cancelling this job? Both people are notified.')?.trim();
    if (!reason || reason.length < 3) return;
    void act(() => api.admin.cancelJob(id, reason));
  }

  if (error) return <main><p style={{ color: '#c2410c' }}>{error}</p><Link href="/jobs">Back to jobs</Link></main>;
  if (!job) return <main><p className="muted">Loading…</p></main>;

  return (
    <main style={{ display: 'grid', gap: 16 }}>
      <header>
        <h1><span className="brand" />{job.title}</h1>
        <Link href="/jobs">Back to jobs</Link>
      </header>

      <section style={card}>
        <div><span className="pill">{job.status}</span> <span className="muted">payment: {job.payment_status}</span></div>
        <div>{job.service ?? 'Service'} · {job.delivery_mode === 'remote' ? 'Remote support' : 'On site'} · {formatPrice(job.price_cents, job.currency)} · {job.market ?? ''}</div>
        {job.address_text && <div className="muted">{job.address_text}</div>}
        {job.description && <div>“{job.description}”</div>}
        {job.ai_summary && <div className="muted">AI summary: {job.ai_summary}</div>}
        {job.cancel_reason && <div className="muted">Cancelled by {job.cancelled_by_name ?? 'someone'}: {job.cancel_reason}</div>}
        {job.review && <div>Rating: {'★'.repeat(job.review.rating)}{job.review.comment ? ` “${job.review.comment}”` : ''}</div>}
        <div className="muted" style={{ fontSize: 12 }}>Job id {job.id}</div>
        {!ENDED.includes(job.status) && (
          <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
            {job.status === 'pending_completion' && (
              <button disabled={busy} onClick={() => confirm('Confirm the job is done on the customer\'s behalf?') && act(() => api.jobs.setStatus(id, 'completed'))}>
                Confirm job done
              </button>
            )}
            <button disabled={busy} onClick={cancel} style={{ background: '#c2410c', color: '#fff' }}>Cancel job</button>
          </div>
        )}
      </section>

      <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))' }}>
        <section style={card}>
          <strong>Customer</strong>
          <div>{job.customer.name ?? 'No name'}</div>
          <div className="muted">{[job.customer.phone, job.customer.email].filter(Boolean).join(' · ')}</div>
        </section>
        <section style={card}>
          <strong>Technician</strong>
          {job.technician ? (
            <>
              <div>{job.technician.name ?? 'No name'}</div>
              <div className="muted">{[job.technician.phone, job.technician.email].filter(Boolean).join(' · ')}</div>
            </>
          ) : <div className="muted">None assigned</div>}
        </section>
      </div>

      <section style={card}>
        <strong>Timeline</strong>
        {job.history.map((h, i) => (
          <div key={i}>
            <span className="muted">{new Date(h.created_at).toLocaleString()}</span> · {h.from_status ? `${h.from_status} → ` : ''}{h.to_status}
            {h.actor ? <span className="muted"> by {h.actor}</span> : null}{h.note ? <span className="muted"> ({h.note})</span> : null}
          </div>
        ))}
        {job.offers.length > 0 && (
          <>
            <strong style={{ marginTop: 8 }}>Technicians rung</strong>
            {job.offers.map((o, i) => (
              <div key={i}>
                <span className="muted">{new Date(o.created_at).toLocaleTimeString()}</span> · {o.technician ?? 'Technician'} · {o.status}
                {o.eta_minutes != null ? <span className="muted"> · {o.eta_minutes} min away</span> : null}
              </div>
            ))}
          </>
        )}
      </section>

      <section style={card}>
        <strong>Chat</strong>
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>Read-only. Use it for support questions and disputes only.</p>
        {job.messages.length === 0 && <div className="muted">No messages.</div>}
        {job.messages.map((m) => (
          <div key={m.id}>
            <span className="muted">{new Date(m.created_at).toLocaleString()} · {m.sender ?? m.sender_role} ({m.sender_role}):</span> {m.body}
          </div>
        ))}
      </section>
    </main>
  );
}
