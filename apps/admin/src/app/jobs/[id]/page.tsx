'use client';
import type { AdminJobDetail } from '@eze/client';
import { formatPrice, locale, t } from '@eze/client';
import { jobStatus, PAY_STATUS_TEXT } from '@/lib/lang';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { Avatar, Icon, PageHead, Pill, toneOf } from '@/lib/ui';

const ENDED = ['completed', 'paid', 'cancelled', 'expired'];
const OFFER_STATUS_TEXT: Record<string, string> = {
  ringing: 'Ringing',
  accepted: 'Accepted',
  declined: 'Declined',
  expired: 'No answer',
  withdrawn: 'Withdrawn',
};
const ROLE_TEXT: Record<string, string> = { customer: 'customer', technician: 'technician' };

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

  if (error) return <main><p className="error">{error}</p><Link href="/jobs">{t('Back to jobs')}</Link></main>;
  if (!job) return <main><p className="muted">{t('Loading…')}</p></main>;

  const who = (p: { name: string | null; phone: string | null; email: string | null }, mint: boolean) => (
    <div className="person">
      <Avatar name={p.name} mint={mint} />
      <div>
        <strong>{p.name ?? t('No name')}</strong>
        <div className="muted small">{[p.phone, p.email].filter(Boolean).join(' · ')}</div>
      </div>
    </div>
  );

  return (
    <main>
      <PageHead title={job.title}
        sub={<><Link href="/jobs">{t('Jobs')}</Link> › {[job.service ?? t('Service'), job.delivery_mode === 'remote' ? t('Remote support') : t('On site'), formatPrice(job.price_cents, job.currency), job.market].filter(Boolean).join(' · ')}</>} />
      <div className="split">
        <div className="stack">
          <section className="card">
            <div className="between">
              <h2>{t('Job')}</h2>
              {!ENDED.includes(job.status) && (
                <div className="row">
                  {job.status === 'pending_completion' && (
                    <button disabled={busy} onClick={() => confirm(t('Confirm the job is done on behalf of the customer? Their card will be charged.')) && act(() => api.jobs.setStatus(id, 'completed'))}>
                      {t('Confirm job done')}
                    </button>
                  )}
                  <button className="danger" disabled={busy} onClick={cancel}>{t('Cancel job')}</button>
                </div>
              )}
            </div>
            <div className="row">
              <Pill tone={toneOf(job.status)}>{jobStatus(job.status)}</Pill>
              <Pill>{t(PAY_STATUS_TEXT[job.payment_status] ?? job.payment_status)}</Pill>
              <Pill>{job.match_mode === 'auto' ? t('Auto-match') : t('Customer picks')}</Pill>
            </div>
            {job.address_text && <div className="row"><Icon name="pin" size={20} />{job.address_text}</div>}
            {job.description && <div className="quote">“{job.description}”</div>}
            {job.ai_summary && <div className="eze"><strong className="row"><Icon name="spark" size={20} />{t('AI summary')}</strong><div>{job.ai_summary}</div></div>}
            {job.cancel_reason && <div className="quote">{t('Cancelled by {name}: {reason}', { name: job.cancelled_by_name ?? t('someone'), reason: job.cancel_reason })}</div>}
            {job.review && <div>{t('Rating:')} {'★'.repeat(job.review.rating)}{job.review.comment ? ` “${job.review.comment}”` : ''}</div>}
            <div className="row">
              {['completed', 'paid', 'reviewed', 'cancelled'].includes(job.status) && <Link className="btn" href={`/disputes?job=${id}`}><Icon name="flag" size={19} />{t('Open a dispute')}</Link>}
              <Link className="btn" href={`/cases?job=${id}`}><Icon name="chat" size={19} />{t('Open a support case')}</Link>
            </div>
            <div className="muted small">{t('Job id {id}', { id: job.id })}</div>
          </section>

          <section className="card">
            <div className="between"><h2>{t('Chat')}</h2><span className="muted small">{t('Read-only. Use it for support questions and disputes only.')}</span></div>
            {job.messages.length === 0 && <div className="muted">{t('No messages.')}</div>}
            {job.messages.map((m) => (
              <div key={m.id} className="quote">
                <div className="small"><strong>{m.sender ?? t(ROLE_TEXT[m.sender_role] ?? m.sender_role)}</strong> <span className="muted">({t(ROLE_TEXT[m.sender_role] ?? m.sender_role)}) · {new Date(m.created_at).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' })}</span></div>
                {m.body}
              </div>
            ))}
          </section>
        </div>

        <div className="stack">
          <section className="card">
            <div className="label">{t('Customer')}</div>
            {who(job.customer, false)}
            <hr className="line" />
            <div className="label">{t('Technician')}</div>
            {job.technician ? who(job.technician, true) : <div className="muted">{t('None assigned')}</div>}
          </section>
          <section className="card">
            <h2>{t('Timeline')}</h2>
            <ol className="timeline">
              {job.history.map((h, i) => (
                <li key={i}>
                  <strong>{jobStatus(h.to_status)}</strong>{h.actor ? <span className="muted"> · {t('by {name}', { name: h.actor })}</span> : null}
                  {h.note ? <div className="small">{h.note}</div> : null}
                  <div className="muted small">{new Date(h.created_at).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' })}</div>
                </li>
              ))}
            </ol>
            {job.offers.length > 0 && (
              <>
                <hr className="line" />
                <h2>{t('Technicians rung')}</h2>
                {job.offers.map((o, i) => (
                  <div key={i} className="pair">
                    <div><strong>{o.technician ?? t('Technician')}</strong><div className="muted small">{new Date(o.created_at).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' })}{o.eta_minutes != null ? ` · ${t('{n} min away', { n: o.eta_minutes })}` : ''}</div></div>
                    <Pill tone={o.status === 'accepted' ? 'green' : o.status === 'ringing' ? 'yellow' : 'grey'}>{t(OFFER_STATUS_TEXT[o.status] ?? o.status)}</Pill>
                  </div>
                ))}
              </>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}
