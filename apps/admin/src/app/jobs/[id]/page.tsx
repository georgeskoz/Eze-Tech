'use client';
import type { AdminJobDetail } from '@eze/client';
import { formatPrice, locale, t } from '@eze/client';
import { jobStatus, PACKAGE_STATUS_TEXT, PAY_STATUS_TEXT } from '@/lib/lang';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { PackageSection } from '@/components/PackageSection';
import { api } from '@/lib/api';

const ENDED = ['completed', 'paid', 'cancelled', 'expired'];
const OFFER_STATUS_TEXT: Record<string, string> = {
  ringing: 'Ringing',
  accepted: 'Accepted',
  declined: 'Declined',
  expired: 'No answer',
  withdrawn: 'Withdrawn',
};
const ROLE_TEXT: Record<string, string> = { customer: 'customer', technician: 'technician' };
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
    const reason = prompt(t('Why are you cancelling this job? Both people are notified.'))?.trim();
    if (!reason || reason.length < 3) return;
    void act(() => api.admin.cancelJob(id, reason));
  }

  if (error) return <main><p style={{ color: '#c2410c' }}>{error}</p><Link href="/jobs">{t('Back to jobs')}</Link></main>;
  if (!job) return <main><p className="muted">{t('Loading…')}</p></main>;

  const isPackage = job.kind === 'package';
  const statusText = (x: string) => (isPackage && PACKAGE_STATUS_TEXT[x] ? t(PACKAGE_STATUS_TEXT[x]) : jobStatus(x));
  return (
    <main style={{ display: 'grid', gap: 16 }}>
      <header>
        <h1><span className="brand" />{isPackage ? t('Package delivery') : job.title}</h1>
        <Link href="/jobs" style={{ marginRight: 90 }}>{t('Back to jobs')}</Link>
      </header>

      <section style={card}>
        <div><span className="pill">{statusText(job.status)}</span> <span className="muted">{t('payment: {status}', { status: t(PAY_STATUS_TEXT[job.payment_status] ?? job.payment_status) })}</span></div>
        <div>{isPackage ? t('Package') : job.service ?? t('Service')} · {isPackage ? '' : `${job.delivery_mode === 'remote' ? t('Remote support') : t('On site')} · `}{formatPrice(job.price_cents, job.currency)} · {job.market ?? ''}</div>
        {job.address_text && <div className="muted">{job.address_text}</div>}
        {job.description && <div>“{job.description}”</div>}
        {job.ai_summary && <div className="muted">{t('AI summary: {summary}', { summary: job.ai_summary })}</div>}
        {job.cancel_reason && <div className="muted">{t('Cancelled by {name}: {reason}', { name: job.cancelled_by_name ?? t('someone'), reason: job.cancel_reason })}</div>}
        {job.review && <div>{t('Rating:')} {'★'.repeat(job.review.rating)}{job.review.comment ? ` “${job.review.comment}”` : ''}</div>}
        <div className="muted" style={{ fontSize: 12 }}>{t('Job id {id}', { id: job.id })}</div>
        {!isPackage && !ENDED.includes(job.status) && (
          <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
            {job.status === 'pending_completion' && (
              <button disabled={busy} onClick={() => confirm(t('Confirm the job is done on behalf of the customer? Their card will be charged.')) && act(() => api.jobs.setStatus(id, 'completed'))}>
                {t('Confirm job done')}
              </button>
            )}
            <button disabled={busy} onClick={cancel} style={{ background: '#c2410c', color: '#fff' }}>{t('Cancel job')}</button>
          </div>
        )}
      </section>

      {isPackage && <PackageSection id={id} onChange={() => void load()} />}

      <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))' }}>
        <section style={card}>
          <strong>{t('Customer')}</strong>
          <div>{job.customer.name ?? t('No name')}</div>
          <div className="muted">{[job.customer.phone, job.customer.email].filter(Boolean).join(' · ')}</div>
        </section>
        <section style={card}>
          <strong>{isPackage ? t('Courier') : t('Technician')}</strong>
          {job.technician ? (
            <>
              <div>{job.technician.name ?? t('No name')}</div>
              <div className="muted">{[job.technician.phone, job.technician.email].filter(Boolean).join(' · ')}</div>
            </>
          ) : <div className="muted">{t('None assigned')}</div>}
        </section>
      </div>

      <section style={card}>
        <strong>{t('Timeline')}</strong>
        {job.history.map((h, i) => (
          <div key={i}>
            <span className="muted">{new Date(h.created_at).toLocaleString(locale())}</span> · {h.from_status ? `${statusText(h.from_status)} → ` : ''}{statusText(h.to_status)}
            {h.actor ? <span className="muted"> {t('by {name}', { name: h.actor })}</span> : null}{h.note ? <span className="muted"> ({h.note})</span> : null}
          </div>
        ))}
        {job.offers.length > 0 && (
          <>
            <strong style={{ marginTop: 8 }}>{isPackage ? t('Couriers rung') : t('Technicians rung')}</strong>
            {job.offers.map((o, i) => (
              <div key={i}>
                <span className="muted">{new Date(o.created_at).toLocaleTimeString(locale())}</span> · {o.technician ?? t('Technician')} · {t(OFFER_STATUS_TEXT[o.status] ?? o.status)}
                {o.eta_minutes != null ? <span className="muted"> · {t('{n} min away', { n: o.eta_minutes })}</span> : null}
              </div>
            ))}
          </>
        )}
      </section>

      <section style={card}>
        <strong>{t('Chat')}</strong>
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>{t('Read-only. Use it for support questions and disputes only.')}</p>
        {job.messages.length === 0 && <div className="muted">{t('No messages.')}</div>}
        {job.messages.map((m) => (
          <div key={m.id}>
            <span className="muted">{new Date(m.created_at).toLocaleString(locale())} · {m.sender ?? t(ROLE_TEXT[m.sender_role] ?? m.sender_role)} ({t(ROLE_TEXT[m.sender_role] ?? m.sender_role)}):</span> {m.body}
          </div>
        ))}
      </section>
    </main>
  );
}
