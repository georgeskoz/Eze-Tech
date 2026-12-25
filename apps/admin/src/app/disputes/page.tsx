'use client';
import type { AdminDispute, AdminJobRow, DisputeOutcome, DisputeReason } from '@eze/client';
import { DISPUTE_REASONS, formatPrice, locale, t } from '@eze/client';
import { jobStatus } from '@/lib/lang';
import Link from 'next/link';
import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { refreshCounts } from '@/lib/Shell';
import { Icon, PageHead, Pill, Search, Tabs, toneOf } from '@/lib/ui';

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
  /** The form is open: '' = pick a job first, otherwise the job's id (the job page links here with ?job=). */
  const [opening, setOpening] = useState<string | null>(null);
  useEffect(() => setOpening(new URLSearchParams(location.search).get('job')), []);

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
      <PageHead title={t('Disputes')} sub={t('Problems reported by customers and technicians after a job')}>
        <button onClick={() => setOpening('')}><Icon name="plus" size={19} />{t('Open a dispute')}</button>
      </PageHead>
      {opening !== null && (
        <OpenDispute jobId={opening} onClose={() => setOpening(null)} onDone={async () => {
          setOpening(null);
          refreshCounts();
          if (tab === 'open') await load();
          else setTab('open');
        }} />
      )}
      <Tabs value={tab} onChange={setTab} options={[{ value: 'open', text: t('Waiting for a decision') }, { value: 'resolved', text: t('Closed') }]} />
      {error && <p className="error">{error}</p>}
      {rows?.length === 0 && <p className="muted">{t('Nothing here.')}</p>}
      {rows?.map((d) => <DisputeCard key={d.id} d={d} onDone={load} />)}
    </main>
  );
}

const ENDED = ['completed', 'paid', 'reviewed', 'cancelled'];

/** For someone who phoned or emailed: pick the job, say who it is for and what went wrong. */
function OpenDispute({ jobId, onClose, onDone }: { jobId: string; onClose: () => void; onDone: () => Promise<void> }) {
  const [q, setQ] = useState(jobId);
  const [found, setFound] = useState<AdminJobRow[]>([]);
  const [job, setJob] = useState<AdminJobRow | null>(null);
  const [who, setWho] = useState<'customer' | 'technician'>('customer');
  const [reason, setReason] = useState<DisputeReason>('not_fixed');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    const timer = setTimeout(() => {
      api.admin.jobs('all', q.trim() || undefined).then((rows) => {
        if (!live) return;
        setFound(rows.filter((r) => ENDED.includes(r.status)).slice(0, 6));
        if (jobId && q === jobId) setJob(rows.find((r) => r.id === jobId) ?? null);
      }).catch((e: Error) => live && setError(e.message));
    }, 300);
    return () => { live = false; clearTimeout(timer); };
  }, [q, jobId]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!job) return;
    setBusy(true);
    setError(null);
    try {
      await api.admin.openDispute(job.id, { onBehalfOf: who, reason, details: details.trim() });
      await onDone();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form className="card" onSubmit={submit}>
      <div className="between"><h2>{t('Open a dispute')}</h2><button type="button" className="ghost slim" onClick={onClose}>{t('Cancel')}</button></div>
      {!job ? (
        <>
          <Search value={q} onChange={setQ} placeholder={t('Find the job: customer, technician or service')} />
          {found.map((r) => (
            <button key={r.id} type="button" className="card pick" onClick={() => setJob(r)}>
              <div><strong>{r.title}</strong><div className="muted small">{[r.customer_name, r.technician_name, jobStatus(r.status), new Date(r.created_at).toLocaleDateString(locale(), { dateStyle: 'medium' })].filter(Boolean).join(' · ')}</div></div>
            </button>
          ))}
          {found.length === 0 && <p className="muted">{t('No finished job matches.')}</p>}
        </>
      ) : (
        <>
          <div className="between quote">
            <div><strong>{job.title}</strong><div className="muted small">{[job.customer_name, job.technician_name, formatPrice(job.price_cents, job.currency)].filter(Boolean).join(' · ')}</div></div>
            <button type="button" className="ghost slim" onClick={() => { setJob(null); setQ(''); setWho('customer'); }}>{t('Change job')}</button>
          </div>
          <div className="two">
            <label className="field">{t('Who has the problem?')}
              <select value={who} onChange={(e) => setWho(e.target.value as typeof who)}>
                <option value="customer">{t('The customer')}{job.customer_name ? ` (${job.customer_name})` : ''}</option>
                {job.technician_name && <option value="technician">{t('The technician')} ({job.technician_name})</option>}
              </select>
            </label>
            <label className="field">{t('What went wrong?')}
              <select value={reason} onChange={(e) => setReason(e.target.value as DisputeReason)}>
                {(Object.keys(DISPUTE_REASONS) as DisputeReason[]).map((k) => <option key={k} value={k}>{t(DISPUTE_REASONS[k])}</option>)}
              </select>
            </label>
          </div>
          <label className="field">{t('What they told you')}
            <textarea required minLength={10} maxLength={2000} rows={3} value={details} onChange={(e) => setDetails(e.target.value)} />
          </label>
          <div><button type="submit" disabled={busy}>{t('Open the dispute')}</button></div>
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </form>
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
      refreshCounts();
      await onDone();
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const problem = (
    <section className="card">
      <div className="between"><h2>{d.job_title}</h2><Link href={`/jobs/${d.job_id}`}>{t('Open job')}</Link></div>
      <div className="row">
        <Pill tone="red">{t(DISPUTE_REASONS[d.reason])}</Pill>
        <Pill tone={toneOf(d.job_status)}>{jobStatus(d.job_status)}</Pill>
        <Pill>{t('{amount} before tax', { amount: formatPrice(d.price_cents, d.currency) })}</Pill>
      </div>
      <div className="muted">{d.opener_role === 'customer' ? t('reported by the customer {name}', { name: d.opened_by_name ?? '' }) : t('reported by the technician {name}', { name: d.opened_by_name ?? '' })}{d.opened_for_them ? ` (${t('opened by {name}', { name: d.opened_by_admin_name ?? t('admin') })})` : ''} · {new Date(d.created_at).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' })}</div>
      <div className="quote">“{d.details}”</div>
    </section>
  );

  return (
    <div className="split">
      {problem}
      <section className="card">
        <h2>{t('Decision')}</h2>
        {d.status === 'resolved' ? (
          <>
            <div className="row"><Pill tone="green">{t(OUTCOMES.find((o) => o.value === d.outcome)?.label ?? '')}</Pill></div>
            {d.refund_cents ? <div>{t('{amount} before tax', { amount: formatPrice(d.refund_cents, d.currency) })} ({t(REFUND_TEXT[d.refund_status] ?? d.refund_status)})</div> : null}
            {d.refund_error ? <div className="error">{d.refund_error}</div> : null}
            <div className="quote">{d.resolution_note}</div>
            <div className="muted small">{t('by {name}', { name: d.resolved_by_name ?? t('admin') })}</div>
          </>
        ) : (
          <>
            {OUTCOMES.map((o) => (
              <label key={o.value} className="choice">
                <input type="radio" name={`o-${d.id}`} checked={outcome === o.value} onChange={() => setOutcome(o.value)} />
                {t(o.label)}{o.value === 'refund_full' ? ` · ${formatPrice(d.price_cents, d.currency)}` : ''}
              </label>
            ))}
            {outcome === 'refund_partial' && (
              <label className="field">{t('Amount before tax ({currency})', { currency: d.currency.toUpperCase() })}
                <input type="number" min={1} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
              </label>
            )}
            <label className="field">{t('Decision note (the customer and technician see this)')}
              <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} />
            </label>
            <button disabled={busy} onClick={resolve}>{t('Decide and close')}</button>
          </>
        )}
      </section>
    </div>
  );
}
